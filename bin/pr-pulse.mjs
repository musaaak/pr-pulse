#!/usr/bin/env node

import { runCli } from '../src/cli.mjs';

const result = await runCli(process.argv.slice(2));
if (result && typeof result.exitCode === 'number') {
  process.exitCode = result.exitCode;
}
