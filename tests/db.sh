#!/usr/bin/env bash
# Startet eine Wegwerf-Datenbank und prüft Schema, Rechte und Buchungslogik.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
T=$(mktemp -d); RUN=(); if [ "$(id -u)" = 0 ]; then chown postgres "$T"; RUN=(su postgres -s /bin/bash -c); else RUN=(bash -c); fi
"${RUN[@]}" "$BIN/initdb -D $T/d -E UTF8 --locale=C.UTF-8 >/dev/null && $BIN/pg_ctl -D $T/d -o '-k $T -p 5499 -c listen_addresses=' -w start >/dev/null"
trap '"${RUN[@]}" "$BIN/pg_ctl -D $T/d -m immediate stop >/dev/null"; rm -rf "$T"' EXIT
P=(psql -h "$T" -p 5499 -U postgres -d postgres)
"${P[@]}" -q -f tests/db.sql
"${P[@]}" -q -v ON_ERROR_STOP=1 -f supabase/migrations/001_lagerpilot.sql 2>&1 | grep -v NOTICE || true
"${P[@]}" -q -v ON_ERROR_STOP=1 -f supabase/migrations/001_lagerpilot.sql 2>&1 | grep -iE "error" && exit 1 || true
"${P[@]}" -q -v ON_ERROR_STOP=1 -f supabase/migrations/002_artikel_loeschen.sql
python3 tests/db.test.py "${P[@]}"
