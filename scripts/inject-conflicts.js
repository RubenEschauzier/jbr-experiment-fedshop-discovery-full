#!/usr/bin/env node
// Builds the benchmark with conflicting data: a store states a value for a product that the product's brand, which
// claims the product, does not hold. jbr prepare runs it through the experiment's generation commands:
//
//   data      copies the clean benchmark's data and adds the conflicts ($GENERATED/benchmark/conflicts.json lists them)
//   workload  copies the clean benchmark's queries and reference answers, so the clean answers stay the reference
//
// The clean benchmark is another experiment's generated/ (`clean` in vary-conflicts.json). CONFLICT_RATE sets the
// share of the eligible products that get a conflict; scripts/vary-conflicts.js sets it for every rate.
// Only Node's own modules are used.
'use strict';
const Path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

const ROOT = Path.resolve(__dirname, '..');
const CONFIG_NAME = 'vary-conflicts.json';
const TEMPLATE = 'jbr-experiment.json.template';
const LISTING_OF = 'http://fedshop.example.org/vocab#listingOf';
/** What the generator's later steps read from the data (the micro-benchmark's generator writes the same). */
const DATA_PARTS = [ 'data', 'placements.nq', 'publishers.json' ];
const WORKLOAD_PARTS = [ 'workload', 'workload-summary.csv' ];
const CONFLICTS = 'conflicts.json';

// ----- configuration -----

function loadConfig(root = ROOT) {
  const config = JSON.parse(fs.readFileSync(Path.join(root, CONFIG_NAME), 'utf8'));
  config.root = root;
  config.cleanPath = Path.resolve(root, process.env.CONFLICT_CLEAN || config.clean);
  config.reachedPath = Path.resolve(root, config.reachedPublishers);
  return config;
}

function parseRate(value) {
  const rate = Number(value);
  if (value === undefined || value === '' || !(rate >= 0 && rate <= 1)) {
    throw new Error('Set CONFLICT_RATE to a share between 0 and 1, or use npm run vary -- run');
  }
  return rate;
}

/** The clean benchmark must be complete, without conflicts, and generated as this experiment describes. */
function checkClean(config) {
  const clean = config.cleanPath;
  const marker = Path.join(clean, 'fedshop-discovery.json');
  if (!fs.existsSync(marker)) {
    throw new Error(`${clean} is no complete generation (it has no fedshop-discovery.json): run jbr prepare in that ` +
      `experiment first, or point \`clean\` in ${CONFIG_NAME} (or CONFLICT_CLEAN) at another one`);
  }
  const by = JSON.parse(fs.readFileSync(marker, 'utf8'));
  if (by.dataGenerationCommand || by.workloadGenerationCommand || fs.existsSync(Path.join(clean, 'benchmark', CONFLICTS))) {
    throw new Error(`${clean} is not clean: it was made with generation commands of its own`);
  }
  const image = /"generatorImage":\s*"([^"]+)"/u.exec(fs.readFileSync(Path.join(config.root, TEMPLATE), 'utf8'))[1];
  if (by.generatorImage !== image) {
    throw new Error(`${clean} was generated with ${by.generatorImage}, this experiment uses ${image}`);
  }
  const overrides = file => fs.readFileSync(file, 'utf8');
  if (overrides(Path.join(clean, 'overrides.yaml')) !== overrides(Path.join(config.root, 'input/discovery-overrides.yaml'))) {
    throw new Error(`${clean}/overrides.yaml differs from input/discovery-overrides.yaml`);
  }
}

// ----- reading the benchmark -----

const documentOf = iri => iri.split('#', 1)[0];

/** [subject, predicate, object] of an N-Triples line, as written. */
function terms(line) {
  const match = /^(\S+) (\S+) (.*) \.\s*$/u.exec(line);
  return match ? match.slice(1) : undefined;
}

function linesOf(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
}

