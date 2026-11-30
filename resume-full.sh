#!/usr/bin/env bash
# Resume the full run of 2026-11-25 after combination 1 stopped (2026-11-26 03:46): its proxy could not listen on one
# of its service ports, which Docker's embedded DNS server (127.0.0.11, a random ephemeral port per container) held.
# Runs combinations 1-4 (combination 0 is done), and retries a combination up to 3 times when the proxy failed that way.
set -uo pipefail
cd "$(dirname "$0")"
source ~/.nvm/nvm.sh >/dev/null
status() { echo "$(date '+%F %T') $*" | tee -a output/STATUS; }
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
failed() { [ "$1" -ne 0 ] || clean "$2" | grep -q "Errored"; }

status "resume: combinations 1-4"
for c in 1 2 3 4; do
  for attempt in 1 2 3; do
    status "running combination $c, attempt $attempt (log: output/run-$c.log)"
    npm run jbr -- run -c $c > output/run-$c.log 2>&1
    if ! failed $? output/run-$c.log; then break; fi
    if grep -q EADDRINUSE combinations/combination_$c/output/logs/proxy.txt 2>/dev/null && [ $attempt -lt 3 ]; then
      status "combination $c: the proxy's port was taken (EADDRINUSE), retrying"
      continue
    fi
    status "FAILED: run $c"; exit 1
  done
done
status "DONE: results in combinations/combination_{0,1,2,3,4}/output (0 = derived full, 1 = pattern-only, 2 = derived full + extended blocks + bound composites, 3 = traversal only, 4 = traversal only with the default join)"
