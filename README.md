# FedShop-discovery with conflicting data

This experiment was created with [jbr](https://github.com/rubensworks/jbr.js).

## Requirements

* [Node.js](https://nodejs.org/en/) _(1.12 or higher)_

## Installation

Before this experiment can be used, its dependencies must be downloaded first:

```bash
$ npm install
```

## What this experiment does

A variant of `fedshop-discovery-full-experiment` in which stores state data that they do not own. For a share of the
products that the answers show, one store that lists the product states another label for it than the product's brand,
which claims the product. The engine can produce a row with that label before it discovers the brand's claim. The
experiment measures how many such rows are delivered, and whether they are retracted once the claim is known.

| combination | `alg` | configuration |
|---|---|---|
| 0 | `derived-pattern-only` | pattern-only: the answers without claims |
| 1 | `derived-extended-bound-claim-filter` | composite sources (the final configuration), without retraction |
| 2 | `derived-extended-bound-claim-filter-retract-claimed` | the same, marking delivered rows that break a claim as retracted |

The rates are 0, 0.1 and 0.5 of the eligible products (`vary-conflicts.json`). A larger rate keeps the conflicts of a
smaller one.

## Running it

The data is that of `fedshop-discovery-full-experiment`, which must have been prepared on the same machine with the
same generator image and overrides. Point `clean` in `vary-conflicts.json` (or the variable `CONFLICT_CLEAN`) at its
`generated/`. The engine image must contain the actor `actor-query-operation-retract-claimed`.

```bash
$ npm install
$ npm run vary -- plan      # the conflicts per rate, without running anything
$ npm run vary -- run       # per rate: prepare, run the combinations, keep the output in output-<rate>/
$ npm run analyse           # wrong and retracted rows per rate and configuration
```

`run-vary.sh` does all of this after pulling the newest engine image and blocking the live web for the containers
(`block-web.sh`). To prepare one rate by
hand: `CONFLICT_RATE=0.1 npm run jbr -- prepare -f`.

## How the conflicts are made

`scripts/inject-conflicts.js` runs as the experiment's `dataGenerationCommand` and `workloadGenerationCommand`:

* It copies the clean data and adds `<product> rdfs:label "<label> (outdated)"` to the graph of one store that lists the
  product. Eligible are the products whose label an answer shows, at a store that traversal reaches for that query
  (`input/reached-publishers.json`). The suffix keeps the label matching the word filter of q06.
* The triple goes into the store's graph, for its endpoint, and into `placements.nq`, for its document. The generator
  leaves triples about another publisher's resources out of the documents unless `placements.nq` has them.
* No conflict adds a link, so the reachable data stays the same.
* The queries and reference answers are copied from the clean benchmark. Generated anew, the references would contain
  the conflicting labels.
* `generated/benchmark/conflicts.json` lists every conflict, and per instance how many stale rows it adds.

## Reading the results

A retraction is not part of the SPARQL results, so the precision that jbr reports counts retracted rows as delivered.
`npm run analyse` reads the retractions from the engine's log and prints, over the executions that completed:

* `wrong delivered`: delivered rows that are not in the reference answer;
* `retracted later`: rows that were valid when delivered and are retracted when the query ends;
* `retracted (all)`: also the rows that were already retracted when delivered;
* `median delay (ms)`: from the first arrival of a row to its retraction, for the rows in `retracted later`;
* `precision (kept)` and `recall (kept)`: of the rows that are not retracted;
* `mean time (ms)`: the mean over the instances of their median execution time.

`output-<rate>/conflicts-executions.csv` has the counts per execution.

## Changes

**2026-12-23: conflicting data (branch `experiment/vary-conflicts`, from `master` at a2b05f7).**
* New: `scripts/inject-conflicts.js`, `scripts/vary-conflicts.js`, `scripts/analyse-conflicts.js`, `vary-conflicts.json`,
  `run-vary.sh`, tests (`npm test`) and the engine config `config-client-derived-extended-bound-claim-filter-retract-claimed.json`.
  *Why:* to measure what happens when a claim is discovered late and other sources contradict it.
* `jbr-combinations.json` has only the three configurations above. The factors `form`, `log`, `replication` and
  `dockerfile` are fixed to the values these have in the full experiment (`plain`, false, 6, `Dockerfile-client`).
* `virtuosoImage` is the Ubuntu (glibc) image of Virtuoso 7.2.13 (sha256:c08d54120b80) instead of the Alpine one, and
  `run-vary.sh` stops when the containers can reach the live web. *Why:* the Alpine image's memory allocator slows
  Virtuoso down under load, and q11 waits for real websites. The main comparison was rerun the same way on this date.
* `@rubeneschauzier/jbr-experiment-fedshop-discovery` `^0.8.1`. *Why:* it sets Virtuoso's `ThreadsPerQuery` to 1, as in
  the main comparison.
* Removed the run scripts of the full experiment. Its earlier changes are in the README on `master`.
