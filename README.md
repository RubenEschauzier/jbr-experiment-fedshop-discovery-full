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
| 5 | `fedx-baseline` (form `federation-reached`) | Comunica's own federation as released next (`next/minor`, default config), given only the endpoints traversal reached for the query: FedX's best case |
| 6 | `derived-extended-bound-claim-filter` | composite sources with the claim filter and known-endpoint delegation (2026-12-12) |
| 7 | `derived-extended-bound-known-delegation` | composite sources with known-endpoint delegation, no claim filter (2026-12-12) |
| 8 | `derived-pattern-only` (`log` true, `replication` 1) | pattern-only with the proxy's request log on, one repetition: records which documents traversal fetched (2026-12-17) |
| 9 | `fedx-baseline` (form `federation-reached-documents`) | as 5, plus the documents of publishers without an endpoint that pattern-only fetched for the query (2026-12-17) |

The `dockerfile` factor is the client Dockerfile in `input/dockerfiles/`: `Dockerfile-client` (engine image `:dev`)
for every combination but 5 and 9, `Dockerfile-client-fedx-baseline` (engine image
`rubeneschauzier/comunica-query-sparql-fedx-baseline:next-minor-be81488b86`) for combinations 5 and 9.

The `log` factor is the package's `proxyRequestLog` (every request to `output/proxy-requests.jsonl`), the
`replication` factor its `queryRunnerReplication` (measured repetitions, after one warm-up round): `false` and 6 for
every combination but 8.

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

**2026-12-17: FedX given the documents traversal fetched as well (combination 9).**
* Combination 9: `fedx-baseline` (same image and config as combination 5) in the query form
  `federation-reached-documents` (package `^0.8.0`): the endpoints of combination 5, plus the documents of publishers
  without an endpoint that pattern-only fetched for the instance, as plain document sources.
* `input/reached-publishers.json` now has `documents` per instance, made from combination 8 (2026-12-17) with
  `fedshop-discovery-reached-publishers ... --requests combinations/combination_8/output/proxy-requests.jsonl
  --with-warmup` (GET, status 2xx, from publishers without an endpoint; the same in the warm-up and the measured
  execution of every instance). Its `publishers` and query hashes are identical to the list of 2026-12-07 for all 78
  instances, and `federation-reached` ignores `documents`, so combination 5's sources are unchanged.
  Documents per instance: q07 1,242, q08 1,206–1,312, q15 1,314 (reviewers: storage root and profile each, and a few
  taxonomy documents), q09 4, q02 10, 2–3 taxonomy documents in q01, q03, q04, q05, q10, q14 and q16, none in q06,
  q11, q12 and q13.
  *Why:* without the documents, FedX cannot reach the reviewers' and the taxonomy's data, so its answers to q02, q07,
  q08, q09 and q15 were incomplete (q02, q08, q09 and q15 returned no rows in combination 5). With them, FedX gets
  all the data pattern-only used, and its answers can be compared with complete ones.
* Run with `run-c9-2026-12-17.sh`, after `run-c9-2026-12-17.sh smoke` (instance 0 of every template, no warm-up, one
  repetition; output in `combinations/combination_9/output-smoke-2026-12-17`, not a result). The script stops unless
  `prepare` leaves the existing query forms in `generated/queries` byte for byte the same.

