#!/usr/bin/env bash
# Despliega Kai en Cloud Run con login de Google; la memoria vive en Firestore y Cloud Scheduler manda los recordatorios.
# Solo entran OWNER y los correos de GUESTS (separados por coma). Los invitados comparten un tope aparte del de OWNER.
# OPEN=1 deja entrar a cualquier cuenta de Google (dentro del tope de invitados) y OPEN=0 vuelve a cerrar; sin OPEN queda como estaba.
# Sin GUESTS o CLIENT_ID se conservan los que ya están en la nube; GUESTS="" vacía la lista a propósito.
# Uso: PROJECT=mi-proyecto OWNER=yo@gmail.com GUESTS=alguien@gmail.com CLIENT_ID=xxx.apps.googleusercontent.com ./deploy.sh
# Los datos también pueden ir en .env.deploy (ver .env.deploy.example); lo que escribas en el comando manda.
set -euo pipefail
cd "$(dirname "$0")"
if [ -f .env.deploy ]; then
  while IFS='=' read -r k v || [ -n "$k" ]; do
    case "$k" in PROJECT|OWNER|CLIENT_ID|GUESTS|OPEN|CONTACT|REGION) ;; *) continue ;; esac
    v="${v%$'\r'}"
    [ -n "$v" ] && [ -z "${!k+x}" ] && export "$k=$v"
  done < .env.deploy
fi
: "${PROJECT:?Falta PROJECT}" "${OWNER:?Falta OWNER (tu cuenta de Google)}"
REGION="${REGION:-us-central1}"
SERVICE=kai
ZONE=America/Mexico_City
SA="kai-app@${PROJECT}.iam.gserviceaccount.com"
g() { gcloud --project="$PROJECT" --account="$OWNER" --quiet "$@"; }

g services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  aiplatform.googleapis.com texttospeech.googleapis.com storage.googleapis.com \
  firestore.googleapis.com cloudscheduler.googleapis.com

g iam service-accounts describe "$SA" >/dev/null 2>&1 || g iam service-accounts create kai-app --display-name="Kai"
for role in roles/aiplatform.user roles/serviceusage.serviceUsageConsumer roles/datastore.user; do
  g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role="$role" --condition=None >/dev/null
done

# Cuenta aparte solo para compilar: los proyectos nuevos no le dan permisos a la cuenta por defecto.
BUILD_SA="kai-build@${PROJECT}.iam.gserviceaccount.com"
g iam service-accounts describe "$BUILD_SA" >/dev/null 2>&1 || g iam service-accounts create kai-build --display-name="Kai build"
for i in 1 2 3 4 5 6; do # La cuenta recién creada tarda en propagarse.
  g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$BUILD_SA" --role=roles/run.builder --condition=None >/dev/null && break
  [ "$i" = 6 ] && exit 1
  sleep 10
done

g firestore databases describe --database="(default)" >/dev/null 2>&1 || \
  g firestore databases create --database="(default)" --location="$REGION" --type=firestore-native

NUMBER="$(g projects describe "$PROJECT" --format='value(projectNumber)')"
URL="https://$SERVICE-$NUMBER.$REGION.run.app"
CRON_SA="kai-cron@${PROJECT}.iam.gserviceaccount.com" # Sin permisos: solo identifica al programador ante la app.
g iam service-accounts describe "$CRON_SA" >/dev/null 2>&1 || g iam service-accounts create kai-cron --display-name="Kai recordatorios"

# Lo que no se indica se toma de la versión publicada.
# Si la consulta falla, el script se detiene: nunca se quita un acceso por un error de red.
CONFIG='{}'
EXISTS="$(g run services list --region="$REGION" --format='value(metadata.name)')"
if grep -qx "$SERVICE" <<<"$EXISTS"; then
  CONFIG="$(g run services describe "$SERVICE" --region="$REGION" --format=json)"
fi
live() { node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).spec?.template.spec.containers[0].env?.find((e) => e.name === process.argv[1])?.value ?? ""' "$1" <<<"$CONFIG"; }
[ -n "${GUESTS+x}" ] || GUESTS="$(live ALLOWED_EMAILS)"
[ -n "${CLIENT_ID:-}" ] || CLIENT_ID="$(live GOOGLE_CLIENT_ID)"
: "${CLIENT_ID:?Falta CLIENT_ID (cliente OAuth web, no es secreto)}"
ALLOWED="$(tr ', ' '\n\n' <<<"$OWNER,$GUESTS" | awk 'NF && !seen[tolower($0)]++' | paste -sd, -)"
case "${OPEN:-}" in
  1) ALLOWED="$(tr ',' '\n' <<<"$ALLOWED" | awk '$0 != "*"' | paste -sd, -),*" ;;
  0) ALLOWED="$(tr ',' '\n' <<<"$ALLOWED" | awk '$0 != "*"' | paste -sd, -)" ;;
esac
echo "Podrán entrar: $ALLOWED"
if [[ ",$ALLOWED," == *",*,"* ]]; then
  echo "Acceso abierto: entra cualquier cuenta de Google."
  : "${CONTACT:?Falta CONTACT (correo público que aparece en /privacidad)}"
fi
[[ "${CONTACT:-}" == *"|"* ]] && { echo "CONTACT no puede llevar |"; exit 1; }
[ -n "${DRY_RUN:-}" ] && exit 0

# Una sola instancia: los turnos por cuenta y los topes de gasto se ordenan en memoria del proceso.
deploy() {
  g run deploy "$SERVICE" --source=. --region="$REGION" --service-account="$SA" \
    --build-service-account="projects/$PROJECT/serviceAccounts/$BUILD_SA" \
    --allow-unauthenticated --no-iap --min-instances=0 --max-instances=1 --memory=512Mi --cpu=1 \
    --clear-volumes --clear-volume-mounts \
    --set-env-vars="^|^STORE=firestore|DATA_DIR=/tmp/kai|TZ=$ZONE|APP_URL=$URL|SCHEDULER_ACCOUNT=$CRON_SA|GOOGLE_CLOUD_PROJECT=$PROJECT|GOOGLE_CLOUD_LOCATION=global|GOOGLE_CLIENT_ID=$CLIENT_ID|OWNER_EMAIL=$OWNER|ALLOWED_EMAILS=$ALLOWED|CLOUD_VOICE=1|DAILY_LIMIT_USD=0.10|MONTHLY_LIMIT_USD=1.00|GUESTS_MONTHLY_LIMIT_USD=1.00|OPEN_MONTHLY_LIMIT_USD=0.20|PRIVACY_CONTACT=${CONTACT:-}"
}
# En un proyecto nuevo los permisos tardan unos minutos en aplicarse.
for i in 1 2 3; do
  deploy && break
  [ "$i" = 3 ] && exit 1
  echo "Reintentando en 60 s…"
  sleep 60
done

# Un solo trabajo cada hora (hay 3 gratis por cuenta de facturación); la app decide a quién le toca.
verb=create
g scheduler jobs describe kai-remind --location="$REGION" >/dev/null 2>&1 && verb=update
g scheduler jobs "$verb" http kai-remind --location="$REGION" --schedule="0 8-22 * * *" --time-zone="$ZONE" \
  --uri="$URL/api/remind" --http-method=POST --oidc-service-account-email="$CRON_SA" --oidc-token-audience=kai-remind

echo "$URL"
