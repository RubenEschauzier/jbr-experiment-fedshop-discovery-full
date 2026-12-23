#!/usr/bin/env bash
# Runs every rate of vary-conflicts.json (scripts/vary-conflicts.js) and analyses the results. Pulls the newest :dev engine
# image first and blocks the live web for the containers (block-web.sh).
# The clean benchmark (`clean` in vary-conflicts.json, or CONFLICT_CLEAN) must be generated already.
# Start detached: setsid nohup ./run-vary.sh > output/run-vary.log 2>&1 < /dev/null &
# Progress: output/STATUS. Logs: output/generate-combinations.log, output/vary.log, output/analysis.txt.
# Extra arguments go to the script, e.g. ./run-vary.sh --force.
set -uo pipefail
cd "$(dirname "$0")"
source ~/.nvm/nvm.sh >/dev/null
mkdir -p output
status() { echo "$(date '+%F %T') $*" | tee -a output/STATUS; }
die() { status "FAILED: $*"; exit 1; }
ENGINE=rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev

[ -z "$(docker ps -q)" ] || die "containers are running on this machine"
npm run vary -- plan || die "plan"
docker pull -q "$ENGINE" > /dev/null || die "pull $ENGINE"
docker run --rm --entrypoint ls "$ENGINE" node_modules/@comunica/actor-query-operation-retract-claimed > /dev/null \
  || die "$ENGINE lacks the actor retract-claimed"
./block-web.sh | grep -q REJECT || die "the live web is not blocked"
status "start (vary conflicts) on engine $(docker image inspect "$ENGINE" --format '{{.Id}}' | cut -c8-19), $(sed -n 's/.*"virtuosoImage": "[^"]*@sha256:\(.\{12\}\).*/Virtuoso \1/p' jbr-experiment.json.template), live web blocked"

npx jbr generate-combinations > output/generate-combinations.log 2>&1 || die "generate-combinations"
npm run vary -- run "$@" > output/vary.log 2>&1 || die "vary (see the end of output/vary.log)"
npm run analyse > output/analysis.txt 2>&1 || die "analyse (see output/analysis.txt)"
status "DONE: results in output-<rate>/, table in output/analysis.txt"
