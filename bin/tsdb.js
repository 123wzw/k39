#!/usr/bin/env node

const TSDBCLI = require('../cli/index');

const cli = new TSDBCLI();
cli.run().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
