'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const Path = require('node:path');
const { createHash } = require('node:crypto');
const inject = require('../scripts/inject-conflicts.js');
const analyse = require('../scripts/analyse-conflicts.js');

const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const LISTING_OF = 'http://fedshop.example.org/vocab#listingOf';
const BASE = 'http://proxy/';
const product = n => `${BASE}producer0/products/2001-01#Product${n}`;
const QUERY = `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
# comment
SELECT DISTINCT ?product ?label WHERE {
    ?product rdfs:label ?label .
}
`;

/** A brand with n products, each listed by a known and a discoverable shop. */
function benchmark(n = 10, reached = [ 'vendor0', 'vendor1' ]) {
  const root = fs.mkdtempSync(Path.join(os.tmpdir(), 'conflicts-'));
  const dir = Path.join(root, 'benchmark');
  const instance = Path.join(dir, 'workload', 'q01', 'instance_0');
  fs.mkdirSync(instance, { recursive: true });
  fs.mkdirSync(Path.join(dir, 'data'));
  const numbers = Array.from({ length: n }, (_, i) => i);
  const write = (name, lines) => fs.writeFileSync(Path.join(dir, 'data', `${name}.nt`), lines.join(''));
  write('producer0', numbers.map(i => `<${product(i)}> <${LABEL}> "label, ${i}"@en .\n`));
  for (const shop of [ 'vendor0', 'vendor1' ]) {
    write(shop, numbers.map(i => `<${BASE}${shop}/Product${i}#it> <${LISTING_OF}> <${product(i)}> .\n`));
  }
  const publisher = (name, kind, known) => ({ kind, known, storage: `${BASE}${name}/`, file: `${name}.nt`, triples: n });
  fs.writeFileSync(Path.join(dir, 'publishers.json'), JSON.stringify({
    producer0: publisher('producer0', 'producer', false),
    vendor0: publisher('vendor0', 'vendor', true),
    vendor1: publisher('vendor1', 'vendor', false),
  }));
  fs.writeFileSync(Path.join(dir, 'placements.nq'), '');
  fs.writeFileSync(Path.join(instance, 'plain.sparql'), QUERY);
  fs.writeFileSync(Path.join(instance, 'plain-results.csv'),
    `"product","label"\n${numbers.map(i => `"${product(i)}","label, ${i}"\n`).join('')}`);
  const reachedPath = Path.join(root, 'reached.json');
  fs.writeFileSync(reachedPath, JSON.stringify({ instances: { 'q01#0': {
    query: createHash('sha256').update(QUERY).digest('hex'), publishers: reached,
  }}}));
  return { dir, config: { predicate: LABEL, suffix: ' (old)', stores: [ 'vendor' ], seed: 42, reachedPath }};
}

test('a conflicting literal keeps its language', () => {
  assert.equal(inject.staleLiteral('"a \\"b\\""@en', ' (old)'), '"a \\"b\\" (old)"@en');
  assert.throws(() => inject.staleLiteral('"1"^^<http://www.w3.org/2001/XMLSchema#integer>', ' (old)'));
});

test('finds the subjects of a predicate, written prefixed or in full', () => {
  const query = `PREFIX r: <http://www.w3.org/2000/01/rdf-schema#>\n# ?no r:label ?comment\n?a r:label ?x .\n<urn:b> <${LABEL}> ?y . ?a r:labels ?z .`;
  assert.deepEqual(inject.subjectsOf(query, LABEL), [ { subject: '?a', value: 'x' }, { subject: '<urn:b>', value: 'y' }]);
});

test('a larger rate keeps the conflicts of a smaller one, and the same rate gives the same conflicts', () => {
  const { dir, config } = benchmark(20);
  const injected = rate => inject.chooseConflicts(config, dir, rate).injected.map(conflict => JSON.stringify(conflict));
  assert.equal(injected(0).length, 0);
  assert.equal(injected(0.1).length, 2);
  assert.equal(injected(0.5).length, 10);
  assert.deepEqual(injected(0.5).slice(0, 2), injected(0.1));
});

test('only stores that a query reaches get conflicts', () => {
  const { dir, config } = benchmark(10, [ 'vendor1' ]);
  assert.ok(inject.chooseConflicts(config, dir, 1).injected.every(({ store }) => store === 'vendor1'));
  const none = benchmark(10, []);
  assert.equal(inject.chooseConflicts(none.config, none.dir, 1).eligibleProducts, 0);
});

