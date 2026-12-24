#!/usr/bin/env bash
# Despliega Kai en Cloud Run con login de Google (IAP): solo entran OWNER y GUESTS.
# Cada cuenta tiene su propia memoria y su límite; TOTAL_MONTHLY_LIMIT_USD topa la suma de todas.
# Uso: PROJECT=mi-proyecto OWNER=yo@gmail.com GUESTS="ana@gmail.com luis@gmail.com" ./deploy.sh
set -euo pipefail
: "${PROJECT:?Falta PROJECT}" "${OWNER:?Falta OWNER (la cuenta de Google que podrá entrar)}"
REGION="${REGION:-us-central1}"
SERVICE=kai
BUCKET="${PROJECT}-kai-data"
SA="kai-app@${PROJECT}.iam.gserviceaccount.com"
g() { gcloud --project="$PROJECT" --account="$OWNER" --quiet "$@"; }

g services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  aiplatform.googleapis.com texttospeech.googleapis.com iap.googleapis.com storage.googleapis.com \
  cloudresourcemanager.googleapis.com

g iam service-accounts describe "$SA" >/dev/null 2>&1 || g iam service-accounts create kai-app --display-name="Kai"
for role in roles/aiplatform.user roles/serviceusage.serviceUsageConsumer; do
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

g storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 || g storage buckets create "gs://$BUCKET" \
  --location="$REGION" --uniform-bucket-level-access --public-access-prevention
g storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$SA" --role=roles/storage.objectUser >/dev/null

NUMBER="$(g projects describe "$PROJECT" --format='value(projectNumber)')"

# Una sola instancia: la memoria es un archivo y no admite escrituras simultáneas.
deploy() {
  g run deploy "$SERVICE" --source=. --region="$REGION" --service-account="$SA" \
    --build-service-account="projects/$PROJECT/serviceAccounts/$BUILD_SA" \
    --no-allow-unauthenticated --iap --min-instances=0 --max-instances=1 --memory=512Mi --cpu=1 \
    --add-volume="name=data,type=cloud-storage,bucket=$BUCKET,mount-options=uid=1000;gid=1000" \
    --add-volume-mount="volume=data,mount-path=/data" \
    --set-env-vars="DATA_DIR=/data,TZ=America/Mexico_City,GOOGLE_CLOUD_PROJECT=$PROJECT,GOOGLE_CLOUD_LOCATION=global,IAP_AUDIENCE=/projects/$NUMBER/locations/$REGION/services/$SERVICE,CLOUD_VOICE=1,DAILY_LIMIT_USD=0.10,MONTHLY_LIMIT_USD=1.00,TOTAL_MONTHLY_LIMIT_USD=2.00"
}
# En un proyecto nuevo los permisos tardan unos minutos en aplicarse.
for i in 1 2 3; do
  deploy && break
  [ "$i" = 3 ] && exit 1
  echo "Reintentando en 60 s…"
  sleep 60
done

g run services add-iam-policy-binding "$SERVICE" --region="$REGION" --role=roles/run.invoker \
  --member="serviceAccount:service-${NUMBER}@gcp-sa-iap.iam.gserviceaccount.com" >/dev/null
for email in "$OWNER" ${GUESTS:-}; do
  g iap web add-iam-policy-binding --member="user:$email" --role=roles/iap.httpsResourceAccessor \
  --region="$REGION" --resource-type=cloud-run --service="$SERVICE" >/dev/null
done
g run services describe "$SERVICE" --region="$REGION" --format='value(status.url)'
