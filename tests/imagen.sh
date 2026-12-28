#!/usr/bin/env bash
# Compila la misma imagen que se publica, la arranca como en la nube y revisa que responda.
# No usa credenciales, no llama a Google y no publica nada.
set -euo pipefail
cd "$(dirname "$0")/.."

docker build --tag kai-prueba .

# Con la configuración incompleta no debe arrancar: así la nube conserva la versión anterior.
if timeout 30 docker run --rm --env K_SERVICE=kai kai-prueba >/dev/null 2>&1; then
  echo "FALLA: arrancó sin su configuración"; exit 1
elif [ $? -ne 1 ]; then
  echo "FALLA: no se detuvo al faltar su configuración"; exit 1
fi
echo "Sin configuración no arranca."

ID="$(docker run --detach --publish 127.0.0.1::8080 \
  --env K_SERVICE=kai --env STORE=firestore --env DATA_DIR=/tmp/kai --env GOOGLE_CLOUD_PROJECT=prueba \
  --env GOOGLE_CLIENT_ID=prueba --env OWNER_EMAIL=duena@example.com --env ALLOWED_EMAILS='*' \
  --env PRIVACY_CONTACT=contacto@example.com kai-prueba)"
trap 'docker rm --force "$ID" >/dev/null' EXIT
URL="http://$(docker port "$ID" 8080/tcp | head -n 1)"

fail() { echo "FALLA: $1"; docker logs --tail 30 "$ID"; exit 1; }
for _ in {1..30}; do curl -fs -o /dev/null "$URL/" && break; sleep 1; done

# Uso: check <código esperado> <ruta> [opciones de curl]
check() {
  local got
  got="$(curl -s -o /dev/null -w '%{http_code}' "${@:3}" "$URL$2" || true)"
  echo "$got $2"
  [ "$got" = "$1" ] || fail "$2 respondió $got y se esperaba $1"
}
JSON=(-X POST -H 'Content-Type: application/json')
for page in / /admin /privacidad /manifest.webmanifest /sw.js /icon-192.png; do check 200 "$page"; done
for private in /api/state /api/admin /api/team; do check 401 "$private"; done
check 401 /api/chat "${JSON[@]}" -d '{"type":"skip"}'
check 401 /api/voice "${JSON[@]}" -d '{"lang":"es","text":"hola","voice":"Charon"}'
check 401 /api/remind -X POST

curl -s "$URL/privacidad" | grep -q 'contacto@example.com' || fail "/privacidad no muestra el contacto"
curl -sI "$URL/" | grep -qi '^content-security-policy:' || fail "falta la política de seguridad de contenido"
echo "La imagen compila, arranca y protege sus rutas."