test('refuses a reached-publishers list of another generation', () => {
  const { dir, config } = benchmark();
  fs.appendFileSync(Path.join(dir, 'workload/q01/instance_0/plain.sparql'), '# changed');
  assert.throws(() => inject.chooseConflicts(config, dir, 1), /another generation/u);
});

test('writes a conflict to the endpoint data and the document of the store', () => {
  const { dir, config } = benchmark(1, [ 'vendor0' ]);
  inject.writeConflicts(dir, inject.chooseConflicts(config, dir, 1));
  const triple = `<${product(0)}> <${LABEL}> "label, 0 (old)"@en`;
  assert.ok(fs.readFileSync(Path.join(dir, 'data/vendor0.nt'), 'utf8').endsWith(`${triple} .\n`));
  assert.equal(fs.readFileSync(Path.join(dir, 'placements.nq'), 'utf8'), `${triple} <${BASE}vendor0/Product0> .\n`);
  assert.equal(JSON.parse(fs.readFileSync(Path.join(dir, 'publishers.json'), 'utf8')).vendor0.triples, 2);
});

test('a retraction that is undone is not counted', () => {
  const retract = (label, onArrival, age) => ({ e: 'retract', onArrival, age, row: { label }});
  const trace = analyse.readTrace([
    retract('"old"@en', false, 100), retract('"copy"', false, 100), { e: 'restore', row: { label: '"copy"' }},
    retract('"late"', true, 0), { e: 'end' },
  ], [ 'label' ]);
  assert.deepEqual([ ...trace.retracted ], [ '["old"]', '["late"]' ]);
  assert.deepEqual([ trace.afterDelivery.size, trace.delays, trace.ended ], [ 1, [ 100 ], true ]);
});

test('values compare as in the reference', () => {
  assert.equal(analyse.rowKey([ analyse.valueOf('"8037.050"^^http://www.w3.org/2001/XMLSchema#decimal'), 'urn:a' ]), '["8037.05","urn:a"]');
});

test('counts kept and retracted rows, and an execution without its log', async() => {
  const dir = fs.mkdtempSync(Path.join(os.tmpdir(), 'conflicts-output-'));
  const combination = Path.join(dir, 'combination_0');
  fs.mkdirSync(Path.join(combination, 'logs'), { recursive: true });
  const { dir: clean } = benchmark(2);
  fs.cpSync(Path.join(clean, 'workload'), Path.join(dir, 'workload'), { recursive: true });
  fs.writeFileSync(Path.join(dir, 'conflicts.json'), JSON.stringify({ rate: 0.5, staleRows: { 'q01#0': 1 }}));
  fs.writeFileSync(Path.join(combination, 'jbr-experiment.json'), '"input/configs/config-client-x-retract-claimed.json"');
  fs.writeFileSync(Path.join(combination, 'proxy-stats.jsonl'), [ true, false, false ]
    .map(warmup => JSON.stringify({ name: 'q01', id: '0', warmup })).join('\n'));
  const result = JSON.stringify({ name: 'q01', id: '0', time: 10, distinctRows: 3, correctRows: 2 });
  fs.writeFileSync(Path.join(combination, 'query-results-raw.json'), `[\n${result},\n${result}\n]\n`);
  const run = event => `      Received query query: ${QUERY}\nWorker 19 got assigned a new query (1).\n${event}[retract-claimed] {"e":"end"}\n`;
  const old = { e: 'retract', onArrival: false, age: 40, row: { product: product(0), label: '"label, 0 (old)"@en' }};
  fs.writeFileSync(Path.join(combination, 'logs/sparql-endpoint-comunica.txt'),
    run('') + run(`[retract-claimed] ${JSON.stringify(old)}\n`));
  const [ row ] = await analyse.analyseRate(dir);
  assert.equal(row.complete, '1/2');
  assert.equal(row['wrong delivered'], '33.33%');
  assert.equal(row['retracted later'], '33.33%');
  assert.equal(row['precision (kept)'], '100.00%');
  assert.equal(row['recall (kept)'], '100.00%');
  assert.equal(row['median delay (ms)'], 40);
});
