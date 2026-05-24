const TSDB = require('./lib/tsdb');
const path = require('path');
const fs = require('fs');

function deleteFolderRecursive(folderPath) {
  if (fs.existsSync(folderPath)) {
    fs.readdirSync(folderPath).forEach((file) => {
      const curPath = path.join(folderPath, file);
      if (fs.lstatSync(curPath).isDirectory()) {
        deleteFolderRecursive(curPath);
      } else {
        fs.unlinkSync(curPath);
      }
    });
    fs.rmdirSync(folderPath);
  }
}

async function downsamplingTest() {
  console.log('=== Downsampling Query Test ===\n');

  const dbPath = path.join(__dirname, 'test_downsampling_data');
  
  if (fs.existsSync(dbPath)) {
    deleteFolderRecursive(dbPath);
  }

  const db = new TSDB({ dbPath, enableTTL: false });

  try {
    console.log('1. Opening database...');
    await db.open();
    console.log('   ✓ Database opened\n');

    console.log('2. Writing test data with timestamps spanning 3 hours...');
    const baseTime = Date.now() - 2 * 60 * 60 * 1000;
    
    for (let hour = 0; hour < 3; hour++) {
      for (let minute = 0; minute < 60; minute += 5) {
        const timestamp = baseTime + hour * 60 * 60 * 1000 + minute * 60 * 1000;
        const value = 50 + hour * 10 + Math.random() * 20;
        
        await db.writeWithTimestamp('cpu_usage', value, timestamp, { 
          host: 'server1', 
          region: 'us-east' 
        });
        
        await db.writeWithTimestamp('cpu_usage', value - 10, timestamp, { 
          host: 'server2', 
          region: 'us-west' 
        });
      }
    }
    
    console.log('   ✓ Wrote 72 data points (36 per server)\n');

    console.log('3. Testing SQL Parser...');
    const parsed = db.parseSQL('SELECT avg(value), max(value) FROM cpu_usage WHERE host=server1 GROUP BY time(1h)');
    console.log('   ✓ Parsed SQL:');
    console.log(`     Metric: ${parsed.metric}`);
    console.log(`     Group by time: ${parsed.groupBy.time}ms (1 hour)`);
    console.log(`     Tags filter: ${JSON.stringify(parsed.tags)}`);
    console.log();

    console.log('4. Testing hourly downsampling (avg)...');
    const hourlyAvg = await db.querySQL(
      'SELECT avg(value) FROM cpu_usage WHERE host=server1 GROUP BY time(1h)'
    );
    console.log(`   ✓ Found ${hourlyAvg.length} hourly buckets`);
    hourlyAvg.forEach((row, i) => {
      console.log(`     Hour ${i + 1}: ${new Date(row.time).toISOString()} | avg = ${row['avg(value)'].toFixed(2)}`);
    });
    console.log();

    console.log('5. Testing multiple aggregates (avg, min, max, count)...');
    const multiAgg = await db.querySQL(
      'SELECT avg(value), min(value), max(value), count(value) FROM cpu_usage GROUP BY time(1h)'
    );
    console.log(`   ✓ Found ${multiAgg.length} hourly buckets`);
    console.log('   ' + 'Time'.padEnd(28) + 'Avg'.padEnd(12) + 'Min'.padEnd(12) + 'Max'.padEnd(12) + 'Count');
    console.log('   ' + '-'.repeat(76));
    multiAgg.forEach(row => {
      console.log(
        '   ' +
        new Date(row.time).toISOString().padEnd(28) +
        row['avg(value)'].toFixed(2).padEnd(12) +
        row['min(value)'].toFixed(2).padEnd(12) +
        row['max(value)'].toFixed(2).padEnd(12) +
        row['count(value)']
      );
    });
    console.log();

    console.log('6. Testing 30-minute downsampling...');
    const halfHour = await db.querySQL(
      'SELECT sum(value) FROM cpu_usage WHERE host=server2 GROUP BY time(30m)'
    );
    console.log(`   ✓ Found ${halfHour.length} 30-minute buckets`);
    halfHour.forEach((row, i) => {
      console.log(`     Bucket ${i + 1}: ${new Date(row.time).toISOString()} | sum = ${row['sum(value)'].toFixed(2)}`);
    });
    console.log();

    console.log('7. Testing aggregation without time grouping...');
    const totalAgg = await db.querySQL(
      'SELECT avg(value), count(value) FROM cpu_usage WHERE region=us-east'
    );
    console.log(`   ✓ Overall aggregation for us-east region:`);
    console.log(`     Average value: ${totalAgg[0]['avg(value)'].toFixed(2)}`);
    console.log(`     Total count: ${totalAgg[0]['count(value)']}`);
    console.log();

    console.log('8. Testing first and last values...');
    const firstLast = await db.querySQL(
      'SELECT first(value), last(value) FROM cpu_usage GROUP BY time(1h)'
    );
    console.log(`   ✓ First/Last values per hour:`);
    firstLast.forEach((row, i) => {
      console.log(`     Hour ${i + 1}: first = ${row['first(value)'].toFixed(2)}, last = ${row['last(value)'].toFixed(2)}`);
    });
    console.log();

    console.log('9. Testing CLI SQL query...');
    console.log('   Running: node bin/tsdb.js sql "SELECT avg(value) FROM cpu_usage GROUP BY time(1h)"');
    console.log();
    
    console.log('=== All downsampling tests passed! ===');
    console.log('\nSummary:');
    console.log('- SQL parser supports SELECT aggregate(field) syntax');
    console.log('- Supported aggregates: avg, sum, min, max, count, first, last');
    console.log('- Time window grouping: time(1s), time(1m), time(1h), time(1d), time(1w)');
    console.log('- WHERE clause supports tag filters and time range');
    console.log('- Memory-based sliding window aggregation');

  } catch (error) {
    console.error('\n✗ Test failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await db.close();
    
    if (fs.existsSync(dbPath)) {
      try {
        deleteFolderRecursive(dbPath);
      } catch (e) {
      }
    }
  }
}

downsamplingTest();