/** Records of an RFC 4180 CSV file. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') {
        field += c;
      } else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      rows.push([ ...row, field ]);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field || row.length > 0) {
    rows.push([ ...row, field ]);
  }
  return rows;
}

function readInstances(benchmark) {
  const workload = Path.join(benchmark, 'workload');
  const byNumber = (a, b) => Number(/\d+$/u.exec(a)[0]) - Number(/\d+$/u.exec(b)[0]);
  return fs.readdirSync(workload).filter(name => /^q\d+$/u.test(name)).sort(byNumber)
    .flatMap(template => fs.readdirSync(Path.join(workload, template)).filter(name => /^instance_\d+$/u.test(name))
      .sort(byNumber).map((name) => {
        const dir = Path.join(workload, template, name);
        const [ variables = [], ...rows ] = parseCsv(fs.readFileSync(Path.join(dir, 'plain-results.csv'), 'utf8'));
        return {
          key: `${template}#${name.slice('instance_'.length)}`,
          query: fs.readFileSync(Path.join(dir, 'plain.sparql'), 'utf8'),
          variables,
          rows,
        };
      }));
}

/** The variables and IRIs a query asks the predicate of, with the variable of the value. */
function subjectsOf(query, predicate) {
  const names = [ `<${predicate}>` ];
  for (const [ , prefix, iri ] of query.matchAll(/PREFIX\s+(\w*:)\s*<([^>]*)>/giu)) {
    if (predicate.startsWith(iri)) {
      names.push(prefix + predicate.slice(iri.length));
    }
  }
  const escaped = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|');
  const pattern = new RegExp(`(\\?\\w+|<[^>\\s]+>)\\s+(?:${escaped})\\s+\\?(\\w+)`, 'gu');
  return [ ...query.replace(/^\s*#.*$/gmu, '').matchAll(pattern) ].map(([ , subject, value ]) => ({ subject, value }));
}

/**
 * The products whose value of the predicate an instance's answer shows, each with the number of its rows: each of
 * these rows gets a stale twin when a source states another value.
 */
function productsShown(instance, predicate, isProduct) {
  const shown = new Map();
  for (const { subject, value } of subjectsOf(instance.query, predicate)) {
    if (!instance.variables.includes(value)) {
      continue;
    }
    const column = instance.variables.indexOf(subject.slice(1));
    for (const row of instance.rows) {
      const product = subject.startsWith('<') ? subject.slice(1, -1) : row[column];
      if (product && isProduct(product)) {
        const rows = shown.get(product) ?? new Set();
        rows.add(JSON.stringify(row));
        shown.set(product, rows);
      }
    }
  }
  return new Map([ ...shown ].map(([ product, rows ]) => [ product, rows.size ]));
}

/** Per instance, the publishers traversal reaches; fails when the list is for other queries. */
function readReached(config, instances) {
  const list = JSON.parse(fs.readFileSync(config.reachedPath, 'utf8'));
  return new Map(instances.map(({ key, query }) => {
    const entry = list.instances[key];
    if (!entry || entry.query !== createHash('sha256').update(query).digest('hex')) {
      throw new Error(`${config.reachedPath} has no entry for the ${key} of the clean benchmark: it was made for ` +
        'another generation');
    }
    return [ key, new Set(entry.publishers) ];
  }));
}

// ----- choosing the conflicts -----

/** A number in [0, 1) that depends only on the seed and the text: a larger rate keeps the conflicts of a smaller one. */
function draw(seed, text) {
  return createHash('sha256').update(`${seed}\n${text}`).digest().readUInt32BE(0) / 2 ** 32;
}

/** A literal with the suffix at the end of its text; its language or datatype stays. */
function staleLiteral(literal, suffix) {
  const match = /^("(?:[^"\\]|\\.)*)"(@[\w-]+)?$/u.exec(literal);
  if (!match) {
    throw new Error(`Can only make a conflicting value of a plain or language-tagged literal, not of ${literal}`);
  }
  return `${match[1]}${suffix}"${match[2] ?? ''}`;
}

