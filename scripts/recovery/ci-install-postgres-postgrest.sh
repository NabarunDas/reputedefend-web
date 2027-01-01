#!/usr/bin/env bash
# Install the same PostgreSQL, PostgREST and poppler packages the sequential
# verify job installed. This does not skip a test and does not contact hosted
# databases.
set -euo pipefail

usage() {
  echo "Usage: $0 [--postgres] [--poppler]" >&2
  echo "Specify --postgres and/or --poppler." >&2
  exit 2
}

POSTGRES=0
POPPLER=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --postgres) POSTGRES=1 ;;
    --poppler) POPPLER=1 ;;
    -h|--help) usage ;;
    *)
      echo "ERROR: unknown argument $1" >&2
      usage
      ;;
  esac
  shift
done

if [[ "$POSTGRES" -eq 0 && "$POPPLER" -eq 0 ]]; then
  usage
fi

# The default runner resolver has failed to resolve the Ubuntu archive
# hosts before any test starts. Point the job at public resolvers, then
# install the same packages. This does not skip a test.
sudo systemctl stop systemd-resolved || true
sudo rm -f /etc/resolv.conf
printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' | sudo tee /etc/resolv.conf >/dev/null
getent hosts archive.ubuntu.com security.ubuntu.com azure.archive.ubuntu.com
# ubuntu-latest currently ships a Microsoft packages source for 26.04
# that 403s. This job only installs Ubuntu postgresql and poppler-utils.
sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list /etc/apt/sources.list.d/msprod.list /etc/apt/sources.list.d/microsoft*.list
sudo apt-get update

if [[ "$POSTGRES" -eq 1 ]]; then
  sudo apt-get install -y postgresql poppler-utils python3-yaml
  # PostgreSQL 17 for G-B15 MAINTAIN / inherited-grant regression.
  sudo install -d /usr/share/postgresql-common/pgdg
  curl -fsSL -o /tmp/ACCC4CF8.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
  sudo cp /tmp/ACCC4CF8.asc /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  . /etc/os-release
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list
  sudo apt-get update
  sudo apt-get install -y postgresql-17
  # GitHub release downloads occasionally return transient 5xx/618; retry before failing the job.
  for attempt in 1 2 3 4 5; do
    if curl -fsSL --retry 3 --retry-all-errors --retry-delay 2 \
      -o /tmp/postgrest.tar.xz \
      https://github.com/PostgREST/postgrest/releases/download/v16.5/postgrest-v16.5-linux-static-x86-64.tar.xz; then
      break
    fi
    if [ "$attempt" -eq 5 ]; then
      echo "PostgREST download failed after ${attempt} attempts" >&2
      exit 1
    fi
    sleep $((attempt * 4))
  done
  sudo tar -xJf /tmp/postgrest.tar.xz -C /usr/local/bin
  postgrest --version
  find /usr/lib/postgresql -name initdb
elif [[ "$POPPLER" -eq 1 ]]; then
  sudo apt-get install -y poppler-utils
fi
