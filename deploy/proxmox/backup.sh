#!/usr/bin/env bash
# Back-up van de database in deze container. Bewaart de laatste 14.
# Terugzetten: systemctl stop cp-ops; zcat BESTAND | mariadb cp_ops; systemctl start cp-ops
set -euo pipefail
umask 077
dir=/var/backups/cp-ops
file=$dir/cp-ops-$(date +%Y%m%d-%H%M%S).sql.gz
trap 'rm -f "$file.deel"' EXIT
mariadb-dump --single-transaction --skip-lock-tables --add-drop-table cp_ops | gzip > "$file.deel"
gzip -t "$file.deel"
mv "$file.deel" "$file"
find "$dir" -name 'cp-ops-*.sql.gz' | sort -r | tail -n +15 | xargs -r rm -f
echo "Back-up: $file"
