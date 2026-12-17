#!/usr/bin/env bash
# Neemt de gegevens van een bestaande CP-OPS-database over. De oude database wordt enkel gelezen.
set -euo pipefail
umask 077

die() { echo "FOUT: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "voer dit uit als root"

tables=$(mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='cp_ops'")
if [ "$tables" != 0 ] && [ "${1:-}" != --overwrite ]; then
  die "er staan al gegevens in de nieuwe database. Vervangen (met back-up vooraf) kan met: cp-ops-import --overwrite"
fi

read -rp "Server van de oude database: " host
read -rp "Poort [3306]: " port
read -rp "Naam van de database: " name
read -rp "Gebruiker: " user
read -rsp "Wachtwoord (onzichtbaar): " password; echo
[[ $host =~ ^[A-Za-z0-9._-]+$ && ${port:=3306} =~ ^[0-9]+$ && $name =~ ^[A-Za-z0-9_-]+$ ]] || die "ongeldige gegevens"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
escape() { local v=${1//\\/\\\\}; printf '%s' "${v//\"/\\\"}"; }
printf '[client]\nhost="%s"\nport=%s\nuser="%s"\npassword="%s"\n' "$host" "$port" "$(escape "$user")" "$(escape "$password")" > "$work/oud.cnf"

dump() {
  mariadb-dump --defaults-extra-file="$work/oud.cnf" "$@" --single-transaction --skip-lock-tables --no-tablespaces \
    --default-character-set=utf8mb4 "$name" > "$work/oud.sql" 2> "$work/fout.txt"
}
echo "Ophalen via een versleutelde verbinding..."
if ! dump --ssl --ssl-verify-server-cert; then
  sed 's/^/  /' "$work/fout.txt" >&2
  echo "Het certificaat van de server kon niet gecontroleerd worden, of de verbinding mislukte."
  read -rp "Opnieuw proberen, versleuteld maar zonder die controle? [j/N] " answer
  [[ $answer =~ ^[jJyY] ]] || die "niets overgenomen"
  dump --ssl --skip-ssl-verify-server-cert || { sed 's/^/  /' "$work/fout.txt" >&2; die "ophalen mislukt, niets overgenomen"; }
fi
grep -q 'CREATE TABLE `interventions`' "$work/oud.sql" || die "dit lijkt geen CP-OPS-database, niets overgenomen"

if [ "$tables" != 0 ]; then
  /usr/local/sbin/cp-ops-backup
  systemctl stop 'cp-ops@*.service'
fi
# Sorteervolgorde van MySQL 8 die MariaDB niet altijd kent.
sed -i 's/utf8mb4_0900_ai_ci/utf8mb4_unicode_ci/g' "$work/oud.sql"
mariadb -e "DROP DATABASE IF EXISTS cp_ops; CREATE DATABASE cp_ops CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb cp_ops < "$work/oud.sql"
mariadb -e "DROP TABLE IF EXISTS cp_ops.sessions"
if [ "$tables" != 0 ]; then
  while read -r port; do systemctl start "cp-ops@$port.service"; done < /etc/cp-ops/ports
fi
mariadb -N cp_ops -e "SELECT CONCAT('Overgenomen: ', (SELECT COUNT(*) FROM events), ' evenementen, ', (SELECT COUNT(*) FROM interventions), ' interventies, ', (SELECT COUNT(*) FROM users), ' gebruikers')"
