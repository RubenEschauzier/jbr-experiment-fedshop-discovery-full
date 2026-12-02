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

## The pod-size axis

This experiment is axis A3 (pod size) of the evaluation plan
(`experiments-micro-benchmarks/EVALUATION-PLAN.md`). It varies the **data per pod** around the default point of the
full experiment (`jbr-experiment-fedshop-discovery-full`, branch `master`), with **the number of pods fixed**: 20 shops
(10 known), 20 review sites (10 known), 400 brands and 1,000 reviewers at every scale. Otherwise it is the same
experiment as the coverage axis (branch `experiment/vary-endpoint-fraction`) and the federation-size axis (branch
`experiment/vary-n-pods`): the same overrides, configurations, Dockerfiles, 3 measured replications + 1 warm-up,
all instances of every template, and the same script (`scripts/vary-scale.js`) with `vary-pod-size.json`.

| | x0.5 | x1 (default point) | x2 | x4 (optional) |
|---|---|---|---|---|
| offers per shop (`members.offers`, mean) | 500 | 1,000 | 2,000 | 4,000 |
| reviews per review site (`members.reviews`, mean) | 2,500 | 5,000 | 10,000 | 20,000 |
| reviews per reviewer (`members.reviews_per_reviewer`) | 50 | 100 | 200 | 400 |
| products, over all brands (`brands.products`) | 15,000 | 30,000 | 60,000 | 120,000 |
| products per brand: mean / largest / smallest | 37.5 / 789 / 16 | 75 / 1,380 / 32 | 150 / 2,554 / 64 | 300 / 4,906 / 129 |
| `brands.min_products` | 10 | 20 | 40 | 80 |
| query timeout / runner fallback | 180 s / 300 s | 180 s / 300 s | 360 s / 480 s | 720 s / 840 s |
| `virtuosoBuffersMain` / `virtuosoBuffersKnown` | 340,000 / 85,000 | 340,000 / 85,000 | 680,000 / 170,000 | 1,360,000 / 340,000 |
| memory needed (estimate) | 13.7 GiB | 13.7 GiB | 17.5 GiB | 24.9 GiB |

What is scaled along, as in the plan:
* **`members.reviews_per_reviewer`**, so that the reviewers (reviews ÷ reviews per reviewer, 50 per review site) stay
  1,000 pods;
* **`brands.min_products`**, so that the spread over the brands keeps its shape. It does not bind at any point (the
  smallest brand is above it), so the brand sizes are the default point's times the scale, up to rounding.

What stays: `members.shops`, `members.review_sites`, `brands.count`, **`members.pool`** (10,000: 2,000 per market)
and `known.ratio`. The known members are the same 10 + 10 at every point, but, unlike in A2, their data grows with
the scale too; that is why `virtuosoBuffersKnown` grows here.

x1 is the default point itself: its overrides are byte-identical to `input/discovery-overrides.yaml`. A member's
number of offers or reviews is `(g / 3) × mean + 1`, with g drawn per member from a seeded generator that does not
depend on the mean, so every member grows by the same factor and the spread between members is kept.

**Caveats:**
* **The pool is fixed, so the products shops and review sites deal in become a smaller share of the brands'
  catalog:** 67%, 33%, 17% and 8% at x0.5, x1, x2 and x4. A brand pod at x4 holds 4 times the products, but the
  extra ones are almost never offered or reviewed: they are data the brand's composites and documents carry without
  matching a member.
* **Documents per pod grow less than the data:** a shop has one listing per product it sells, out of its market's
  2,000, and a product-page review site one page per product. Once most of a market's products are listed, more
  offers or reviews make the listings and pages larger (more rows per composite), not more numerous. Brands by month
  are bounded by the publish months. `point.json` records triples and documents per pod per kind, so this is
  measured, not assumed.

### Running

```bash
setsid nohup ./run-vary.sh > output/run-vary.log 2>&1 < /dev/null &               # x0.5, x1, x2
setsid nohup ./run-vary.sh --include 4 > output/run-vary.log 2>&1 < /dev/null &   # and x4
npm run vary -- status                                                             # what is done, and x4's gate
```

**x4 is optional.** It runs only with `--include 4`, and only if x2 passes its gate: no combination failed more than
10% of its executions at x2 (an error, an answer incomplete against the reference, or a run into the timeout), and
the components' peak memory stayed below 80% of the host's. `--ignore-gate` runs it anyway. Complete points are
skipped, so `--include 4` after x2 runs only x4.

