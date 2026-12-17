#!/usr/bin/env bash
# Werkt CP-OPS bij naar de laatste versie: back-up, bouwen, omschakelen en nakijken.
# Start de nieuwe versie niet goed, dan komt de vorige vanzelf terug. Een bepaalde versie: cp-ops-update v0.6.0
set -euo pipefail
umask 022

BASE=/opt/cp-ops
KEEP=3
die() { echo "FOUT: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "voer dit uit als root"
exec 9> /run/lock/cp-ops-update.lock
flock -n 9 || die "er loopt al een update"
# shellcheck source=/dev/null
[ ! -f /etc/cp-ops/install.conf ] || . /etc/cp-ops/install.conf

healthy() {
  for _ in $(seq "${HEALTH_TRIES:-30}"); do
    if curl -fsS -o /dev/null --max-time 3 http://127.0.0.1:31987/api/settings 2>/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

git -C "$BASE/repo" fetch -q --tags --prune origin
wanted=${1:-origin/${BRANCH:-main}}
commit=$(git -C "$BASE/repo" rev-parse --verify -q "$wanted^{commit}") || die "versie $wanted bestaat niet"
release=$BASE/releases/${commit:0:12}
previous=$(readlink "$BASE/current" 2>/dev/null || true)
if [ "$previous" = "$release" ] && HEALTH_TRIES=1 healthy; then
  echo "CP-OPS is al bijgewerkt (${commit:0:7})."
  exit 0
fi

if [ ! -f "$release/.klaar" ]; then
  echo "Versie ${commit:0:7} bouwen..."
  rm -rf "$release"
  install -d -o cpops -g cpops "$release"
  git -C "$BASE/repo" archive "$commit" | tar -x -C "$release" --no-same-owner
  chown -R cpops:cpops "$release"
  # Bouwen zonder rootrechten en zonder installatiescripts van pakketten.
  runuser -u cpops -- env -i PATH=/usr/bin:/bin HOME=/var/lib/cp-ops bash -c \
    'cd "$1" && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error && npm run --silent build' _ "$release" \
    || { rm -rf "$release"; die "bouwen mislukt, de huidige versie blijft draaien"; }
  # De app mag haar eigen code niet kunnen wijzigen.
  chown -R root:root "$release"
  # Vanaf Windows gaat dit recht verloren bij een commit.
  chmod 755 "$release"/deploy/proxmox/*.sh
  touch "$release/.klaar"
fi

[ -z "$previous" ] || bash "$release/deploy/proxmox/backup.sh"
switch() { ln -sfn "$1" "$BASE/current.nieuw" && mv -T "$BASE/current.nieuw" "$BASE/current" && systemctl restart cp-ops.service; }
switch "$release" || true
if ! healthy; then
  journalctl -u cp-ops.service -n 30 --no-pager >&2 || true
  [ -n "$previous" ] || die "CP-OPS start niet"
  switch "$previous"
  healthy || die "de nieuwe versie start niet en de vorige ook niet. Back-ups staan in /var/backups/cp-ops"
  die "de nieuwe versie start niet. De vorige draait weer."
fi

# shellcheck disable=SC2012
ls -1dt "$BASE"/releases/* | tail -n +$((KEEP + 1)) | while read -r old; do
  case $old in "$release" | "$previous") ;; *) rm -rf "$old" ;; esac
done
echo "CP-OPS draait op versie ${commit:0:7}."
