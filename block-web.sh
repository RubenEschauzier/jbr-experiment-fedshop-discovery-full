#!/usr/bin/env bash
# Benchmark containers must not reach the live web (q11 follows vocabulary links to real sites, which can hang for minutes).
# Refuses new TCP connections from docker bridge networks to anything outside them. Gone after a reboot. Undo: $0 off
R=(-i br+ ! -o br+ -p tcp --syn -j REJECT --reject-with tcp-reset)
if [ "${1:-on}" = off ]; then sudo -n iptables -D DOCKER-USER "${R[@]}"; else sudo -n iptables -C DOCKER-USER "${R[@]}" 2>/dev/null || sudo -n iptables -I DOCKER-USER "${R[@]}"; fi
sudo -n iptables -S DOCKER-USER
