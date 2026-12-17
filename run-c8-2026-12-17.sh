#!/usr/bin/env bash
# fedshop-full, 2026-12-17: combination 8 = pattern-only with the proxy's request log on (proxy-requests.jsonl), one
# warm-up round and one measured repetition, on the generation of 2026-12-04 (prepare without -f reuses generated/)
# and the engine :dev already on the VM (249bde5c3bc1). Gives the documents traversal fetched per instance, for the
# FedX form with documents (see README, 2026-12-17).
set -uo pipefail
cd ~/jbr-experiment-fedshop-discovery-full
source ~/.nvm/nvm.sh >/dev/null
T=2026-12-17
c=8
status() { echo "$(date '+%F %T') $*" | tee -a output/STATUS; }
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
failed() { [ "$1" -ne 0 ] || clean "$2" | grep -q "Errored"; }
ENGINE=rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev
WANT=sha256:249bde5c3bc185423646e4b27ccad2d928248a495f185de621c93ef182d0a533
for name in fedshop-virtuoso fedshop-virtuoso-known fedshop-css fedshop-proxy fedshop-engine; do
  docker container inspect $name >/dev/null 2>&1 && { echo "container $name still exists: remove it first"; exit 1; }
done
[ "$(docker image inspect $ENGINE --format '{{.Id}}')" = "$WANT" ] || { echo "local $ENGINE is not $WANT"; exit 1; }
grep -q '"proxyRequestLog": true' combinations/combination_$c/jbr-experiment.json \
  || { echo "combination $c has no request log: run jbr generate-combinations first"; exit 1; }
IMG=jbr-experiment-fedshop-discovery-full-experiment-combination_$c-sparql-endpoint-comunica
out=combinations/combination_$c/output
status "start: combination $c (pattern-only, request log, 1 repetition) on engine ${WANT:7:12}"
docker image inspect $IMG >/dev/null 2>&1 && docker rmi -f $IMG >/dev/null
net=jbr-experiment-fedshop-discovery-full-experiment-combination_$c-fedshop-network
docker network inspect $net > /dev/null 2>&1 && docker network rm $net > /dev/null && status "removed a leftover network $net"
status "preparing combination $c (log: output/prepare-c$c-$T.log)"
npm run jbr -- prepare -c $c > output/prepare-c$c-$T.log 2>&1
failed $? output/prepare-c$c-$T.log && { status "FAILED: prepare combination $c"; exit 1; }
base=$(docker image inspect $ENGINE --format '{{json .RootFS.Layers}}' | tr -d ']')
docker image inspect $IMG --format '{{json .RootFS.Layers}}' | grep -qF "$base" \
  || { status "FAILED: $IMG is not built on ${WANT:7:12}"; exit 1; }
status "client image $(docker image inspect $IMG --format '{{.Id}}' | cut -c8-19) is built on engine ${WANT:7:12}"
status "running combination $c (log: output/run-c$c-$T.log)"
npm run jbr -- run -c $c > output/run-c$c-$T.log 2>&1
failed $? output/run-c$c-$T.log && { status "FAILED: run combination $c"; exit 1; }
status "DONE: combination $c in $out ($(wc -l < $out/proxy-requests.jsonl) requests logged, engine ${WANT:7:12})"
