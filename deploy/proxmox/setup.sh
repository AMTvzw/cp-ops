#!/usr/bin/env bash
# Richt CP-OPS in binnen de container. Wordt gestart door install.sh en mag je opnieuw uitvoeren:
# wat er al staat (wachtwoorden, database) blijft behouden.
set -euo pipefail
umask 022

DOMAIN=${DOMAIN:?DOMAIN ontbreekt}
ADDRESS=${ADDRESS:-}
BRANCH=${BRANCH:-main}
BASE=/opt/cp-ops
CONFIG=/etc/cp-ops
ENV_FILE=$CONFIG/cp-ops.env
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

die() { echo "FOUT: $*" >&2; exit 1; }
say() { echo; echo "== $*"; }
secret() { openssl rand -hex "$1"; }

[ "$(id -u)" = 0 ] || die "voer dit uit als root"

say "Pakketten installeren (duurt enkele minuten)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  nodejs npm mariadb-server mariadb-client caddy lego curl openssl ca-certificates git unattended-upgrades >/dev/null
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
# Beheer loopt via Proxmox; SSH en een mailserver zijn niet nodig.
systemctl disable --now ssh.service ssh.socket postfix.service >/dev/null 2>&1 || true

id cpops >/dev/null 2>&1 || useradd --system --home-dir /var/lib/cp-ops --shell /usr/sbin/nologin cpops
install -d -m 755 "$BASE" "$BASE/releases"
install -d -m 750 -o root -g cpops "$CONFIG"
install -d -m 750 -o cpops -g cpops /var/lib/cp-ops /var/lib/cp-ops/uploads
install -d -m 700 /var/backups/cp-ops

ROOT_PASSWORD=
if [ ! -f "$ENV_FILE" ]; then
  say "Database aanmaken"
  DB_PASS=$(secret 24)
  mariadb <<SQL
CREATE DATABASE IF NOT EXISTS cp_ops CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'cpops'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
ALTER USER 'cpops'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
GRANT ALL PRIVILEGES ON cp_ops.* TO 'cpops'@'127.0.0.1';
SQL

  answer=
  if [ -t 0 ]; then read -rp "Gegevens van een bestaande CP-OPS-database overnemen? [j/N] " answer; fi
  if [[ $answer =~ ^[jJyY] ]]; then bash "$HERE/import.sh"; fi

  # Zijn er al gebruikers overgenomen, dan blijft hun ROOT gelden.
  roots=$(mariadb -N cp_ops -e "SELECT COUNT(*) FROM users WHERE role='ROOT'" 2>/dev/null || echo 0)
  [ "$roots" != 0 ] || ROOT_PASSWORD=$(secret 10)

  temporary=$(mktemp "$CONFIG/.nieuw.XXXXXX")
  cat > "$temporary" <<ENV
NODE_ENV=production
PORT=31987
LISTEN_HOST=127.0.0.1
PUBLIC_ORIGIN=https://$DOMAIN
SESSION_SECRET=$(secret 48)
SESSION_COOKIE_SECURE=true
SESSION_COOKIE_SAMESITE=lax
DB_CLIENT=mysql2
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=cpops
DB_PASSWORD=$DB_PASS
DB_NAME=cp_ops
UPLOAD_STORAGE=db
UPLOAD_DIR=/var/lib/cp-ops/uploads
ENV
  [ -z "$ROOT_PASSWORD" ] || printf 'DEFAULT_ROOT_USERNAME=root\nDEFAULT_ROOT_PASSWORD=%s\n' "$ROOT_PASSWORD" >> "$temporary"
  chown root:cpops "$temporary"
  chmod 640 "$temporary"
  mv "$temporary" "$ENV_FILE"
fi
# Ook na een afgebroken eerste poging moet je dit wachtwoord nog te zien krijgen.
ROOT_PASSWORD=$(sed -n 's/^DEFAULT_ROOT_PASSWORD=//p' "$ENV_FILE")

say "Dienst instellen"
cat > /etc/systemd/system/cp-ops.service <<UNIT
[Unit]
Description=CP-OPS
After=network-online.target mariadb.service
Wants=network-online.target
Requires=mariadb.service

[Service]
User=cpops
Group=cpops
WorkingDirectory=$BASE/current
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node --import tsx server.ts
Restart=always
RestartSec=3
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/cp-ops
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT

timer() { # naam, omschrijving, commando, tijdstip
  printf '[Unit]\nDescription=%s\n\n[Service]\nType=oneshot\nExecStart=%s\n' "$2" "$3" > "/etc/systemd/system/$1.service"
  printf '[Unit]\nDescription=%s\n\n[Timer]\nOnCalendar=%s\nRandomizedDelaySec=600\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' "$2" "$4" > "/etc/systemd/system/$1.timer"
}
timer cp-ops-backup "Back-up van CP-OPS" /usr/local/sbin/cp-ops-backup "*-*-* 02:30:00"
timer cp-ops-cert "Certificaat van CP-OPS vernieuwen" "/usr/local/sbin/cp-ops-cert --renew" "*-*-* 03:40:00"
for name in backup cert import update; do ln -sfn "$BASE/current/deploy/proxmox/$name.sh" "/usr/local/sbin/cp-ops-$name"; done
printf 'DOMAIN=%s\nBRANCH=%s\n' "$DOMAIN" "$BRANCH" > "$CONFIG/install.conf"

systemctl daemon-reload
systemctl enable -q cp-ops.service
bash "$HERE/update.sh"
bash "$HERE/cert.sh" --proxy-only
systemctl enable -q --now cp-ops-backup.timer cp-ops-cert.timer

if [ -t 0 ] && [ ! -f "/etc/caddy/cp-ops/site.crt" ]; then
  read -rp "Nu een geldig certificaat aanvragen via Let's Encrypt en DuckDNS? [j/N] " answer
  if [[ $answer =~ ^[jJyY] ]]; then bash "$HERE/cert.sh" || echo "Certificaat niet gelukt. Later opnieuw: cp-ops-cert"; fi
fi

say "CP-OPS draait op https://$DOMAIN (${ADDRESS:-adres van deze container})"
if [ -n "$ROOT_PASSWORD" ]; then
  echo "Eerste aanmelding: root / $ROOT_PASSWORD"
  echo "Dit wordt maar één keer getoond. Wijzig het meteen in de app."
  # Enkel nodig bij de eerste start; daarna telt het wachtwoord in de app.
  sed -i '/^DEFAULT_ROOT_/d' "$ENV_FILE"
else
  echo "De bestaande gebruikers en wachtwoorden blijven gelden."
fi