function chooseConflicts(config, benchmark, rate) {
  const publishers = JSON.parse(fs.readFileSync(Path.join(benchmark, 'publishers.json'), 'utf8'));
  const file = name => Path.join(benchmark, 'data', publishers[name].file);

  // What the brands hold
  const brandOf = new Map();
  const held = new Map();
  for (const [ name, info ] of Object.entries(publishers).filter(([ , p ]) => p.kind === 'producer')) {
    for (const line of linesOf(file(name))) {
      const [ s, p, o ] = terms(line);
      if (p === `<${config.predicate}>` && /#Product\d+>$|\/Product\d+#it>$/u.test(s) && s.startsWith(`<${info.storage}`)) {
        const product = s.slice(1, -1);
        brandOf.set(product, name);
        held.set(product, [ ...held.get(product) ?? [], o ]);
      }
    }
  }

  // The listings of every product
  const listings = new Map();
  for (const [ name ] of Object.entries(publishers).filter(([ , p ]) => config.stores.includes(p.kind))) {
    for (const line of linesOf(file(name))) {
      const [ s, p, o ] = terms(line);
      if (p === `<${LISTING_OF}>`) {
        const product = o.slice(1, -1);
        listings.set(product, [ ...listings.get(product) ?? [], { store: name, listing: s.slice(1, -1) }]);
      }
    }
  }

  const instances = readInstances(benchmark);
  const reached = readReached(config, instances);
  const eligible = new Map();
  for (const instance of instances) {
    for (const [ product, rows ] of productsShown(instance, config.predicate, iri => brandOf.has(iri))) {
      eligible.set(product, [ ...eligible.get(product) ?? [], { key: instance.key, rows }]);
    }
  }

  // Only a store that a query reaches can deliver the conflict to it
  const products = [];
  const unlisted = [];
  for (const [ product, uses ] of eligible) {
    const stores = (listings.get(product) ?? [])
      .map(listing => ({ ...listing, instances: uses.filter(({ key }) => reached.get(key).has(listing.store)) }))
      .filter(listing => listing.instances.length > 0)
      .sort((a, b) => a.store < b.store ? -1 : 1);
    if (stores.length > 0) {
      products.push({ product, stores });
    } else {
      unlisted.push(product);
    }
  }
  products.sort((a, b) => draw(config.seed, a.product) - draw(config.seed, b.product));

  const conflicts = products.slice(0, Math.round(rate * products.length)).map(({ product, stores }) => {
    const { store, listing, instances: uses } =
      stores[Math.floor(draw(config.seed, `store of ${product}`) * stores.length)];
    const values = [ ...held.get(product) ].sort();
    const stale = staleLiteral(values[0], config.suffix);
    if (values.includes(stale)) {
      throw new Error(`The brand of ${product} holds ${stale}`);
    }
    return {
      product,
      brand: brandOf.get(product),
      store,
      storeKnown: publishers[store].known,
      document: documentOf(listing),
      value: values[0],
      stale,
      staleRows: Object.fromEntries(uses.map(({ key, rows }) => [ key, rows ])),
    };
  });
  const staleRows = Object.fromEntries(instances.map(({ key }) =>
    [ key, conflicts.reduce((sum, conflict) => sum + (conflict.staleRows[key] ?? 0), 0) ]));
  return {
    rate,
    seed: config.seed,
    predicate: config.predicate,
    eligibleProducts: products.length,
    productsWithoutReachedStore: unlisted.length,
    conflicts: conflicts.length,
    conflictsAtKnownStores: conflicts.filter(conflict => conflict.storeKnown).length,
    /** Per instance, the wrong rows a complete evaluation without claims adds to the reference answer. */
    staleRows,
    injected: conflicts,
  };
}

// ----- writing -----

/**
 * Adds every conflict to its store's graph, which its endpoint serves, and to placements.nq, which puts it in the
 * store's document: the generator leaves a publisher's triples about another one's resources out of its documents.
 */
function writeConflicts(benchmark, chosen) {
  const publishersPath = Path.join(benchmark, 'publishers.json');
  const publishers = JSON.parse(fs.readFileSync(publishersPath, 'utf8'));
  const placements = [];
  for (const { product, store, document, stale } of chosen.injected) {
    const triple = `<${product}> <${chosen.predicate}> ${stale}`;
    const info = publishers[store];
    fs.appendFileSync(Path.join(benchmark, 'data', info.file), `${triple} .\n`);
    info.triples++;
    placements.push(`${triple} <${document}> .\n`);
  }
  fs.appendFileSync(Path.join(benchmark, 'placements.nq'), placements.join(''));
  fs.writeFileSync(publishersPath, JSON.stringify(publishers, null, 1));
  fs.writeFileSync(Path.join(benchmark, CONFLICTS), `${JSON.stringify(chosen, null, 1)}\n`);
}

function copyParts(from, to, parts) {
  fs.mkdirSync(to, { recursive: true });
  for (const part of parts) {
    fs.cpSync(Path.join(from, part), Path.join(to, part), { recursive: true, preserveTimestamps: true });
  }
}

function main() {
  const command = process.argv[2];
  if (![ 'data', 'workload' ].includes(command) || !process.env.GENERATED) {
    throw new Error('Usage: GENERATED=<directory> CONFLICT_RATE=<share> inject-conflicts.js <data|workload>');
  }
  const config = loadConfig();
  const benchmark = Path.join(process.env.GENERATED, 'benchmark');
  const clean = Path.join(config.cleanPath, 'benchmark');
  if (Path.resolve(benchmark) === Path.resolve(clean)) {
    throw new Error('The clean benchmark is the one to write');
  }
  if (command === 'workload') {
    copyParts(clean, benchmark, WORKLOAD_PARTS);
    console.log(`Copied the workload of ${clean}`);
    return;
  }
  const rate = parseRate(process.env.CONFLICT_RATE);
  checkClean(config);
  const chosen = chooseConflicts(config, clean, rate);
  copyParts(clean, benchmark, DATA_PARTS);
  writeConflicts(benchmark, chosen);
  console.log(`Added ${chosen.conflicts} conflicts (${rate * 100}% of ${chosen.eligibleProducts} products), ` +
    `${chosen.conflictsAtKnownStores} of them at known stores`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
}

module.exports = {
  loadConfig, checkClean, parseCsv, readInstances, subjectsOf, productsShown, draw, staleLiteral, chooseConflicts,
  writeConflicts, copyParts, DATA_PARTS, CONFLICTS,
};