`run-vary.sh` removes every image the experiment uses on a fresh start, so prepare pulls the template's generator
image and the newest `:dev` engine image. Once a point is complete it keeps them, since every point must come from
the same generator and
engine; `--fresh-images` removes them anyway. Progress is in `output/STATUS`.

The three axes use the same image names: run them one after the other on a host, not at once.

## Configurations

The `alg` factor, in combination order (the same as in the full experiment):

| combination | `alg` | configuration | runs here |
|---|---|---|---|
| 0 | `derived` | derived full: traversal + composite sources (stars and chains of 2, star-first), whole composites | no |
| 1 | `derived-pattern-only` | pattern-only: traversal + every triple pattern delegated to the pod's endpoint (the baseline) | every point |
| 2 | `derived-extended-bound` | derived full + extended blocks + bound composites: the final configuration | every point |
| 3 | `adaptive-only` | traversal only: the same SteMs join and known federation members, no delegation (the floor) | no |
| 4 | `default` | traversal only with Comunica's default join, and known federation members: the reference for the SteMs join | no |
| 5 | `fedx` | FedX in Comunica: Comunica's own federation over every endpoint, no traversal: ASK source selection, exclusive groups, bound joins (blocks of 16) | every point |
| 6 | `fedx-no-bind` | as `fedx`, without the joins that send bindings to a source: every operation fetched whole and joined locally | every point |