**2026-12-17: pattern-only with the request log (combination 8), and the factors `log` and `replication`.**
* Two factors: `log` sets `proxyRequestLog`, `replication` sets `queryRunnerReplication`. Combinations 0–7 get
  `false` and 6, as before: their generated experiments are byte for byte the same. Combination 8 is pattern-only
  (`derived-pattern-only`, form `plain`) with `log` true and `replication` 1 (one warm-up round and one measured
  repetition, so two executions per instance, about 1 h). It runs on the generation of 2026-12-04 that the other
  combinations ran on (`run-c8-2026-12-17.sh`: `prepare -c 8` without `-f`, then `run -c 8`), on the engine `:dev`
  already on the VM (sha256:249bde5c3bc1, as combinations 0, 6 and 7); pattern-only uses none of the engine's
  changes since 2026-12-04.
  *Why:* FedX (combination 5) gets only endpoints, so it can't reach the data of the publishers without one: the
  reviewers (in q07, q08, q09 and q15) and the taxonomy (1–9 documents in 12 of the 16 templates). Answers that need it
  are incomplete. To give FedX those documents as well, which documents traversal fetched for each instance has to be
  known, and the run of 2026-12-04 kept no request log. The reviewers alone would be easy (one document per pod), but
  the taxonomy holds 18,008 documents, of which traversal fetches only a few per instance.
* The 2026-12-07 entry below calls the FedX combination "combination 7": it is combination 5 in
  `jbr-combinations.json` (the table above is corrected).

**2026-12-14: combinations 6, 0 and 7 rerun on the fixed engine.**
* Combinations 6 (claim filter), 0 (derived full) and 7 (known-endpoint delegation), in that order, run again on the engine `rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev` pushed 2026-12-14 (sha256:249bde5c3bc1, comunica-adaptive commit 4f18fc9247): `run-fix-2026-12-14.sh` on the VM (`prepare -c N`, then `run -c N`; each old output kept as `combinations/combination_N/output-before-fix-2026-12-14`; stops unless the client image is built on that engine image). Combinations 1–5 ran on the engine of 2026-12-04 and are not rerun: 1, 3, 4 and 5 have no composite sources; combination 2 (composite sources without the claim filter) has them, but the claim filter is part of the system, so combination 6 is the configuration that counts. No q02 row was lost on the 4 Dec engine (0 of 210 executions).
  *Why:* the engine of 2026-12-11 (sha256:1af4a20b0cbe) loses rows. The SteMs join created a composite source's operator without a cartesian list (`StemsAdaptiveJoinComponent#addCompositeSource`, `canBeCartesian = false`), so in a star joined only through a constant (FedShop q02's `<Product>`, q12's `<Offer>`) a tuple that arrives after a composite's tuple and shares no variable with it never joins it. On fedshop-full this lost q02 rows in combinations 0, 6 and 7 and q12's row in 18 of 30 executions of the claim filter. Also fixed: the join flagged a cartesian product only if a single pattern shared no variable with any other; two chains linked only by a constant were missed. Checked on fedshop-full before the restart (`~/missing-rows-2026-12-13/batch10.sh`).

**2026-12-12: composite sources with the claim filter (combination 6) and with known-endpoint delegation (combination 7).**
* Two configurations added after `fedx-baseline`, each composite sources (`derived-extended-bound`) with one change, both
  engine configs from the engine `:dev` of 2026-12-11 (sha256:1af4a20b0cbe):
  * `derived-extended-bound-claim-filter` (combination 6):
    `config-fedshop-discovery-adaptive-derived-resources-hybrid-federation-extended-bound-claim-filter.json`. Composite
    blocks are also delegated to the known endpoints, a known source is asked a pattern only once its composites have
    answered, and the pattern requests leave out the data the accepted composites already claim (`claimFilter`,
    `delegateToKnownSources`, `claimKnownSources`).
  * `derived-extended-bound-known-delegation` (combination 7):
    `...-extended-bound-known-delegation.json`. Composite blocks are also delegated to the known endpoints
    (`delegateToKnownSources`), without the claim filter.
  
  Both read the known endpoints' namespaces from `sourceNamespaces`, which the workload already passes with every query.
* On fedshop-full, `jbr generate-combinations` was run on the VM (combinations 0–5 came out unchanged). Then
  `run-c6-2026-12-12.sh` and `run-c7-2026-12-12.sh` (`prepare -c N`, then `run -c N`, one after the other) run on the
  same generation as combinations 0–5. Each script stops unless the client image is built on that engine image.
  *Why:* these are the engine changes of 2026-12-11. The rerun of combination 0 below used the plain `derived` config,
  which has neither change.

