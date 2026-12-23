#!/bin/sh
set -eu
# Automatic cleanup only affects this run's disposable, loopback-only container.
password="$(bun -e 'console.log(crypto.randomUUID())')"
db="$(docker run --rm -d --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 \
  -e POSTGRES_DB=openwork_test -e POSTGRES_PASSWORD="$password" postgres:17-alpine)"
trap 'docker stop -t 2 "$db" >/dev/null' EXIT
port="$(docker port "$db" 5432/tcp | cut -d: -f2)"
for attempt in $(seq 30); do
  if docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres -d openwork_test; then
    export TEST_DATABASE_URL="postgresql://postgres:$password@127.0.0.1:$port/openwork_test"
    bun test
    exit 0
  fi
  sleep 1
done
echo "Test PostgreSQL did not become ready" >&2
exit 1
