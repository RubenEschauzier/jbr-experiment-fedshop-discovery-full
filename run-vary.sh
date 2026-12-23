#!/usr/bin/env bash
# Runs every rate of vary-conflicts.json (scripts/vary-conflicts.js) and analyses the results. Removes the engine image and
# this experiment's client images first, so that the newest :dev engine image is pulled and the client images are built on it.
# The clean benchmark (`clean` in vary-conflicts.json) must be generated already.
# Start detached: setsid nohup ./run-vary.sh > output/run-vary.log 2>&1 < /dev/null &
# Progress: output/STATUS. Logs: output/generate-combinations.log, output/vary.log, output/analysis.txt.
# Extra arguments go to the script, e.g. ./run-vary.sh --force.
set -uo pipefail
cd "$(dirname "$0")"
source ~/.nvm/nvm.sh >/dev/null
mkdir -p output
status() { echo "$(date '+%F %T') $*" | tee -a output/STATUS; }

npm run vary -- plan || { status "FAILED: plan"; exit 1; }
status "start (vary conflicts)"
images=(
  rubeneschauzier/comunica-query-sparql-link-traversal-solid-derived-resources:dev
  $(docker images --format '{{.Repository}}:{{.Tag}}' | grep '^jbr-experiment-fedshop-discovery-full-vary-conflicts-combination_')
)
for image in "${images[@]}"; do
  docker image inspect "$image" > /dev/null 2>&1 && docker rmi -f "$image" >> output/STATUS 2>&1
done
status "removed images: ${images[*]}"

npx jbr generate-combinations > output/generate-combinations.log 2>&1 || { status "FAILED: generate-combinations"; exit 1; }
npm run vary -- run "$@" > output/vary.log 2>&1 || { status "FAILED: vary (see the end of output/vary.log)"; exit 1; }
npm run analyse > output/analysis.txt 2>&1 || { status "FAILED: analyse (see output/analysis.txt)"; exit 1; }
status "DONE: results in output-<rate>/, table in output/analysis.txt"
