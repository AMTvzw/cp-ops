#!/usr/bin/env bash
# Maakt op een Proxmox-server een lichte container met CP-OPS. Uitvoeren in de shell van Proxmox:
#
#   IP=10.0.0.50/24 GATEWAY=10.0.0.1 DOMAIN=cpops.example.org bash install.sh
#
# Er staan bewust geen wachtwoorden in dit bestand; die worden in de container aangemaakt of gevraagd.
set -euo pipefail

IP=${IP:-}
DOMAIN=${DOMAIN:-}
GATEWAY=${GATEWAY:-}
DNS=${DNS:-}
CTID=${CTID:-}
STORAGE=${STORAGE:-local-lvm}
TEMPLATE_STORAGE=${TEMPLATE_STORAGE:-local}
BRIDGE=${BRIDGE:-vmbr0}
BRANCH=${BRANCH:-main}
REPO=${REPO:-https://github.com/AMTvzw/cp-ops.git}

die() { echo "FOUT: $*" >&2; exit 1; }
say() { echo; echo "== $*"; }

[ "$(id -u)" = 0 ] || die "voer dit uit als root"
command -v pct >/dev/null || die "dit is geen Proxmox-server (pct ontbreekt)"
[[ $IP =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]] || die "geef IP mee, met netmasker, bv. IP=10.0.0.50/24"
[[ $GATEWAY =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || die "geef GATEWAY mee, bv. GATEWAY=10.0.0.1"
[[ $DOMAIN =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || die "geef DOMAIN mee, bv. DOMAIN=cpops.example.org"

ADDRESS=${IP%/*}
! ping -c1 -W1 "$ADDRESS" >/dev/null 2>&1 || die "$ADDRESS is al in gebruik"
CTID=${CTID:-$(pvesh get /cluster/nextid)}
! pct status "$CTID" >/dev/null 2>&1 || die "container $CTID bestaat al"

say "Debian 13 ophalen"
pveam update >/dev/null || echo "Lijst met sjablonen niet vernieuwd, ik ga verder met de bestaande."
TEMPLATE=$(pveam available --section system | awk '$2 ~ /^debian-13-standard_.*amd64/ {print $2}' | sort -V | tail -1)
[ -n "$TEMPLATE" ] || die "geen sjabloon voor Debian 13 gevonden"
pveam list "$TEMPLATE_STORAGE" | grep -qF "$TEMPLATE" || pveam download "$TEMPLATE_STORAGE" "$TEMPLATE"

say "Container $CTID aanmaken ($ADDRESS)"
options=(
  --hostname cp-ops --unprivileged 1 --features nesting=1
  --cores 2 --memory 2048 --swap 512 --rootfs "$STORAGE:12"
  --net0 "name=eth0,bridge=$BRIDGE,ip=$IP,gw=$GATEWAY,type=veth"
  --onboot 1 --startup order=6 --timezone host
  --description "CP-OPS, commandopost-app. Beheer: pct enter $CTID"
)
[ -z "$DNS" ] || options+=(--nameserver "$DNS")
pct create "$CTID" "$TEMPLATE_STORAGE:vztmpl/$TEMPLATE" "${options[@]}"
pct start "$CTID"

inside() { pct exec "$CTID" -- env LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive "$@"; }
for _ in $(seq 30); do inside getent hosts github.com >/dev/null 2>&1 && break; sleep 2; done
inside getent hosts github.com >/dev/null || die "container $CTID heeft geen internet. Kijk IP, GATEWAY en DNS na. Opnieuw beginnen: pct stop $CTID; pct destroy $CTID"

say "Code ophalen"
inside apt-get update -qq
inside apt-get install -y -qq git ca-certificates >/dev/null
inside git clone -q --branch "$BRANCH" "$REPO" /opt/cp-ops/repo

inside env DOMAIN="$DOMAIN" ADDRESS="$ADDRESS" BRANCH="$BRANCH" bash /opt/cp-ops/repo/deploy/proxmox/setup.sh \
  || die "de inrichting is niet afgewerkt. Opnieuw proberen: pct exec $CTID -- env DOMAIN=$DOMAIN ADDRESS=$ADDRESS BRANCH=$BRANCH bash /opt/cp-ops/repo/deploy/proxmox/setup.sh"

say "Klaar"
echo "Beheer:       pct enter $CTID"
echo "Bijwerken:    pct exec $CTID -- cp-ops-update"
echo "Certificaat:  pct exec $CTID -- cp-ops-cert"