**2026-12-11: derived full (combination 0) rerun with a new engine image.**
* On fedshop-full only combination 0 was run again (`run-c0-2026-12-11.sh` on the VM: `prepare -c 0`, then `run -c 0`), on
  the engine `rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev` pushed 2026-12-11
  (sha256:1af4a20b0cbe). The script stops unless the rebuilt client image is built on that engine image. Combinations
  1–5 keep the run of 2026-12-04; the old combination 0 output is in `combinations/combination_0/output-2026-12-04`.
  *Why:* the engine changed (the claim filter and known-endpoint delegation, commit 8509995 of the link-traversal fork).
  Both are opt-in and `derived` turns on neither, so this rerun tests neither change: derived full came out about
  as fast as on 2026-12-04 (geometric mean of the per-template medians 1.02×). The changes are measured by combinations 6
  and 7 (2026-12-12).

**2026-12-07: FedX given the endpoints traversal reached (combination 7).**
* Combination 7: `fedx-baseline` in the query form `federation-reached` (package `^0.7.0`), whose sources are only the
  endpoints of the publishers listed for the instance in `input/reached-publishers.json`: those pattern-only
  (combination 1) sent SPARQL requests to in the fedshop-full run of 2026-12-04, the same in every repetition and in
  combinations 0–2. Made with the package's `fedshop-discovery-reached-publishers`, which refuses a list whose set differs between
  repetitions; the list records each query's SHA-256, and `prepare` refuses it for a benchmark generated differently.
  *Why:* with every endpoint (`federation`, 440 of them) 75–82% of FedX's executions on the scale axes ran out of
  memory or time. Given for free exactly the endpoints it needs, FedX runs in its best case, not as a strawman. 8 of
  16 templates (q01, q03, q04, q06, q12, q13, q14, q16) still get all 440, as traversal reached them all; a failure
  there is a result. Combinations 5 and 6 stay listed but are not run.
* Combination 7 runs Comunica's upcoming release, not the traversal engine: its own Dockerfile,
  `Dockerfile-client-fedx-baseline`, on an image of `@comunica/query-sparql` built from `next/minor` at be81488b86
  (6 Dec 2026, branch `fedx-baseline-delay-cap` of the fork) with the config `config-fedx-baseline.json`: Comunica's
  default config with two changes. (1) The HTTP layer of the other arms: 80 ± 10 ms simulated latency per request
  (`ActorHttpDelay`) and at most 512 open SPARQL requests (`ActorHttpLimitOpenSparql`, copied from ccqslt), instead
  of the adaptive rate limit. (2) `countAvoidDuration` 0: by default an endpoint whose COUNT query failed or timed
  out gets no COUNT queries for an hour, state that `-i` does not clear, so a timeout in one query would change the
  plans of the next ones. Nothing else differs: source selection, joins and bound joins are upstream code.
  *Why:* `next/minor` holds Comunica's federation-performance work as merged (bind-join blocks of 25 distinct values,
  the optional bind-source join, batched ASK queries, among others), so FedX runs on the code that sends bound values
  to endpoints efficiently, while latency and request cap match the other arms. Its command line drops
  `--idp void`, a Solid option the plain engine lacks; the traversal arms use it only to turn Solid login off. The new
  `dockerfile` factor is `Dockerfile-client` for combinations 0–6, so their generated experiments are unchanged.
* `reachedPublishers` is set for every combination, so `input/reached-publishers.json` must exist before `prepare`.
  It depends on the run of 2026-12-04: on the VM, with that run's output and `generated/` in place,

  ```bash
  npx fedshop-discovery-reached-publishers \
    combinations/combination_1/output/proxy-stats.jsonl generated input/reached-publishers.json \
    --from "fedshop-full 2026-12-04, combination 1 (pattern-only)"
  ```

  then `npx jbr prepare` without `-f`, and commit the list: later runs of combination 7 need this same file.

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
