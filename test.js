const TSDB = require('./lib/tsdb');
const path = require('path');

async function test() {
  console.log('=== TSDB Test Suite ===\n');

  const dbPath = path.join(__dirname, 'test_data');
  const db = new TSDB({ dbPath, enableTTL: false });

  try {
    console.log('1. Opening database...');
    await db.open();
    console.log('   ✓ Database opened successfully\n');

    console.log('2. Writing test data points...');
    const now = Date.now();
    
    await db.write('cpu_usage', 75.5, { host: 'server1', region: 'us-east' }, 3600);
    await db.write('cpu_usage', 82.3, { host: 'server2', region: 'us-west' }, 3600);
    await db.write('memory_usage', 1024.5, { host: 'server1' });
    await db.writeWithTimestamp('cpu_usage', 70.0, now - 60000, { host: 'server1' });
    
    console.log('   ✓ 4 data points written\n');

    console.log('3. Querying cpu_usage metric...');
    const cpuData = await db.query('cpu_usage');
    console.log(`   ✓ Found ${cpuData.length} cpu_usage data points`);
    cpuData.forEach(p => {
      const date = new Date(parseInt(p.timestamp)).toISOString();
      console.log(`     - ${date}: ${p.value} (tags: ${JSON.stringify(p.tags)})`);
    });
    console.log();

    console.log('4. Querying with tag filter (host=server1)...');
    const filteredData = await db.query('cpu_usage', 0, Date.now(), { host: 'server1' });
    console.log(`   ✓ Found ${filteredData.length} data points for server1\n`);

    console.log('5. Listing all metrics...');
    const metrics = await db.getMetrics();
    console.log(`   ✓ Metrics: ${metrics.join(', ')}\n`);

    console.log('6. Getting database statistics...');
    const stats = await db.getStats();
    console.log(`   ✓ Total points: ${stats.totalPoints}`);
    console.log(`   ✓ Points with TTL: ${stats.ttlPoints}\n`);

    console.log('7. Testing TTL cleanup...');
    await db.write('temp_data', 99.9, {}, 1);
    const beforeCleanup = (await db.getStats()).totalPoints;
    
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    const deleted = await db.cleanupExpired();
    const afterCleanup = (await db.getStats()).totalPoints;
    console.log(`   ✓ Deleted ${deleted} expired data points`);
    console.log(`   ✓ Points before: ${beforeCleanup}, after: ${afterCleanup}\n`);

    console.log('8. Deleting metric memory_usage...');
    const deletedCount = await db.deleteMetric('memory_usage');
    console.log(`   ✓ Deleted ${deletedCount} data points for memory_usage\n`);

    console.log('=== All tests passed! ===');

  } catch (error) {
    console.error('✗ Test failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await db.close();
  }
}

test();
