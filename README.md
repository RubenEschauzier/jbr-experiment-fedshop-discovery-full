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

## Configurations

The combinations, in order (factors `alg` and `form`):

| combination | `alg` | configuration |
|---|---|---|
| 0 | `derived` | derived full: traversal + composite sources (stars and chains of 2, star-first), whole composites |
| 1 | `derived-pattern-only` | pattern-only: traversal + every triple pattern delegated to the pod's endpoint (the baseline) |
| 2 | `derived-extended-bound` | derived full + extended blocks + bound composites: the final configuration |
| 3 | `adaptive-only` | traversal only: the same SteMs join and known federation members, no delegation (the floor) |
| 4 | `default` | traversal only with Comunica's default join, and known federation members: the reference for the SteMs join |
| 5 | `fedx` | FedX in Comunica: Comunica's own federation over every endpoint, no traversal: ASK source selection, exclusive groups, bound joins (blocks of 16) |
| 6 | `fedx-no-bind` | as `fedx`, without the joins that send bindings to a source: every operation fetched whole and joined locally |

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

`run-full.sh` removes every image the experiment uses (so that prepare pulls the template's generator image and the
newest `:dev` engine image and rebuilds the client images on them), generates the combinations, prepares once with
`-f` (the data is regenerated once; the combinations share it) and runs all combinations.

## Changes

**2026-12-02: the query services on one port, and a fixed server budget.**
* Generator image `rubeneschauzier/fedshop-discovery-generator:0.4.0` (was `:dev` of 2026-11-30): every query service
  of a Virtuoso container listens on one port, under its own host name, instead of on a port of its own; the engines
  see the same URLs. *Why:* with a port per service the main Virtuoso container was overloaded under load: its log
  reported `No Web Server threads available` and `System is under high load`, and it spent far more CPU per request.
  In the n-pods axis at x0.5 (`experiment/vary-n-pods`), with the same data and requests, the main container's CPU
  per query fell from 146 s to 9.8 s with pattern-only and from 195 s to 12.1 s with derived-extended-bound, and the
  total time of each arm halved. In this experiment's run of 2026-11-30 the main container logged 33 such warnings
  with derived full and with the final configuration and 18 with pattern-only, none with the traversal-only arms.
  `run-full.sh` now removes the template's generator image, not `:dev`.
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

**2026-12-01: the arms differ in their engine config only.**
* One Dockerfile, `input/dockerfiles/Dockerfile-client`, for every combination. `derived-extended-bound` imports the
  engine config `config-fedshop-discovery-adaptive-derived-resources-hybrid-federation-extended-bound.json`
  instead of setting `DERIVED_EXTEND_BLOCKS=1` and `DERIVED_BOUND_COMPOSITES=1` in a Dockerfile of its own. *Why:*
  the engine reads extended blocks and bound composites as config options now, and refuses the variables (an old
  Dockerfile then fails at the start rather than running without them), so a configuration is one config file.
  This needs an engine image built after that change: with an older `:dev` the new engine config does not exist
  and the engine does not start.

**2026-11-30: for the runs after the full run of 2026-11-25.**
* `clientLogLevel`: `warn` (was `error`). *Why:* the engine runs with `--lenient`, which turns a failing source into a
  warning and goes on without its answer. At `error` these warnings were not kept, so a lost answer left no trace
  (q15 instance 0 lost half its rows in 1 of 6 runs of derived full, with no request error).
* The generator image of 2026-11-30 (its proxy):
  * listens on the container's own addresses for the query services instead of on all addresses. *Why:* the
    service ports lie in Linux's ephemeral range, where Docker's DNS server (127.0.0.11) listens on a random port
    in every container on the network; about once in 60 starts the proxy failed on it with `EADDRINUSE`, which
    stopped the full run of 2026-11-25 at combination 1 (resumed with `resume-full.sh`);
  * counts requests the engine closed before their answer ended (status 499), reported as `requestsAborted` by the
    jbr experiment package (from 0.3.0). *Why:* such an answer is lost to the engine but was counted as neither an
    error nor a failure.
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

**2026-11-25: aligned with the design of the instance-0 experiment of 2026-11-24/25.**
* `alg` is now `derived`, `derived-pattern-only`, `derived-extended-bound`, `adaptive-only` and `default`. Added
  `derived-extended-bound` (the final configuration). Dropped `derived-no-prio`, with its config. *Why:* the
  evaluation compares the final configuration with pattern-only, derived full is its ablation, and traversal only is
  the floor. `default` stays as the reference for the SteMs join that `adaptive-only` and the derived configurations
  use, which is new and not yet shown to perform as well as the default join.
* `services`: every discoverable publisher runs a query service (`brands`, `shops`, `review_sites` all 1.0) with
  `select: data`. It was `select: largest` with `brands: 0.25`. *Why:* this is the default point of the evaluation;
  the coverage axis lowers all three shares together from here, and `data` keeps every service of a smaller share.
* `generatorImage` is `rubeneschauzier/fedshop-discovery-generator:dev` instead of a digest. *Why:* the experiment
  follows the newest generator until the evaluation is done, and is pinned again afterwards. It only pulls an image
  that is not present, so remove the old `:dev` image before preparing (`run-full.sh` does); the image ID used is recorded in
  `generated/fedshop-discovery.json` (`generatorImageId`). The generator of 2026-11-25 puts documents in containers
  below the storage roots (at most 1,000 entries each; the taxonomy root had 18,008, 16.6 MB) and opens a fresh
  connection to the Solid server for every proxied request. Both stopped requests failing with 502 in bursts, which
  lost rows in some runs.
* `dockerfileClient` is `input/dockerfiles/Dockerfile-client-%FACTOR-alg%`, so a configuration can set engine
  switches.
