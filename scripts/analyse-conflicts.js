#!/usr/bin/env node
// Counts the wrong and the retracted rows of every execution in output-<rate>/combination_<i>/.
//
// Usage: npm run analyse [-- output-<rate> ...]   (default: every output-*/ of the experiment)
//
// jbr's precision counts every delivered row, as a retraction isn't part of the SPARQL results. This reads which rows
// are retracted when the query ends from the engine's log ([retract-claimed] lines) and leaves them out.
// Writes conflicts-executions.csv in every output-<rate>/ and prints a table per rate and configuration.
'use strict';
const Path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline');
const { readInstances } = require('./inject-conflicts.js');

const ROOT = Path.resolve(__dirname, '..');
const RETRACTING = 'retract-claimed';

// ----- rows -----

/** As the jbr package compares values: numbers by value, everything else as written. */
function normalize(value) {
  const v = value.trim();
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/u.test(v)) {
    let [ int, frac = '' ] = v.replace(/^\+/u, '').split('.');
    const negative = int.startsWith('-');
    int = int.replace(/^-/u, '').replace(/^0+(?=\d)/u, '') || '0';
    frac = frac.replace(/0+$/u, '');
    const out = frac ? `${int}.${frac}` : int;
    return negative && out !== '0' ? `-${out}` : out;
  }
  return /^[+-]?(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+$/u.test(v) ? String(Number(v)) : v;
}

const rowKey = values => JSON.stringify(values.map(normalize));

/** The value of a term in the trace: rdf-string writes a literal as "value", "value"@lang or "value"^^datatype. */
function valueOf(term) {
  return term.startsWith('"') ? term.slice(1, term.lastIndexOf('"')) : term;
}

// ----- the engine's log -----

/** Per query the engine received, in order: its text and its trace events. */
async function readLog(file) {
  const received = [];
  let current;
  let text;
  let unreadable = 0;
  for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    const start = line.indexOf('Received query query: ');
    const event = line.indexOf('[retract-claimed] ');
    if (start >= 0) {
      current = { text: '', events: []};
      received.push(current);
      text = [ line.slice(start + 'Received query query: '.length) ];
    } else if (event >= 0) {
      try {
        current?.events.push(JSON.parse(line.slice(event + '[retract-claimed] '.length)));
      } catch {
        unreadable++;
      }
    } else if (text && !/^Worker \d+ /u.test(line)) {
      text.push(line);
    } else {
      text = undefined;
    }
    if (text && current) {
      current.text = text.join('\n');
    }
  }
  return { received, unreadable };
}

/** Whether the log's query is the instance's: the log can hold other output between the query's lines. */
const squash = text => text.replace(/\s+/gu, ' ').trim();

/** The trace of every execution, warm-ups included, by matching both sequences in order. */
function matchTraces(executions, received, instances) {
  const texts = new Map(instances.map(({ key, query }) => [ key, squash(query) ]));
  let next = 0;
  return executions.map(({ name, id }) => {
    const expected = texts.get(`${name}#${id}`);
    if (next < received.length && squash(received[next].text).startsWith(expected)) {
      return received[next++].events;
    }
    return undefined;
  });
}

/** What the trace says about an execution: which rows end up retracted, and when delivered rows were. */
function readTrace(events, variables) {
  const retracted = new Set();
  const delays = [];
  const afterDelivery = new Set();
  for (const event of events) {
    if (event.e === 'retract' || event.e === 'restore') {
      const key = rowKey(variables.map(variable => event.row[variable] === undefined ? '' : valueOf(event.row[variable])));
      if (event.e === 'restore') {
        retracted.delete(key);
        afterDelivery.delete(key);
      } else {
        retracted.add(key);
        if (!event.onArrival) {
          afterDelivery.add(key);
          delays.push({ key, age: event.age });
        }
      }
    }
  }
  return {
    ended: events.some(event => event.e === 'end'),
    retracted,
    afterDelivery,
    // Of the rows that stay retracted, the time from delivery to their last retraction
    delays: [ ...new Map(delays.filter(({ key }) => afterDelivery.has(key)).map(({ key, age }) => [ key, age ])).values() ],
  };
}

// ----- counting -----

function countExecution(result, trace, instance, staleRows) {
  const reference = new Set(instance.rows.map(rowKey));
  const wrong = result.distinctRows - result.correctRows;
  const retracted = trace ? [ ...trace.retracted ] : [];
  const correctRetracted = retracted.filter(key => reference.has(key)).length;
  const kept = result.distinctRows - retracted.length;
  const correctKept = result.correctRows - correctRetracted;
  return {
    referenceRows: reference.size,
    deliveredRows: result.distinctRows,
    wrongRows: wrong,
    staleRowsExpected: staleRows,
    retractedRows: retracted.length,
    retractedAfterDelivery: trace ? trace.afterDelivery.size : 0,
    correctRowsRetracted: correctRetracted,
    wrongRowsKept: kept - correctKept,
    precision: kept > 0 ? correctKept / kept : 1,
    recall: reference.size > 0 ? correctKept / reference.size : 1,
  };
}

const median = (values) => {
  const sorted = [ ...values ].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? undefined : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    groups.set(keyOf(row), [ ...groups.get(keyOf(row)) ?? [], row ]);
  }
  return [ ...groups.values() ];
}
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
const percent = (part, whole) => whole > 0 ? `${(part / whole * 100).toFixed(2)}%` : '-';

