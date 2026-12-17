#!/usr/bin/env bash
# Vraagt een geldig certificaat aan bij Let's Encrypt. De server hoeft daarvoor niet bereikbaar te zijn
# vanaf het internet: de controle loopt via DNS (DuckDNS). Vooraf nodig, bij de beheerder van je domein:
#   _acme-challenge.JOUWDOMEIN  CNAME  JOUWNAAM.duckdns.org.
# Zonder certificaat werkt de site ook, maar dan met een waarschuwing in de browser.
set -euo pipefail

CONFIG=/etc/cp-ops
CERTS=/etc/caddy/cp-ops
TOKEN_FILE=$CONFIG/duckdns.env
die() { echo "FOUT: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "voer dit uit als root"
# shellcheck source=/dev/null
. "$CONFIG/install.conf"

proxy() {
  local tls="tls internal"
  [ ! -f "$CERTS/site.crt" ] || tls="tls $CERTS/site.crt $CERTS/site.key"
  local upstreams
  upstreams=$(sed 's/^/127.0.0.1:/' "$CONFIG/ports" 2>/dev/null | tr '\n' ' ')
  cat > /etc/caddy/Caddyfile.nieuw <<CADDY
{
	admin off
	skip_install_trust
}

$DOMAIN {
	$tls
	encode gzip

	# Bestanden van alle recente versies: tijdens een update kan een browser nog naar de vorige vragen.
	handle /assets/* {
		root * /opt/cp-ops
		header Cache-Control "public, max-age=31536000, immutable"
		header X-Content-Type-Options nosniff
		file_server
	}

	handle {
		reverse_proxy ${upstreams:-127.0.0.1:31987} {
			lb_policy round_robin
			# Valt een exemplaar weg of herstart het, dan gaat de vraag naar een ander.
			lb_try_duration 5s
			lb_try_interval 250ms
			fail_duration 3s
			health_uri /api/settings
			health_interval 2s
			health_timeout 2s
		}
	}
}
CADDY
  caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.nieuw >/dev/null 2>&1 || die "instellingen van Caddy kloppen niet"
  systemctl enable -q caddy.service
  # Een herstart van Caddy onderbreekt iedereen even: enkel als er echt iets verandert.
  if cmp -s /etc/caddy/Caddyfile.nieuw /etc/caddy/Caddyfile && systemctl is-active -q caddy.service; then
    rm -f /etc/caddy/Caddyfile.nieuw
    return 0
  fi
  mv /etc/caddy/Caddyfile.nieuw /etc/caddy/Caddyfile
  systemctl restart caddy.service
}
if [ "${1:-}" = --proxy-only ]; then proxy; exit 0; fi

if [ ! -f "$TOKEN_FILE" ]; then
  [ "${1:-}" != --renew ] || exit 0
  read -rp "E-mailadres voor Let's Encrypt: " email
  [[ $email =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]] || die "ongeldig e-mailadres"
  read -rsp "DuckDNS-token (onzichtbaar): " token; echo
  [[ $token =~ ^[0-9a-fA-F-]{36}$ ]] || die "dat lijkt geen DuckDNS-token"
  read -rp "Ga je akkoord met de voorwaarden van Let's Encrypt (letsencrypt.org/repository)? [j/N] " answer
  [[ $answer =~ ^[jJyY] ]] || die "niet aangevraagd"
  (umask 077; printf 'ACME_EMAIL=%s\nDUCKDNS_TOKEN=%s\n' "$email" "$token" > "$TOKEN_FILE")
  new=1
fi
set -a
# shellcheck source=/dev/null
. "$TOKEN_FILE"
set +a

data=/var/lib/cp-ops-cert
install -d -m 700 "$data"
common=(--accept-tos --email "$ACME_EMAIL" --dns duckdns --domains "$DOMAIN" --path "$data")
if [ -f "$data/certificates/$DOMAIN.crt" ]; then
  lego "${common[@]}" renew --days 30
else
  lego "${common[@]}" run || { [ -z "${new:-}" ] || rm -f "$TOKEN_FILE"; die "aanvraag mislukt. Klopt het CNAME-record _acme-challenge.$DOMAIN?"; }
fi

if ! cmp -s "$data/certificates/$DOMAIN.crt" "$CERTS/site.crt"; then
  install -d -m 750 -o root -g caddy "$CERTS"
  install -m 640 -o root -g caddy "$data/certificates/$DOMAIN.crt" "$CERTS/site.crt"
  install -m 640 -o root -g caddy "$data/certificates/$DOMAIN.key" "$CERTS/site.key"
  proxy
  echo "Certificaat geïnstalleerd."
fi
