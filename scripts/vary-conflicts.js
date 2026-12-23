#!/usr/bin/env node
// Runs the experiment once per rate of conflicting data (`rates` in vary-conflicts.json) and keeps each run's output
// in output-<rate>/combination_<i>/. The data and queries are the clean benchmark's, plus the conflicts.
//
// Usage: npm run vary -- <plan|run> [--force]
//   plan   shows the conflicts of every rate, without generating or running anything
//   run    per rate: remove the previous generation, jbr prepare, jbr run, move the output to output-<rate>/.
//          Rates whose output-<rate>/ is complete are skipped; --force redoes them.
'use strict';
const Path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { loadConfig, checkClean, chooseConflicts, CONFLICTS } = require('./inject-conflicts.js');

/** Written last into output-<rate>/: a directory without it is an incomplete run. */
const DONE = 'conflicts-run.json';
/** What generation writes into generated/; the hook's own files are left alone. */
const GENERATED_PARTS = [
  'benchmark', 'logs', 'queries', 'overrides.yaml', 'jbr-overrides.yaml', 'proxy-run.json', 'fedshop-discovery.json',
];

function jbr(config, args, env = {}) {
  const [ command, ...base ] = config.jbr;
  console.log(`\n$ ${[ command, ...base, ...args ].join(' ')}`);
  return new Promise((resolve, reject) => {
    // jbr gets Ctrl+C too (same process group) and cleans up its containers itself
    const child = spawn(command, [ ...base, ...args ], { cwd: config.root, stdio: 'inherit', env: { ...process.env, ...env }});
    child.on('error', reject);
    child.on('exit', (code, signal) => code === 0 ?
      resolve() :
      reject(new Error(`jbr ${args.join(' ')} failed (${signal ?? `exit code ${code}`})`)));
  });
}

function combinationsOf(config) {
  const dir = Path.join(config.root, 'combinations');
  return fs.readdirSync(dir).filter(name => fs.existsSync(Path.join(dir, name, 'jbr-experiment.json'))).sort();
}

const isEmpty = dir => !fs.existsSync(dir) || fs.readdirSync(dir).every(name => name === '.keep');

async function runRate(config, rate, force) {
  const target = Path.join(config.root, `output-${rate}`);
  if (fs.existsSync(target)) {
    if (!force) {
      if (fs.existsSync(Path.join(target, DONE))) {
        console.log(`\n=== rate ${rate}: already done, skipped (--force redoes it)`);
        return;
      }
      throw new Error(`${target} is incomplete (no ${DONE}): move it away or pass --force, which removes it`);
    }
    fs.rmSync(target, { recursive: true });
  }
  const combinations = combinationsOf(config);
  const output = name => Path.join(config.root, 'combinations', name, 'output');
  const busy = combinations.filter(name => !isEmpty(output(name)));
  if (busy.length > 0) {
    throw new Error(`The output of ${busy.join(', ')} is not empty: move it away, it would be mixed with this run's`);
  }

  console.log(`\n=== rate ${rate}`);
  const generated = Path.join(config.root, 'generated');
  for (const part of GENERATED_PARTS) {
    fs.rmSync(Path.join(generated, part), { recursive: true, force: true });
  }
  await jbr(config, [ 'prepare' ], { CONFLICT_RATE: String(rate) });
  // jbr can report an error and still exit with 0
  const conflicts = Path.join(generated, 'benchmark', CONFLICTS);
  if (!fs.existsSync(Path.join(generated, 'fedshop-discovery.json')) ||
    JSON.parse(fs.readFileSync(conflicts, 'utf8')).rate !== rate) {
    throw new Error(`jbr prepare did not complete for rate ${rate}, see generated/logs`);
  }

  await jbr(config, [ 'run' ]);
  const missing = combinations.filter(name => !fs.existsSync(Path.join(output(name), 'query-results-raw.json')));
  if (missing.length > 0) {
    throw new Error(`jbr run gave no results for ${missing.join(', ')}`);
  }

  fs.mkdirSync(target);
  for (const name of combinations) {
    fs.renameSync(output(name), Path.join(target, name));
    fs.mkdirSync(output(name));
    fs.writeFileSync(Path.join(output(name), '.keep'), '');
    fs.copyFileSync(Path.join(config.root, 'combinations', name, 'jbr-experiment.json'), Path.join(target, name, 'jbr-experiment.json'));
  }
  // What the analysis needs
  fs.copyFileSync(conflicts, Path.join(target, CONFLICTS));
  fs.copyFileSync(Path.join(generated, 'fedshop-discovery.json'), Path.join(target, 'fedshop-discovery.json'));
  fs.cpSync(Path.join(generated, 'benchmark', 'workload'), Path.join(target, 'workload'), { recursive: true });
  fs.writeFileSync(Path.join(target, DONE), `${JSON.stringify({ rate, combinations, finishedAt: new Date().toISOString() }, null, 2)}\n`);
  console.log(`=== rate ${rate}: results in ${target}`);
}

async function main() {
  const [ command ] = process.argv.slice(2);
  if (command !== 'plan' && command !== 'run') {
    throw new Error('Usage: npm run vary -- <plan|run> [--force]');
  }
  const config = loadConfig();
  checkClean(config);
  const rates = [ ...config.rates ].sort((a, b) => a - b);
  for (const rate of rates) {
    const chosen = chooseConflicts(config, Path.join(config.cleanPath, 'benchmark'), rate);
    const affected = Object.entries(chosen.staleRows).filter(([ , rows ]) => rows > 0);
    console.log(`rate ${rate}: ${chosen.conflicts} of ${chosen.eligibleProducts} products (${chosen.conflictsAtKnownStores} at ` +
      `known stores), ${affected.length} instances of ${new Set(affected.map(([ key ]) => key.split('#')[0])).size} ` +
      `templates affected, ${affected.reduce((sum, [ , rows ]) => sum + rows, 0)} stale rows`);
  }
  if (command === 'plan') {
    return;
  }
  for (const rate of rates) {
    await runRate(config, rate, process.argv.includes('--force'));
  }
  console.log('\nDone. Analyse with: npm run analyse');
}

main().catch((error) => {
  console.error(`\n${error.message || error}`);
  process.exit(1);
});
