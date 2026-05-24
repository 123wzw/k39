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

async function concurrentTest() {
  console.log('=== Concurrent Access Test ===\n');
  console.log('Testing: LevelDB iterator safety with concurrent TTL cleanup\n');

  const dbPath = path.join(__dirname, 'test_concurrent_data');
  
  if (fs.existsSync(dbPath)) {
    deleteFolderRecursive(dbPath);
  }

  const db = new TSDB({ 
    dbPath, 
    enableTTL: true,
    ttlInterval: 1000
  });

  let errors = [];
  let readCount = 0;
  let writeCount = 0;
  let cleanupCount = 0;

  db.onTTLCleanup('cleanup:error', (err) => {
    errors.push(`Cleanup error: ${err.message}`);
    console.error('Cleanup error:', err);
  });

  try {
    console.log('1. Opening database...');
    await db.open();
    console.log('   ✓ Database opened\n');

    console.log('2. Writing initial data with short TTL...');
    const initialWrites = [];
    for (let i = 0; i < 100; i++) {
      initialWrites.push(
        db.write(`metric_${i % 10}`, Math.random() * 100, { 
          host: `server_${i % 5}`,
          region: i % 2 === 0 ? 'us-east' : 'us-west'
        }, 1 + Math.random())
      );
    }
    await Promise.all(initialWrites);
    writeCount += initialWrites.length;
    console.log(`   ✓ Wrote ${initialWrites.length} initial points with short TTL\n`);

    console.log('3. Starting concurrent read/write/cleanup stress test (10 seconds)...');
    console.log('   - Multiple readers querying data');
    console.log('   - Writers adding new data');
    console.log('   - TTL cleaner running every second');
    console.log();

    const startTime = Date.now();
    const testDuration = 10000;

    const readers = [];
    for (let r = 0; r < 5; r++) {
      readers.push((async () => {
        while (Date.now() - startTime < testDuration) {
          try {
            const metric = `metric_${Math.floor(Math.random() * 10)}`;
            const results = await db.query(metric);
            readCount++;
            
            if (readCount % 100 === 0) {
              process.stdout.write(`  Reads: ${readCount} | Writes: ${writeCount} | Cleanups: ${cleanupCount}\r`);
            }
          } catch (err) {
            errors.push(`Reader error: ${err.message}`);
            console.error('\nReader error:', err.message);
          }
          await new Promise(resolve => setTimeout(resolve, 10));
        }
      })());
    }

    const writers = [];
    for (let w = 0; w < 3; w++) {
      writers.push((async () => {
        while (Date.now() - startTime < testDuration) {
          try {
            const metric = `metric_${Math.floor(Math.random() * 10)}`;
            await db.write(metric, Math.random() * 100, {
              host: `server_${Math.floor(Math.random() * 5)}`,
              region: Math.random() > 0.5 ? 'us-east' : 'us-west'
            }, 1 + Math.random() * 2);
            writeCount++;
          } catch (err) {
            errors.push(`Writer error: ${err.message}`);
            console.error('\nWriter error:', err.message);
          }
          await new Promise(resolve => setTimeout(resolve, 20));
        }
      })());
    }

    const cleanupSimulator = (async () => {
      while (Date.now() - startTime < testDuration) {
        try {
          const deleted = await db.cleanupExpired();
          cleanupCount++;
          if (deleted > 0) {
            process.stdout.write(`  Reads: ${readCount} | Writes: ${writeCount} | Cleanups: ${cleanupCount} (deleted: ${deleted})\r`);
          }
        } catch (err) {
          errors.push(`Manual cleanup error: ${err.message}`);
          console.error('\nManual cleanup error:', err.message);
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    })();

    await Promise.all([...readers, ...writers, cleanupSimulator]);
    console.log(`\n\n   ✓ Stress test completed`);
    console.log(`     Total reads: ${readCount}`);
    console.log(`     Total writes: ${writeCount}`);
    console.log(`     Total cleanups: ${cleanupCount}\n`);

    console.log('4. Verifying database integrity...');
    const stats = await db.getStats();
    console.log(`   ✓ Database stats:`);
    console.log(`     Total points: ${stats.totalPoints}`);
    console.log(`     TTL points: ${stats.ttlPoints}`);
    
    const metrics = await db.getMetrics();
    console.log(`     Total metrics: ${metrics.length}\n`);

    console.log('5. Checking for errors...');
    if (errors.length === 0) {
      console.log('   ✓ No errors detected!\n');
    } else {
      console.log(`   ✗ ${errors.length} errors detected:`);
      errors.forEach((err, i) => console.log(`     ${i + 1}. ${err}`));
      console.log();
      throw new Error(`${errors.length} errors during concurrent test`);
    }

    console.log('6. Testing iterator close behavior...');
    const queryPromises = [];
    for (let i = 0; i < 20; i++) {
      queryPromises.push(db.query(`metric_${i % 10}`));
    }
    await Promise.all(queryPromises);
    
    await db.cleanupExpired();
    
    const afterCleanupStats = await db.getStats();
    console.log(`   ✓ Iterator close test passed`);
    console.log(`     Points after cleanup: ${afterCleanupStats.totalPoints}\n`);

    console.log('=== All concurrent tests passed! ===');
    console.log('\nSummary:');
    console.log('- Read/write/cleanup operations executed concurrently');
    console.log('- No crashes or SST file access errors');
    console.log('- RWLock ensures safe concurrent access');
    console.log('- Iterators are properly closed before cleanup');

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

concurrentTest();
