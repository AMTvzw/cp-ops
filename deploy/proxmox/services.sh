#!/usr/bin/env bash
# Zet de diensten van CP-OPS juist: meerdere exemplaren van de app, met Caddy ervoor als load balancer.
# Start of herstart zelf niets. Wordt opgeroepen door setup.sh en update.sh, en mag altijd opnieuw.
set -euo pipefail
die() { echo "FOUT: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "voer dit uit als root"
CONFIG=/etc/cp-ops
# shellcheck source=/dev/null
. "$CONFIG/install.conf"
INSTANCES=${INSTANCES:-2}
[[ $INSTANCES =~ ^[1-9]$ ]] || die "INSTANCES in $CONFIG/install.conf moet tussen 1 en 9 liggen"

cat > /etc/systemd/system/cp-ops@.service.nieuw <<'UNIT'
[Unit]
Description=CP-OPS (poort %i)
After=network-online.target mariadb.service
Wants=network-online.target
Requires=mariadb.service

[Service]
User=cpops
Group=cpops
WorkingDirectory=/opt/cp-ops/current
EnvironmentFile=/etc/cp-ops/cp-ops.env
ExecStart=/usr/bin/env PORT=%i /usr/bin/node --import tsx server.ts
Restart=always
RestartSec=3
# Eerst afmaken wat loopt (server.ts wacht hoogstens 10 seconden).
TimeoutStopSec=15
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
mv /etc/systemd/system/cp-ops@.service.nieuw /etc/systemd/system/cp-ops@.service

# Een eerdere installatie had één enkel exemplaar.
if [ -f /etc/systemd/system/cp-ops.service ]; then
  systemctl disable -q --now cp-ops.service || true
  rm -f /etc/systemd/system/cp-ops.service
fi
systemctl daemon-reload

ports=()
for ((n = 0; n < INSTANCES; n++)); do ports+=("$((31987 + n))"); done
for unit in $(systemctl list-unit-files --no-legend 'cp-ops@*.service' | awk '{print $1}'); do
  port=${unit#cp-ops@}; port=${port%.service}
  [[ " ${ports[*]} " == *" $port "* ]] || systemctl disable -q --now "$unit" || true
done
for port in "${ports[@]}"; do systemctl enable -q "cp-ops@$port.service"; done
printf '%s\n' "${ports[@]}" > "$CONFIG/ports"
