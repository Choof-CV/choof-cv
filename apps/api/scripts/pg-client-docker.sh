#!/bin/sh
# PostgreSQL clients from the pinned development image. Password remains in the child environment.
set -eu
set -- docker.io/library/postgres:18.6-trixie@sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04 "$@"
if [ "${PGSSLMODE:-disable}" = "verify-full" ]; then
  : "${PGSSLROOTCERT:?PGSSLROOTCERT is required for verify-full}"
  [ -f "$PGSSLROOTCERT" ] || { echo "PGSSLROOTCERT is not readable" >&2; exit 1; }
  set -- --mount "type=bind,source=$PGSSLROOTCERT,target=/run/choofcv-ca.crt,readonly" "$@"
  export PGSSLROOTCERT=/run/choofcv-ca.crt
fi
exec docker run --rm -i --network host \
  -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE \
  -e PGSSLMODE -e PGSSLROOTCERT -e PGGSSENCMODE -e PGCONNECT_TIMEOUT -e PGSSLMINPROTOCOLVERSION \
  "$@"
