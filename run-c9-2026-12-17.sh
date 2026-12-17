#!/usr/bin/env bash
# fedshop-full, 2026-12-17: combination 9 = FedX (image of combination 5) in the form federation-reached-documents
# (endpoints plus the documents pattern-only fetched from publishers without an endpoint, see README, 2026-12-17), on
# the generation of 2026-12-04 (prepare without -f reuses generated/, so the query hashes in
# input/reached-publishers.json still match).
#   run-c9-2026-12-17.sh smoke   instance 0 of every template, no warm-up, 1 repetition; output kept in
#                                combinations/combination_9/output-smoke-2026-12-17, jbr-experiment.json restored after
#   run-c9-2026-12-17.sh         the full combination (78 instances, 1 warm-up round, 6 repetitions)
# prepare rewrites every query form in generated/queries: the forms of before are kept in ~/queries-before-c9-$T, and
# the script stops unless all of them come out byte for byte the same (combination 5's sources must not change).
set -uo pipefail
cd ~/jbr-experiment-fedshop-discovery-full
source ~/.nvm/nvm.sh >/dev/null
T=2026-12-17
c=9
mode=${1:-full}
status() { echo "$(date '+%F %T') $*" | tee -a output/STATUS; }
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
failed() { [ "$1" -ne 0 ] || clean "$2" | grep -q "Errored"; }
FEDX=rubeneschauzier/comunica-query-sparql-fedx-baseline:next-minor-be81488b86
WANT=sha256:2084d4394df11f1a93e4e672c6688d16473e3f9ab2d7be37a041b60cb75a9b3f
cfg=combinations/combination_$c/jbr-experiment.json
out=combinations/combination_$c/output
for name in fedshop-virtuoso fedshop-virtuoso-known fedshop-css fedshop-proxy fedshop-engine; do
  docker container inspect $name >/dev/null 2>&1 && { echo "container $name still exists: remove it first"; exit 1; }
done
[ "$(docker image inspect $FEDX --format '{{.Id}}')" = "$WANT" ] || { echo "local $FEDX is not $WANT"; exit 1; }
grep -q '"queryForm": "federation-reached-documents"' $cfg \
  || { echo "combination $c is not the documents form: run jbr generate-combinations first"; exit 1; }
[ -z "$(ls -A $out | grep -v '^\.keep$')" ] || { echo "$out is not empty: move it first"; exit 1; }

IMG=jbr-experiment-fedshop-discovery-full-experiment-combination_$c-sparql-endpoint-comunica
status "start: combination $c ($mode; fedx-baseline, federation-reached-documents) on FedX ${WANT:7:12}"
docker image inspect $IMG >/dev/null 2>&1 && docker rmi -f $IMG >/dev/null
net=jbr-experiment-fedshop-discovery-full-experiment-combination_$c-fedshop-network
docker network inspect $net > /dev/null 2>&1 && docker network rm $net > /dev/null && status "removed a leftover network $net"

before=~/queries-before-c$c-$T
[ -d $before ] || cp -a generated/queries $before
status "preparing combination $c (log: output/prepare-c$c-$mode-$T.log)"
npm run jbr -- prepare -c $c > output/prepare-c$c-$mode-$T.log 2>&1
failed $? output/prepare-c$c-$mode-$T.log && { status "FAILED: prepare combination $c"; exit 1; }
for f in $before/*.json; do
  cmp -s $f generated/queries/$(basename $f) || { status "FAILED: prepare changed generated/queries/$(basename $f)"; exit 1; }
done
[ -s generated/queries/federation-reached-documents.json ] \
  || { status "FAILED: prepare wrote no federation-reached-documents.json"; exit 1; }
status "query forms of before unchanged ($(ls $before | tr '\n' ' '))"
base=$(docker image inspect $FEDX --format '{{json .RootFS.Layers}}' | tr -d ']')
docker image inspect $IMG --format '{{json .RootFS.Layers}}' | grep -qF "$base" \
  || { status "FAILED: $IMG is not built on ${WANT:7:12}"; exit 1; }
status "client image $(docker image inspect $IMG --format '{{.Id}}' | cut -c8-19) is built on FedX ${WANT:7:12}"

if [ "$mode" = smoke ]; then
  cp $cfg $cfg.full
  python3 - $cfg <<'EOF'
import json, sys
p = sys.argv[1]
d = json.load(open(p))
d.update(queryInstances=[0], queryRunnerReplication=1, queryRunnerWarmupRounds=0)
json.dump(d, open(p, 'w'), indent=2)
EOF
fi
status "running combination $c ($mode; log: output/run-c$c-$mode-$T.log)"
npm run jbr -- run -c $c > output/run-c$c-$mode-$T.log 2>&1
rc=$?
if [ "$mode" = smoke ]; then
  mv $cfg.full $cfg
  mv $out combinations/combination_$c/output-smoke-$T && mkdir $out && touch $out/.keep
  out=combinations/combination_$c/output-smoke-$T
fi
failed $rc output/run-c$c-$mode-$T.log && { status "FAILED: run combination $c ($mode)"; exit 1; }
status "DONE: combination $c ($mode) in $out"
