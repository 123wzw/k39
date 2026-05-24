const yargs = require('yargs');
const chalk = require('chalk');
const path = require('path');
const TSDB = require('../lib/tsdb');

class TSDBCLI {
  constructor() {
    this.db = null;
    this.dbPath = path.join(process.cwd(), 'data', 'tsdb');
  }

  async initDB(options = {}) {
    if (options.db) {
      this.dbPath = path.isAbsolute(options.db) ? options.db : path.join(process.cwd(), options.db);
    }
    
    this.db = new TSDB({
      dbPath: this.dbPath,
      enableTTL: false
    });
    
    await this.db.open();
  }

  async closeDB() {
    if (this.db) {
      await this.db.close();
      this.db = null;
    }
  }

  parseTags(tagsStr) {
    if (!tagsStr) return {};
    const tags = {};
    tagsStr.split(',').forEach(pair => {
      const [k, v] = pair.split('=');
      if (k && v) {
        tags[k.trim()] = v.trim();
      }
    });
    return tags;
  }

  formatDate(timestamp) {
    return new Date(parseInt(timestamp, 10)).toISOString();
  }

  async run() {
    const self = this;
    
    yargs
      .scriptName('tsdb')
      .usage('$0 <command> [options]')
      .option('db', {
        describe: 'Database path',
        default: './data/tsdb',
        type: 'string'
      })
      
      .command('write <metric> <value>', 'Write a data point', (yargs) => {
        yargs
          .positional('metric', {
            describe: 'Metric name',
            type: 'string'
          })
          .positional('value', {
            describe: 'Value',
            type: 'number'
          })
          .option('tags', {
            describe: 'Tags (key1=value1,key2=value2)',
            type: 'string'
          })
          .option('ttl', {
            describe: 'TTL in seconds',
            type: 'number'
          })
          .option('timestamp', {
            describe: 'Unix timestamp in ms',
            type: 'number'
          });
      }, async (argv) => {
        try {
          await self.initDB(argv);
          const tags = self.parseTags(argv.tags);
          
          let point;
          if (argv.timestamp) {
            point = await self.db.writeWithTimestamp(argv.metric, argv.value, argv.timestamp, tags, argv.ttl);
          } else {
            point = await self.db.write(argv.metric, argv.value, tags, argv.ttl);
          }
          
          console.log(chalk.green('✓ Data point written successfully'));
          console.log(chalk.gray(`  Metric: ${point.metric}`));
          console.log(chalk.gray(`  Value: ${point.value}`));
          console.log(chalk.gray(`  Timestamp: ${self.formatDate(point.timestamp)}`));
          if (Object.keys(point.tags).length > 0) {
            console.log(chalk.gray(`  Tags: ${JSON.stringify(point.tags)}`));
          }
          if (point.ttl > 0) {
            console.log(chalk.gray(`  TTL: ${point.ttl}s (expires at ${self.formatDate(point.expireAt)})`));
          }
          
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .command('query <metric>', 'Query data points', (yargs) => {
        yargs
          .positional('metric', {
            describe: 'Metric name',
            type: 'string'
          })
          .option('start', {
            describe: 'Start time (Unix timestamp in ms or ISO date string)',
            type: 'string'
          })
          .option('end', {
            describe: 'End time (Unix timestamp in ms or ISO date string)',
            type: 'string'
          })
          .option('tags', {
            describe: 'Filter by tags (key1=value1,key2=value2)',
            type: 'string'
          })
          .option('format', {
            describe: 'Output format (table, json, csv)',
            default: 'table',
            choices: ['table', 'json', 'csv']
          });
      }, async (argv) => {
        try {
          await self.initDB(argv);
          
          const tags = self.parseTags(argv.tags);
          const startTime = argv.start ? (isNaN(argv.start) ? Date.parse(argv.start) : parseInt(argv.start, 10)) : 0;
          const endTime = argv.end ? (isNaN(argv.end) ? Date.parse(argv.end) : parseInt(argv.end, 10)) : Date.now();
          
          const results = await self.db.query(argv.metric, startTime, endTime, tags);
          
          if (results.length === 0) {
            console.log(chalk.yellow('No data points found'));
          } else {
            console.log(chalk.green(`Found ${results.length} data point(s):`));
            console.log();
            
            if (argv.format === 'json') {
              console.log(JSON.stringify(results, null, 2));
            } else if (argv.format === 'csv') {
              console.log('timestamp,value,metric,tags');
              results.forEach(p => {
                console.log(`${p.timestamp},${p.value},${p.metric},"${JSON.stringify(p.tags)}"`);
              });
            } else {
              console.log(chalk.bold('Timestamp'.padEnd(28) + 'Value'.padEnd(15) + 'Tags'));
              console.log(chalk.gray('-'.repeat(80)));
              results.forEach(p => {
                const tagStr = Object.entries(p.tags).map(([k, v]) => `${k}=${v}`).join(', ');
                console.log(
                  self.formatDate(p.timestamp).padEnd(28) +
                  String(p.value).padEnd(15) +
                  tagStr
                );
              });
            }
          }
          
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .command('list', 'List all metrics', (yargs) => {}, async (argv) => {
        try {
          await self.initDB(argv);
          const metrics = await self.db.getMetrics();
          
          if (metrics.length === 0) {
            console.log(chalk.yellow('No metrics found'));
          } else {
            console.log(chalk.green(`Found ${metrics.length} metric(s):`));
            console.log();
            metrics.forEach((m, i) => {
              console.log(chalk.bold(`${i + 1}. `) + m);
            });
          }
          
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .command('delete <metric>', 'Delete a metric and all its data', (yargs) => {
        yargs.positional('metric', {
          describe: 'Metric name',
          type: 'string'
        });
      }, async (argv) => {
        try {
          await self.initDB(argv);
          const count = await self.db.deleteMetric(argv.metric);
          console.log(chalk.green(`✓ Deleted ${count} data point(s) for metric '${argv.metric}'`));
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .command('stats', 'Show database statistics', (yargs) => {}, async (argv) => {
        try {
          await self.initDB(argv);
          const stats = await self.db.getStats();
          const metrics = await self.db.getMetrics();
          
          console.log(chalk.bold('Database Statistics'));
          console.log(chalk.gray('='.repeat(40)));
          console.log(`Database Path: ${chalk.cyan(self.dbPath)}`);
          console.log(`Total Metrics: ${chalk.green(metrics.length)}`);
          console.log(`Total Data Points: ${chalk.green(stats.totalPoints)}`);
          console.log(`Points with TTL: ${chalk.yellow(stats.ttlPoints)}`);
          
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .command('cleanup', 'Manually run TTL cleanup', (yargs) => {}, async (argv) => {
        try {
          await self.initDB(argv);
          const deleted = await self.db.cleanupExpired();
          console.log(chalk.green(`✓ TTL cleanup completed, deleted ${deleted} expired data point(s)`));
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .command('sql <query>', 'Execute SQL-like query with downsampling', (yargs) => {
        yargs
          .positional('query', {
            describe: 'SQL query (e.g., "SELECT avg(value) FROM cpu_usage GROUP BY time(1h)")',
            type: 'string'
          })
          .option('format', {
            describe: 'Output format (table, json, csv)',
            default: 'table',
            choices: ['table', 'json', 'csv']
          });
      }, async (argv) => {
        try {
          await self.initDB(argv);
          
          const results = await self.db.querySQL(argv.query);
          
          if (results.length === 0) {
            console.log(chalk.yellow('No data found'));
          } else {
            console.log(chalk.green(`Found ${results.length} result(s):`));
            console.log();
            
            if (argv.format === 'json') {
              console.log(JSON.stringify(results, null, 2));
            } else if (argv.format === 'csv') {
              const keys = Object.keys(results[0]);
              console.log(keys.join(','));
              results.forEach(r => {
                console.log(keys.map(k => r[k] !== null ? r[k] : '').join(','));
              });
            } else {
              const keys = Object.keys(results[0]);
              console.log(chalk.bold(keys.map(k => k.padEnd(25)).join('')));
              console.log(chalk.gray('-'.repeat(keys.length * 25)));
              results.forEach(r => {
                console.log(keys.map(k => {
                  let val = r[k];
                  if (k === 'time' && val !== null) {
                    val = self.formatDate(val);
                  }
                  return String(val).padEnd(25);
                }).join(''));
              });
            }
          }
          
          await self.closeDB();
        } catch (err) {
          console.error(chalk.red('✗ Error:'), err.message);
          process.exit(1);
        }
      })
      
      .example('$0 write cpu_usage 75.5 --tags host=server1,region=us-east --ttl 3600', 'Write CPU usage with TTL of 1 hour')
      .example('$0 query cpu_usage --start 2024-01-01 --end 2024-01-02', 'Query CPU usage for a date range')
      .example('$0 query cpu_usage --tags host=server1', 'Query CPU usage filtered by tag')
      .example('$0 sql "SELECT avg(value) FROM cpu_usage GROUP BY time(1h)"', 'Downsample with hourly average')
      .example('$0 sql "SELECT max(value), min(value) FROM cpu_usage WHERE host=server1 GROUP BY time(30m)"', 'Aggregate with filters')
      .example('$0 list', 'List all metrics')
      .example('$0 stats', 'Show database statistics')
      .example('$0 cleanup', 'Manually clean up expired data')
      
      .demandCommand(1, chalk.red('Please specify a command'))
      .help()
      .alias('help', 'h')
      .epilogue('Time Series Database CLI - Built with LevelDB and Protobuf')
      .argv;
  }
}

module.exports = TSDBCLI;
