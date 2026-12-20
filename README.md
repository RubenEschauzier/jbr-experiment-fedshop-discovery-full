# SolidBench with SPARQL endpoints

SolidBench's pods and queries, served the way the discovery-based FedShop is served: every pod is a Solid storage
whose documents are on the Community Solid Server and whose data is also behind its own Virtuoso SPARQL endpoint,
named in the storage root (`void:sparqlEndpoint`). Everything runs behind FedShop's counting proxy. It replaces the
SolidBench setup in which CSS answers each pod's derived resources with Comunica over HDT.

This is a branch (`experiment/solidbench-endpoints`) of the FedShop experiment. It uses the same jbr experiment type,
`@rubeneschauzier/jbr-experiment-fedshop-discovery`, with SolidBench in place of FedShop's generator through
`dataGenerationCommand` and `workloadGenerationCommand` (`scripts/solidbench.py`).

## Usage

Needs Node 24, Docker and Python 3, plus a generated SolidBench: the `generated/` directory of the SolidBench
experiment (`experiment-link-traversal-derived-resource`), with `out-fragments/` and `out-queries/`.

```bash
ln -s ../experiment-link-traversal-derived-resource/generated solidbench   # where SolidBench is
npm ci
npm run jbr -- generate-combinations
npm run jbr -- prepare     # converts SolidBench, writes the documents, loads Virtuoso, computes reference answers
npm run jbr -- run         # or: npm run jbr -- run -c <combination>
```

| combination | `alg` | configuration |
|---|---|---|
| 0 | `derived-extended-bound-claim-filter` | derived full |
| 1 | `default` | traversal with Comunica's default join |
| 2 | `adaptive-only` | traversal only (SteMs join, no delegation) |
| 3 | `derived-pattern-only` | pattern-only |
| 4 | `derived-extended-bound-claim-filter-seed-prefetch` | derived full, seed prefetch |
| 5 | `derived-pattern-only-seed-prefetch` | pattern-only, seed prefetch |

Combinations 0–3 are the four configurations of the SolidBench experiment, with the FedShop experiment's engine configs,
in the same order. 4 and 5 add the seed prefetch: at query start the engine fetches the `.meta` of every container
above the seed (as the SolidBench configs do), and takes up the endpoint it names when the seed arrives. Without it the
seed's pod costs a round trip more: the seed, then the storage root it links to (`void:inDataset`), then the endpoint.

The engine is the FedShop runs' `:dev` of 15 December, pinned by digest (`input/dockerfiles/Dockerfile-client`). The
seed prefetch's actor (`actor-derived-resource-discover-seed-descriptions`, engine fork commit 11344e7) and configs
are not in that image: `input/engine-seed-prefetch/` holds them compiled, and `additionalBinds` mounts them into the
engine container, so no new image has to be published. The compiled actor calls the bus's `takeUpDescription`, the
name this image has for `dereferenceDescription`.

## What `scripts/solidbench.py` does

**data**: every pod becomes a publisher with an endpoint (`--endpoints` sets the share of pods that get one, default
all). Its graph is the union of its documents. `www.ldbc.eu` (forums, tags, organisations) and `dbpedia.org`
(places) become two shared publishers without an endpoint, like FedShop's taxonomy. fedshop-discovery's `fragment`
step then writes the documents again. They are SolidBench's documents, except for these changes:

- IRIs lose `pods/` (`http://solidbench-server:3000/<pod>/…`). *Why:* fedshop-discovery and its proxy name a publisher
  after the first path segment.
- Every document links to its storage (`void:inDataset`), and the storage root names its endpoint, as in FedShop
  (`dataset_links`). The engine reads such a root only for its description: it doesn't follow `ldp:contains` from it.
- SolidBench's derived-resource descriptions are left out: the `.meta` and `filters/` files, and the links to them
  (`derived:definedBy`, `powder-s:describedby`). The two shared roots are typed `pim:Storage`.
- Blank nodes become IRIs in their own document (`<…/profile/card#b1_knows…>`). *Why:* blank nodes from an endpoint
  can't be joined across requests, so derived full found none of short-3's rows (`?knows`, 0 of 3 in a test run). This affects the
  friendships, likes, study and work entries, and forum memberships.
- `xsd:dateTime` values ending in `.000Z` lose the milliseconds (580 literals at scale 0.1). *Why:* Virtuoso returns
  them that way, and with this change documents and endpoints give the same terms. Virtuoso keeps the other literals
  as written (checked for every datatype in the data).

**workload**: the 15 templates become `q01`–`q15` (`generated/benchmark/templates.json`): q01–q08 are discover-1–8
and q09–q15 are short-1–7, with SolidBench's 5 instances each. The queries are unchanged apart from their IRIs. The
reference answers come from Virtuoso over the same graphs (short-3 matches SolidBench's exact answers 3/7/2/12/9).
Rows are compared as sets: duplicate rows go unnoticed, and recall means little for the two templates with `LIMIT`
(q08 discover-8, q10 short-2). Most q15 (short-7) instances have no answers, as few messages have a reply. Virtuoso
returns the boolean short-7 binds as 0 or 1, so its reference answers are computed with `"true"`/`"false"` as plain
strings, which the engine's `true`/`false` match.
Tags whose IRI contains `:`, `?` or `/` can't be dereferenced, because SolidBench stores them under another file
name. That costs q03#0 one of its 72 rows in every configuration. The engine starts at the documents of the query's
IRIs, such as the person's profile.

## Differences from the SolidBench experiment

- The server budget is FedShop's: CSS and the Virtuoso container with the endpoints share cores 0-1
  (`cpusDiscovered`), and the engine gets one core within 4-7. In SolidBench, CSS had one core.
- Results include the proxy's request counts and CPU per component, and recall against the reference answers.
- Package 0.8.1 sets Virtuoso's `ThreadsPerQuery` to 1, as the FedShop runs of 18 December did. Until it is on npm,
  `^0.8.0` installs 0.8.0, which keeps Virtuoso's 4.

## Changes

**2026-12-19: created.** *Why:* derived resources gave SolidBench little benefit. Its pods answer them with Comunica
over HDT inside CSS, and FedShop, where composites pay off, has Virtuoso endpoints. This experiment tests whether
the difference comes from the server.
First run: SolidBench VM, 19 Dec, engine `:dev` 23e961 and jbr package 0.8.1 (as the FedShop ThreadsPerQuery-1
reruns). A 4 Dec `:dev` left on the VM lacks the FedShop configs, hence the `docker pull` in Usage.

**2026-12-20: short-7 references fixed.** *Why:* in the first run, derived full returned 2 rows for q15#3 but
scored 0 of 2: the reference had Virtuoso's `0` where the engine answers `false` (rows are not stored to confirm). That run's q15#3 scores are wrong in
every configuration (the VM's `generated/` still has the old reference).

**2026-12-21: seed prefetch (combinations 4, 5), engine pinned.** *Why:* in the first run derived full gained less
over traversal only than with CSS (whole answer 1.17× against 1.45×), and on instances under 5 s it was 1.46× slower
than in the CSS run where traversal only was 1.17× slower: the CSS setup fetched the seed pod's `.meta` at query
start, this one only after reading the seed. The `docker pull` step is gone: the digest pins the engine. The first run
was stopped for a rerun of every combination with the fixed short-7 references.
