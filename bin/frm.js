#!/usr/bin/env node
'use strict';

const { run } = require('../src/cli');

run(process.argv.slice(2)).catch((err) => {
  console.error('\x1b[31merror:\x1b[0m', err && err.message ? err.message : err);
  process.exit(1);
});