/** The results jbr wrote, one JSON object per line. */
async function readResults(file) {
  const results = [];
  for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    if (line.startsWith('{')) {
      const { name, id, time, error, distinctRows, correctRows } = JSON.parse(line.replace(/,$/u, ''));
      results.push({ name, id, time, error: Boolean(error), distinctRows, correctRows });
    }
  }
  return results;
}

async function analyseCombination(dir, instances, conflicts) {
  const alg = /config-client-([^"/]+)\.json/u.exec(fs.readFileSync(Path.join(dir, 'jbr-experiment.json'), 'utf8'))[1];
  const executions = fs.readFileSync(Path.join(dir, 'proxy-stats.jsonl'), 'utf8').split('\n').filter(Boolean)
    .map(line => JSON.parse(line)).map(({ name, id, warmup }) => ({ name, id, warmup }));
  const results = await readResults(Path.join(dir, 'query-results-raw.json'));
  const measured = executions.map((execution, i) => ({ ...execution, i })).filter(({ warmup }) => !warmup);
  if (measured.length !== results.length || measured.some(({ name, id }, i) => name !== results[i].name || id !== results[i].id)) {
    throw new Error(`${dir}: proxy-stats.jsonl and query-results-raw.json list other executions`);
  }

  let traces = [];
  const retracting = alg.endsWith(RETRACTING);
  if (retracting) {
    const { received, unreadable } = await readLog(Path.join(dir, 'logs', 'sparql-endpoint-comunica.txt'));
    if (unreadable > 0) {
      console.warn(`Warning: ${unreadable} trace lines of ${dir} can't be read`);
    }
    traces = matchTraces(executions, received, instances);
  }

  const byKey = new Map(instances.map(instance => [ instance.key, instance ]));
  const seen = new Map();
  const delays = [];
  const rows = results.map((result, i) => {
    const key = `${result.name}#${result.id}`;
    const instance = byKey.get(key);
    const events = traces[measured[i].i];
    const trace = events && readTrace(events, instance.variables);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    // A complete execution: without an error and, with retraction, with its whole trace
    const complete = !result.error && (!retracting || Boolean(trace?.ended));
    if (complete && trace) {
      delays.push(...trace.delays);
    }
    return {
      alg,
      query: result.name,
      instance: result.id,
      execution: seen.get(key),
      complete,
      time: result.time,
      ...countExecution(result, trace, instance, conflicts.staleRows[key]),
      medianRetractionDelay: trace ? median(trace.delays) ?? '' : '',
    };
  });
  return { alg, rows, delays };
}

async function analyseRate(dir) {
  const conflicts = JSON.parse(fs.readFileSync(Path.join(dir, 'conflicts.json'), 'utf8'));
  const instances = readInstances(dir);
  const all = [];
  const table = [];
  for (const name of fs.readdirSync(dir).filter(entry => entry.startsWith('combination_')).sort()) {
    const { alg, rows, delays } = await analyseCombination(Path.join(dir, name), instances, conflicts);
    all.push(...rows);
    // Rows are only compared for complete executions: an unfinished one lacks rows for other reasons
    const complete = rows.filter(row => row.complete);
    const delivered = sum(complete, 'deliveredRows');
    const byInstance = groupBy(complete, row => `${row.query}#${row.instance}`);
    table.push({
      rate: conflicts.rate,
      configuration: alg,
      complete: `${complete.length}/${rows.length}`,
      'wrong delivered': percent(sum(complete, 'wrongRows'), delivered),
      'retracted later': percent(sum(complete, 'retractedAfterDelivery'), delivered),
      'retracted (all)': percent(sum(complete, 'retractedRows'), delivered),
      'median delay (ms)': median(delays) ?? '-',
      'precision (kept)': percent(delivered - sum(complete, 'retractedRows') - sum(complete, 'wrongRowsKept'), delivered - sum(complete, 'retractedRows')),
      'recall (kept)': percent(sum(complete, 'referenceRows') - complete.reduce((lost, row) => lost + row.referenceRows * (1 - row.recall), 0), sum(complete, 'referenceRows')),
      'mean time (ms)': byInstance.length === 0 ? '-' :
        Math.round(byInstance.reduce((total, group) => total + median(group.map(row => row.time)), 0) / byInstance.length),
    });
  }
  const header = Object.keys(all[0]);
  fs.writeFileSync(Path.join(dir, 'conflicts-executions.csv'),
    `${[ header, ...all.map(row => header.map(field => row[field])) ].map(row => row.join(',')).join('\n')}\n`);
  return table;
}

async function main() {
  const args = process.argv.slice(2);
  const dirs = args.length > 0 ?
    args.map(dir => Path.resolve(dir)) :
    fs.readdirSync(ROOT).filter(name => /^output-[\d.]+$/u.test(name)).sort().map(name => Path.join(ROOT, name));
  if (dirs.length === 0) {
    throw new Error('No output-<rate>/ directories: run npm run vary -- run first');
  }
  const table = [];
  for (const dir of dirs) {
    table.push(...await analyseRate(dir));
  }
  console.table(table);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = { normalize, rowKey, valueOf, readLog, matchTraces, readTrace, countExecution, median, analyseRate };
