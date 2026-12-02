# My Experiment

This experiment was created with [jbr](https://github.com/rubensworks/jbr.js).

## Requirements

* [Node.js](https://nodejs.org/en/) _(1.12 or higher)_

## Installation

Before this experiment can be used, its dependencies must be downloaded first:

```bash
$ npm install
```

## Usage

Generate combinations to use all latest versions:
```bash
$ npm run jbr -- generate-combinations
```

Generate the dataset and queries:

```bash
$ npm run jbr -- prepare
```

Run the experiment locally:

```bash
$ npm run jbr -- run
```

The `output/` directory will now contain all experiment results.

## Usage if jbr is installed globally

If [jbr is installed globally](https://github.com/rubensworks/jbr.js/tree/master/packages/jbr#installation),
you can prepare and run this experiment as follows:

```bash
$ jbr prepare
$ jbr run
```

## The coverage axis

This experiment is axis A1 (coverage) of the evaluation plan
(`experiments-micro-benchmarks/EVALUATION-PLAN.md`). It varies the share f of the discoverable endpoints around the
default point of the full experiment (`jbr-experiment-fedshop-discovery-full`, branch `master`), and is otherwise
the same experiment: the same overrides, configurations, Dockerfiles and combinations. It differs in:

| | full experiment (the default point) | this experiment |
|---|---|---|
| `services.brands`, `.shops`, `.review_sites` | 1.0 | f ∈ {0, 0.25, 0.5, 0.75, 1}, written per fraction by the script |
| combinations run | all 5 | pattern-only and the final configuration; at f = 0 also traversal only (SteMs and default join) |
| `queryRunnerReplication` | 6 (+ 1 warm-up) | 3 (+ 1 warm-up) |
| `queryInstances` | all | all (10 instances of each of the 16 templates) |

f = 1 is the default point's coverage. It is run here too, so that every point of the axis has the same queries,
replications and generator, and the script checks its data against the other fractions'. At f = 0 the known members (half the shops and review
sites) still have their endpoint, so f = 0 is "known federation + traversal", not pure traversal.

```bash
setsid nohup ./run-vary.sh > output/run-vary.log 2>&1 < /dev/null &
```

`run-vary.sh` removes every image the experiment uses (so the first prepare pulls the template's generator image and
the newest `:dev` engine image and rebuilds the client images on them), generates the combinations and runs every
fraction with `npm run vary -- run`. The images are removed only once: all fractions must come from the same
generator, or the fingerprint check stops the run. Progress is in `output/STATUS`.

## Configurations

The `alg` factor, in combination order (the same as in the full experiment):

| combination | `alg` | configuration | runs here |
|---|---|---|---|
| 0 | `derived` | derived full: traversal + composite sources (stars and chains of 2, star-first), whole composites | no |
| 1 | `derived-pattern-only` | pattern-only: traversal + every triple pattern delegated to the pod's endpoint (the baseline) | every fraction |
| 2 | `derived-extended-bound` | derived full + extended blocks + bound composites: the final configuration | every fraction |
| 3 | `adaptive-only` | traversal only: the same SteMs join and known federation members, no delegation (the floor) | f = 0 |
| 4 | `default` | traversal only with Comunica's default join, and known federation members: the reference for the SteMs join | f = 0 |

All combinations build on one Dockerfile, `input/dockerfiles/Dockerfile-client`, on the engine image
`rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev`,
and differ only in their engine config, `input/configs/config-client-<alg>.json`. `derived-extended-bound`
imports the engine's `config-fedshop-discovery-adaptive-derived-resources-hybrid-federation-extended-bound.json`,
which turns on extended blocks (`extendBlocks`) and bound composites (`boundComposites`).

If the full run does not confirm the final configuration, the plan falls back to derived full: replace
`derived-extended-bound` by `derived` in `combinations` of `vary-endpoint-fraction.json`.

## Varying the fraction of publishers with an endpoint

`scripts/vary-endpoint-fraction.js` runs the experiment once per fraction of the discoverable publishers with a SPARQL endpoint. Every fraction needs its own generation. The data and queries stay the same, and the script checks that they do. The combinations share one generation (`commonGenerated` in `jbr-combinations.json`), so every fraction is generated once and run for the combinations it selects.

```bash
npm run vary -- plan          # writes into vary-endpoint-fraction.json what each fraction means
npm run vary -- run           # [--force] redoes fractions that are already done
```

The generator image (`generatorImage`) must support the `services` section of `input/discovery-overrides.yaml`. Images from before it ignore the section and give every fraction the same endpoints, so check `generatorImage` before a run.

Which publishers have an endpoint is the generator's `services` section. Known shops and review sites always have one, and the taxonomy and reviewers never do. For brands, discovered shops and discovered review sites, `services.select` chooses how:

- `largest`: the largest publishers of a kind (by products, offers or reviews), the given share of their number. Brand sizes follow a Zipf distribution, so a share of the brands holds a larger share of the products.
- `data`: the publishers in a seeded random order, as many as it takes to hold the given share of the kind's products, offers or reviews. This overshoots by less than one publisher. A larger share takes a longer prefix of the same order, so it keeps every endpoint of a smaller one.

`vary-endpoint-fraction.json`:

| Key | Default | |
|---|---|---|
| `fractions` | required | the fractions, as numbers or `{ "fraction": 0.25 }`; an entry may set its own `combinations`. `plan` and `run` write each entry out in full. With `largest`: `brandsWithEndpoint`, `productsWithEndpoint` and `productFraction`, exact. With `data`: `productFractionTarget` and `memberFractionTarget`, which the run reaches or exceeds (see `endpoint-fraction.json` for what it reached) |
| `combinations` | all | the combinations every fraction runs, unless the fraction sets its own: a list of factor values. With one factor (`alg`), a value is the factor's value, such as `"derived-pattern-only"`; otherwise an object such as `{ "alg": "derived" }`, which selects every combination with those values. The script checks that `combinations/` matches `jbr-combinations.json` |
| `select` | `data` | `services.select` for every fraction |
| `kinds` | `["brands", "shops", "review_sites"]` | which of `services.brands`, `.shops` and `.review_sites` get the fraction; the others keep the base overrides' value |
| `baseOverrides` | `input/discovery-overrides.yaml` | the overrides every fraction starts from. It must set `brands.products`, `count`, `zipf` and `min_products`; its `services` section gives the values of the kinds that don't vary |
| `jbr` | `["npm", "run", "jbr", "--"]` | how jbr is run in the experiment |
| `experiment` | the config's directory | the experiment |
| `dataDigest` | | the digest the data and queries must have (from an earlier `endpoint-fraction.json`), for example to check that another machine generates the same data |

Per fraction, smallest first, `run`:

1. checks that every combination's `output/` is empty (apart from `.keep`), so a run is never mixed with another's;
2. writes `input/discovery-overrides.endpoints-<fraction>.yaml`: the base, with its `services` section replaced by the fraction's. It points `configOverrides` in every `combinations/combination_<i>/jbr-experiment.json` at that file for `jbr prepare`, then sets it back;
3. removes the previous generation (`generated/benchmark`, `logs`, `queries` and the marker), so `jbr prepare` generates from scratch and reloads the databases;
4. checks the endpoints: with `largest`, that the brands and products match the plan; with `data`, that every kind holds at least its share behind an endpoint;
5. fingerprints the data and queries (SHA-256): every publisher's graph, the placements, links and categories, every storage's documents (each storage root's `.meta` without its `void:sparqlEndpoint` line), `publishers.json` without `service`, `port` and `endpoint`, every instance's queries and reference answers, the known endpoints and `generated/queries/*.json`. The fingerprint must equal that of every complete `output-*/`;
6. checks that the endpoints are nested with every complete `output-*/`: a smaller fraction's endpoints are a subset, a larger one's a superset. It warns when a fraction has the very same endpoints as another, which is a wasted run. Complete outputs must come from the same design (`select`, `kinds` and the base's `services`);
7. runs the fraction's combinations (`jbr run`, or `jbr run -c <i>` per combination when it runs only some) and moves each one's `output/` to `output-<fraction>/combination_<i>/`, with that combination's `jbr-experiment.json` (its factor values). It adds `overrides.yaml`, `publishers.json`, `workload-summary.csv`, `fedshop-discovery.json`, `fingerprint.json`, `coverage.csv` and, last, `endpoint-fraction.json` (which lists the combinations that ran) to `output-<fraction>/`.

If a check fails, nothing is run, and a fingerprint that differs is kept in `fingerprint-mismatch-<fraction>.json`. A fraction whose `output-<fraction>/` has an `endpoint-fraction.json` is skipped, so a stopped `run` resumes where it left off; a fraction whose `combinations` change later is skipped too, so redo it with `--force`. A fraction that fails during `jbr run` leaves its output in the combinations' `output/`; move it away before running again.

`endpoint-fraction.json` is the fraction as generated. Per kind it gives the known and discoverable publishers, those with an endpoint, and the share of their products, offers or reviews behind one. For brands it also gives `poolFraction`, the same share over the products that shops and review sites deal in (`members.pool`). Over all discoverable publishers, including the reviewers, it gives `discoverableTripleFraction`. `coverage.csv` has one row per query instance: the discoverable publishers its answer needs (the workload analysis' `storages_needed`), how many of them have an endpoint, and which share of their triples.

## Changes

**2026-12-02: the query services on one port, and a fixed server budget.**
* Generator image `rubeneschauzier/fedshop-discovery-generator:0.4.0` (was `:dev` of 2026-11-30): every query service
  of a Virtuoso container listens on one port, under its own host name, instead of on a port of its own; the engines
  see the same URLs. *Why:* with a port per service the main Virtuoso container was overloaded under load: its log
  reported `No Web Server threads available` and `System is under high load`, and it spent far more CPU per request.
  In the n-pods axis at x0.5 (`experiment/vary-n-pods`), with the same data and requests, the main container's CPU
  per query fell from 146 s to 9.8 s with pattern-only and from 195 s to 12.1 s with derived-extended-bound, and the
  total time of each arm halved. At fraction 0 the main container serves no discovered services; from fraction 0.25
  on it serves them as in the other experiments.
  `run-vary.sh` now removes the template's generator image on a fresh start, not `:dev`.
* `@rubeneschauzier/jbr-experiment-fedshop-discovery` `^0.6.0`, with `cpusDiscovered` `0-1`, `cpusKnown` `2-3` and
  `cpusOther` `4-7` (the VMs have 8 cores): while serving, the main Virtuoso container and the Solid server share two
  cores, the known Virtuoso container has two, and the engine (still capped at one core) and the proxy run on the
  other four, never on the servers' cores. *Why:* without a limit, a configuration that moves work to the servers
  could gain from a server larger than the client. The discovered publishers' documents and services share one
  budget, so a configuration that asks more of the services leaves less for the documents; the known endpoints have
  their own, as they are the same for every configuration. Cores rather than a CPU quota, as Virtuoso became slower
  under a quota.
* Results from before this date ran with a port per service and unpinned servers and are superseded.

**2026-12-01: the arms differ in their engine config only.**
* One Dockerfile, `input/dockerfiles/Dockerfile-client`, for every combination. `derived-extended-bound` imports the
  engine config `config-fedshop-discovery-adaptive-derived-resources-hybrid-federation-extended-bound.json`
  instead of setting `DERIVED_EXTEND_BLOCKS=1` and `DERIVED_BOUND_COMPOSITES=1` in a Dockerfile of its own. *Why:*
  the engine reads extended blocks and bound composites as config options now, and refuses the variables (an old
  Dockerfile then fails at the start rather than running without them), so a configuration is one config file.
  This needs an engine image built after that change: with an older `:dev` the new engine config does not exist
  and the engine does not start.

**2026-12-01: the fingerprint walks large trees.**
* The file walk of the fingerprint collects every file into one array. *Why:* the same walk in
  `scripts/vary-scale.js` stopped x4 of the pod-size axis with `Maximum call stack size exceeded`: spreading a
  subtree's files into `push()` overflows the stack for a few hundred thousand files. Here it spreads one storage at
  a time, which has stayed below that, but a larger storage would hit it.

**2026-11-30: the generator, engine and jbr experiment package of 2026-11-30.**
* `clientLogLevel`: `warn` (was `error`), as in the full experiment. *Why:* the engine runs with `--lenient`, which
  turns a failing source into a warning and goes on without its answer. At `error` these warnings were not kept, so a
  lost answer left no trace.
* The generator image of 2026-11-30 (its proxy):
  * listens on the container's own addresses for the query services instead of on all addresses. *Why:* the
    service ports lie in Linux's ephemeral range, where Docker's DNS server (127.0.0.11) listens on a random port
    in every container on the network; about once in 60 starts the proxy failed on it with `EADDRINUSE`;
  * counts requests the engine closed before their answer ended (status 499), reported as `requestsAborted`.
    *Why:* such an answer is lost to the engine but was counted as neither an error nor a failure.
* `@rubeneschauzier/jbr-experiment-fedshop-discovery` `^0.3.0` (was `^0.2.0`). It sets Virtuoso's `IriCacheSize` to
  10,000,000 in both containers (`virtuosoIriCacheSize`), and `prepare` and `run` stop with the value to set when the
  caches cannot hold all IRIs and IRI prefixes of the data. *Why:* by default these caches held fewer entries than
  the data has, and under concurrent queries Virtuoso corrupted IRIs in its answers when it evicted from them: an
  answer had the right number of rows, but some IRIs carried another IRI's prefix, until Virtuoso restarted. Rows
  were lost without an error (q15 instance 0 lost half its rows in one run), and at larger pod sizes Virtuoso
  crashed. With caches that hold every entry, a replay of 264,000 logged queries at 128 at a time gave no wrong
  answer in two rounds, where it did within the first round before. The setting is written when a database is
  created, so it needs `jbr prepare -f`.
* The engine image of 2026-11-30 (`rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev`,
  `sha256:85e8d3040ea3…`):
  * sends the pattern requests that a composite already answers at once, as pattern-only does. Holding them back
    until the composites are answered is now the engine option `deferCompositeCoveredPatterns`, off by default.
    *Why:* on SolidBench holding back delayed the first row of discover-7 (0.41–0.43 s, against 0.32–0.33 s without
    it) and gained nothing;
  * decides whether a composite row anchored at a blank node was already produced by traversal using the pod it
    came from. *Why:* such a row was compared with the composites of whichever pod registered first, so it was not
    recognised and came out twice (SolidBench interactive-short-3: 12 rows instead of 9).

**2026-11-29: `default` also runs at f = 0, and all query instances.**
* `queryInstances` `[]`: all 10 instances of the 16 templates (was `[0]`). *Why:* one instance per template makes
  a template's result depend on that instance's constants; all instances average that out, as in the full experiment.
* Added `default` to the f = 0 combinations, next to `adaptive-only`. *Why:* so the SteMs join can be compared
  with Comunica's default join at coverage 0 too.

**2026-11-26: aligned with the full experiment of 2026-11-25 and with axis A1 of the evaluation plan.**
* Merged `master` (the full experiment): the `alg` factor, per-`alg` Dockerfiles and configs, the default-point
  `services` (`select: data`, all 1.0) and `generatorImage` `:dev`. See the full experiment's README for why. Dropped
  `derived-no-prio` and the single `Dockerfile-client`. Not taken over: `run-full.sh`, replaced by `run-vary.sh`.
* Fractions are 0, 0.25, 0.5, 0.75 and 1 (were 0 to 1 in steps of 0.2). *Why:* the plan's values. 1 is also the
  default point, but is run here as well: the generator is `:dev`, so only a run within this experiment is checked to
  have the same data as the other fractions.
* The script runs a subset of the combinations per fraction (`combinations` in `vary-endpoint-fraction.json`):
  pattern-only and the final configuration everywhere, traversal only at f = 0. *Why:* the plan runs traversal only
  at the default point and coverage 0 only, and budgets two configurations per dataset.
* 3 measured replications + 1 warm-up (was 6 + 1), and `queryInstances` `[0]` (was all). *Why:* the plan's
  replications for the axes, and the default point's queries (instance 0 of the 16 templates).
