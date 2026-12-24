#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 3 || ! $2 =~ ^[0-9]{4,5}$ || ! $3 =~ ^[0-9a-f]{40}$ ]] || (( 10#$2 < 1024 || 10#$2 > 65535 )); then
  echo 'Usage: staging-local-init.sh NEW_DIRECTORY LOOPBACK_PORT FULL_GIT_SHA' >&2
  exit 2
fi
work=$(realpath -m "$1")
port=$((10#$2))
sha=$3
mkdir -- "$work"
mkdir -- "$work/tls"

openssl req -x509 -newkey rsa:2048 -noenc -days 7 -subj '/CN=Copilot rehearsal CA' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
  -keyout "$work/tls/ca-key.pem" -out "$work/tls/ca.pem" 2> "$work/tls/openssl.log"
openssl req -new -newkey rsa:2048 -noenc -subj '/CN=localhost' \
  -keyout "$work/tls/leaf-key.pem" -out "$work/tls/leaf.csr" 2>> "$work/tls/openssl.log"
printf '%s\n' 'subjectAltName = DNS:localhost,DNS:objects.staging.test,IP:127.0.0.1' \
  'extendedKeyUsage = serverAuth' > "$work/tls/leaf.ext"
openssl x509 -req -in "$work/tls/leaf.csr" -CA "$work/tls/ca.pem" -CAkey "$work/tls/ca-key.pem" \
  -CAcreateserial -days 7 -extfile "$work/tls/leaf.ext" -out "$work/tls/leaf.pem" 2>> "$work/tls/openssl.log"
chmod 644 "$work/tls/ca.pem"

cat > "$work/staging.env" <<ENV
STAGING_SHA=$sha
STAGING_HOST=localhost
STAGING_LOCAL_PORT=$port
STAGING_TLS_DIR='$work/tls'
STAGING_POSTGRES_PASSWORD=$(openssl rand -hex 24)
STAGING_JWT_SECRET=$(openssl rand -hex 32)
STAGING_S3_HOST=objects.staging.test
STAGING_S3_BUCKET=copilot-staging-local
STAGING_S3_ACCESS_KEY=copilot-local-$(openssl rand -hex 8)
STAGING_S3_SECRET_KEY=$(openssl rand -hex 24)
GOOGLE_CLIENT_ID=local-rehearsal-only.invalid
GOOGLE_CLIENT_SECRET=local-rehearsal-only
GOOGLE_PILOT_ALLOWED_EMAILS=fixture@example.invalid
ENV
printf 'Local TLS environment %s/staging.env\nLocal CA %s/tls/ca.pem\nURL https://localhost:%s\n' "$work" "$work" "$port"