The `form` factor is the query form (the package's `queryForm`, 0.5.0 or later): `plain` for every traversal arm, `federation`
for the FedX arms, which get every publisher's endpoint (known or not) as their sources and no documents, the
federation given up front as FedX expects. Both FedX arms import an engine config of the same engine image
(`config-fedshop-discovery-fedx.json`, `-fedx-no-bind.json`), with the same HTTP layer and simulated latency as the
other arms. The taxonomy and the reviewers run no endpoint, so FedX cannot reach their data, and answers that need
it are incomplete: compare FedX's times with the other arms' only on the queries every compared arm answers
completely (`complete` and `recall` in `query-executions.csv`), and report its recall beside them.

All combinations build on one Dockerfile, `input/dockerfiles/Dockerfile-client`, on the engine image
`rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev`,
and differ only in their engine config, `input/configs/config-client-<alg>.json`. `derived-extended-bound`
imports the engine's `config-fedshop-discovery-adaptive-derived-resources-hybrid-federation-extended-bound.json`,
which turns on extended blocks (`extendBlocks`) and bound composites (`boundComposites`).

## The script: `scripts/vary-scale.js`

```bash
npm run vary -- plan      # checks every point and writes into vary-pod-size.json what it means
npm run vary -- run       # [--include <labels>] [--force] [--ignore-gate] [--ignore-checks]
npm run vary -- status    # pods, data, failures and memory per point; whether the gates pass
npm test                  # unit tests of the script
```

The script is shared with the federation-size axis (A2, `vary-n-pods.json`); the config says which axis it runs.
Without a config argument it uses the one `vary-*.json` in the directory.

`vary-pod-size.json` (and `vary-n-pods.json` for A2):

| Key | Default | |
|---|---|---|
| `scaled` | required | `{ "section.key": rule }`: the overrides a point scales by its scale s. `scale`: the base value times s. `discoverable` (`members.shops`, `members.review_sites` only): the known members stay, the others times s; `known.ratio` is then set per point so that the generator keeps exactly `known`. `members` (for `members.pool`): the base value times the growth of the shops and review sites together. A list of keys scales them all by `scale` |
| `perPod` | `same` | what a point compares with the other points. `same` (A2): the pods keep their size and the known members their triples. `scaled` (A3): every kind keeps its number of pods, and the products, offers and reviews per pod grow with the scale |
| `known` | the base's | the known shops and review sites every point must have: `{ "shops": 10, "review_sites": 10 }` |
| `combinations` | all | the combinations every point runs, unless the point sets its own: values of the `alg` factor (or objects of factor values) |
| `points` | required | the points, smallest scale first. Each: `scale`; optionally `label` (default: the scale), `optional` (runs only with `--include <label>`), `gate` (`point`, `maxFailureShare` 0.1, `maxMemoryPercent` 80), `settings` (`jbr-experiment.json` settings for this point, by path, e.g. `hookSparqlEndpoint.queryTimeout`) and `combinations`. `plan` writes each point out in full: its overrides, its known members and its memory estimate |
| `baseOverrides` | `input/discovery-overrides.yaml` | the overrides every point starts from. It must set every key in `scaled`, and `known.ratio` (not `known.members`) |
| `jbr` | `["npm", "run", "jbr", "--"]` | how jbr is run in the experiment |
| `experiment` | the config's directory | the experiment |

**`plan` checks every point before anything runs** and refuses a point the generator would reject or that changes
the design. It recomputes, with the generator's own arithmetic:
* the brand sizes (`catalog.brand_sizes`): `brands.products` large enough for `count` and `min_products`, and at
  least `members.pool`;
* every market's pool (`markets.Markets`): enough products of the market's own brands;
* the known members (`publishing.choose_known`, per market, Python's rounding): exactly `known`;
* that every market has a shop and a review site.

It warns when a scaled value is not a whole number and was rounded.

**Per point, smallest scale first, `run`:**
1. skips a complete point (`output-<label>/point.json`), and an optional one without `--include`;
2. checks the gate, if any, against its point's `health.json`;
3. checks the memory estimate (Virtuoso's buffers × 8 KiB × 1.15, the engine's heap, 2 GiB for the rest) against
   the host, and warns when the disk may be too small (from the nearest complete point's generated bytes);
4. checks that every combination's `output/` is empty;
5. writes `input/discovery-overrides.scale-<label>.yaml` and points every combination's `jbr-experiment.json` at it,
   with the point's settings, until the point is done (then restores them, also after a failure or Ctrl+C);
6. `jbr prepare -f`: generates from scratch (the combinations share it) and reloads the databases;
7. checks the generator and engine images against the complete points', and the federation against the plan: as
   many shops, review sites and brands as the overrides give, and exactly `known` known shops and review sites. If
   either fails, nothing runs;
8. measures the federation (per kind: pods, triples, documents and products, offers or reviews per pod) and warns,
   with `perPod` `same`, when a kind's triples per pod, or the known members' triples, moved more than 20% from
   another point's; with `scaled`, when a kind's number of pods changed, or its products, offers or reviews per pod
   are more than 20% off the scale's ratio; and when a template has no instance to run;
9. runs the point's combinations (`jbr run -c <i>`) and moves each one's `output/` to `output-<label>/combination_<i>/`;
10. writes `health.json`, then `point.json` last (it marks the point complete).

`--force` redoes a complete point; its earlier output is moved to `output-<label>.replaced-<time>/`, not removed.

**`output-<label>/`** holds, besides the combinations' output: `overrides.yaml`, `publishers.json`,
`workload-summary.csv`, `fedshop-discovery.json` (the generator image), `instances.csv` (per query instance run:
its kind, category, reference rows, the publishers it needs and a hash of its query; queries differ per point, so
compare within a point), `health.json` (per combination: executions, errors, incomplete answers, runs into the
timeout, the queries that failed, each component's peak memory) and `point.json` (the overrides and settings, the
measured federation per kind, the images, the warnings).

## Changes

**2026-12-02: the query services on one port, and a fixed server budget.**
* Generator image `rubeneschauzier/fedshop-discovery-generator:0.4.0` (was `:dev` of 2026-11-30): every query service
  of a Virtuoso container listens on one port, under its own host name, instead of on a port of its own; the engines
  see the same URLs. *Why:* with a port per service the main Virtuoso container was overloaded under load: its log
  reported `No Web Server threads available` and `System is under high load`, and it spent far more CPU per request.
  In the n-pods axis at x0.5 (`experiment/vary-n-pods`), with the same data and requests, the main container's CPU
  per query fell from 146 s to 9.8 s with pattern-only and from 195 s to 12.1 s with derived-extended-bound, and the
  total time of each arm halved. In this experiment's runs of 2026-11-30 and 2026-12-01 the main container logged
  such warnings at every pod size, 14 to 20 per arm at x1 and 98 to 146 at x4, and used 144 to 463 CPU seconds per
  query at x0.5, x2 and x4 against 27 to 32 at x1.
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

**2026-12-01: FedX baselines.**
* Two combinations, `fedx` and `fedx-no-bind` (5 and 6), in the query form `federation`; the combinations are now listed
  (`FractionalCombinationProvider`, factors `alg` and `form`), the existing ones unchanged in order and number.
  *Why:* an established federation engine as the baseline, on the same engine (Comunica's own FedX-style
  federation) so that only the algorithm differs; without bound joins as well, in case they are too heavy. Needs
  package 0.5.0 and an engine image with the FedX configs.
* The FedX arms run at every point (`combinations` in the vary config, now objects of factor values). In the
  health check their incomplete answers are reported (`incompleteExpected`) but are no failure, so they do not
  hold a gate. *Why:* FedX is incomplete by construction where data has no endpoint.

**2026-12-01: the arms differ in their engine config only.**
* One Dockerfile, `input/dockerfiles/Dockerfile-client`, for every combination. `derived-extended-bound` imports the
  engine config `config-fedshop-discovery-adaptive-derived-resources-hybrid-federation-extended-bound.json`
  instead of setting `DERIVED_EXTEND_BLOCKS=1` and `DERIVED_BOUND_COMPOSITES=1` in a Dockerfile of its own. *Why:*
  the engine reads extended blocks and bound composites as config options now, and refuses the variables (an old
  Dockerfile then fails at the start rather than running without them), so a configuration is one config file.
  This needs an engine image built after that change: with an older `:dev` the new engine config does not exist
  and the engine does not start.

**2026-12-01: `scripts/vary-scale.js` measures large federations.**
* The file walk collects every file into one array, and the storages are counted from the documents per storage.
  *Why:* x4 stopped after its generation with `Maximum call stack size exceeded`: the walk spread each subtree's
  files into `push()`, which overflows the stack for a few hundred thousand files, and the storage count compared
  every file with every other. A tree of 300,000 documents now takes 1.9 s.

**2026-12-01: x4 generated with a larger Node heap for the generator.** The first x4 attempt failed in data
generation: rdf-dataset-fragmenter, which the generator runs to lay out the containers (`place_in_containers` in
fedshop-discovery's `layout.py`), ran out of Node's default heap of 4 GB (`JavaScript heap out of memory`); x0.5, x1
and x2 had fitted in it. The jbr experiment package (0.3.0) starts the generator container without environment
variables, so on the VM its installed copy (`node_modules/.../lib/ExperimentFedShopDiscovery.js`, `runGenerator`)
was patched to pass `NODE_OPTIONS=--max-old-space-size=16384` to that container, and x4 was run on its own
(`./run-vary.sh --include 4 --ignore-gate`, keeping the images of the complete points). The heap limit does not
change what is generated: same generator image, same data. The logs up to x2 are kept as
`output/vary-to-x2.log` and `output/run-vary-to-x2.log`. Package 0.5.1 sets this heap limit itself.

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

**2026-11-29: all query instances.**
* `queryInstances` `[]`: all 10 instances of the 16 templates (was `[0]`). *Why:* one instance per template makes
  a template's result depend on that instance's constants; all instances average that out, as in the full experiment.

**2026-11-28: created, from the federation-size axis (`experiment/vary-n-pods`), for axis A3 of the evaluation plan.**
* `vary-pod-size.json` scales `members.offers`, `members.reviews`, `members.reviews_per_reviewer`, `brands.products`
  and `brands.min_products` by 0.5, 1, 2 and (optional, gated on x2) 4; the pods, `members.pool` and the known
  members stay. *Why:* the plan's A3, the number of pods fixed.
* `scripts/vary-scale.js` gained `perPod` (`scaled` checks that the pods stay and grow with the scale, instead of
  warning that they changed size), documents per pod per kind in `point.json` and `status`, and takes the one
  `vary-*.json` of the directory as its default config. With `perPod` `same` (the default) it behaves as before, so
  A2 is unchanged.
* `virtuosoBuffersKnown` grows with the scale from x2, with `virtuosoBuffersMain`. *Why:* here the known members'
  data grows too.

**2026-11-26: created, from the full experiment of 2026-11-25 (`master`), for axis A2 of the evaluation plan.**
* The known federation is fixed (10 shops, 10 review sites); only the discoverable part scales. *Why:* the axis asks
  how delegation behaves as the part the engine must discover grows; the federation the query starts from stays.
* Combinations: pattern-only and the final configuration at every point. *Why:* the plan budgets two configurations
  per dataset; traversal only runs at the default point and at coverage 0 only.
* 3 measured replications + 1 warm-up (was 6 + 1), `queryInstances` `[0]` (was all), as in the coverage axis.
* x4 is optional and gated on x2. *Why:* the plan runs x4 only if x2 stays within the timeouts and memory.
* The query timeout and the main Virtuoso's buffers grow with the scale from x2. *Why:* the plan raises the timeout
  at x2 and x4; the buffers keep up with the discoverable data, so the endpoints do not slow down from paging.
* Dropped `run-full.sh` (replaced by `run-vary.sh`) and the unused `input/config-client.json`.
