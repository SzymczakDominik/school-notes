#!/usr/bin/env bash
# Wdrożenie backendu na Cloud Run. Uruchom z katalogu głównego repozytorium:
#   PROJECT_ID=... GOOGLE_CLIENT_ID=... ALLOWED_EMAIL=... ALLOWED_ORIGINS=https://NAZWA.github.io ./backend/deploy.sh
set -euo pipefail
: "${PROJECT_ID:?ustaw PROJECT_ID}" "${GOOGLE_CLIENT_ID:?ustaw GOOGLE_CLIENT_ID}" "${ALLOWED_EMAIL:?ustaw ALLOWED_EMAIL}" "${ALLOWED_ORIGINS:?ustaw ALLOWED_ORIGINS}"
REGION="${REGION:-europe-west4}"          # region Cloud Run
VERTEX_LOCATION="${VERTEX_LOCATION:-global}"      # "global" działa u Google także na kontach z ograniczeniami regionalnymi; alternatywa: eu
GEMINI_MODEL="${GEMINI_MODEL:-gemini-3.5-flash,gemini-3.8-flash}"   # lista po przecinku; kolejny model jest użyty przy 404
SERVICE="${SERVICE:-trycho-api}"
SA="${SERVICE}-sa@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com aiplatform.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# Konto usługi o minimalnych uprawnieniach: tylko wywoływanie modeli Vertex AI.
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || \
  gcloud iam service-accounts create "${SERVICE}-sa" --display-name="Trycho notes API"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$SA" --role="roles/aiplatform.user" --condition=None >/dev/null

# Nowe projekty: konto Cloud Build (domyślne konto Compute) musi móc czytać źródła i zapisywać obraz,
# inaczej wdrożenie kończy się błędem "storage.objects.get denied".
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
BUILD_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
for ROLE in roles/storage.objectViewer roles/cloudbuild.builds.builder roles/artifactregistry.writer roles/logging.logWriter; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$BUILD_SA" --role="$ROLE" --condition=None >/dev/null
done

cp PROJECT_CONTEXT.md backend/PROJECT_CONTEXT.md
trap 'rm -f backend/PROJECT_CONTEXT.md' EXIT

# --allow-unauthenticated: przeglądarka nie może użyć IAM Cloud Run; dostęp chroni weryfikacja
# tokenu Google po stronie aplikacji (tylko ALLOWED_EMAIL) + CORS + limity.
gcloud run deploy "$SERVICE" --source backend --region "$REGION" \
  --service-account "$SA" --allow-unauthenticated \
  --max-instances 2 --memory 1Gi --timeout 300 --concurrency 4 \
  --set-env-vars "^|^GOOGLE_CLOUD_PROJECT=$PROJECT_ID|VERTEX_LOCATION=$VERTEX_LOCATION|GEMINI_MODEL=$GEMINI_MODEL|GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID|ALLOWED_EMAIL=$ALLOWED_EMAIL|ALLOWED_ORIGINS=$ALLOWED_ORIGINS"
gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)'
