#!/usr/bin/env bash
# Jednorazowa konfiguracja automatycznego wdrażania backendu z GitHub Actions (bez kluczy: Workload Identity Federation).
# Uruchom w Cloud Shell z katalogu głównego repozytorium:
#   PROJECT_ID=... GITHUB_REPO=SzymczakDominik/school-notes ./backend/setup-cicd.sh
set -euo pipefail
: "${PROJECT_ID:?ustaw PROJECT_ID}" "${GITHUB_REPO:?ustaw GITHUB_REPO, np. WLASCICIEL/repo}"
SERVICE="${SERVICE:-trycho-api}"
gcloud config set project "$PROJECT_ID"
NUM="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

DEPLOYER="gh-deployer"
DSA="${DEPLOYER}@${PROJECT_ID}.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$DSA" >/dev/null 2>&1 || gcloud iam service-accounts create "$DEPLOYER" --display-name="GitHub Actions deployer"
for ROLE in roles/run.admin roles/cloudbuild.builds.editor roles/storage.admin roles/artifactregistry.writer roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DSA" --role="$ROLE" --condition=None >/dev/null
done
# Wdrożenie musi móc "użyć" konta usługi API i konta budowania.
for TARGET in "${SERVICE}-sa@${PROJECT_ID}.iam.gserviceaccount.com" "${NUM}-compute@developer.gserviceaccount.com"; do
  gcloud iam service-accounts add-iam-policy-binding "$TARGET" --member="serviceAccount:$DSA" --role="roles/iam.serviceAccountUser" >/dev/null
done

gcloud iam workload-identity-pools describe github-pool --location=global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create github-pool --location=global --display-name="GitHub"
gcloud iam workload-identity-pools providers describe github --workload-identity-pool=github-pool --location=global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc github --workload-identity-pool=github-pool --location=global \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition="assertion.repository=='${GITHUB_REPO}'"
# Tylko to jedno repozytorium może się podszyć pod konto wdrażające.
gcloud iam service-accounts add-iam-policy-binding "$DSA" --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${NUM}/locations/global/workloadIdentityPools/github-pool/attribute.repository/${GITHUB_REPO}" >/dev/null

echo
echo "Gotowe. W GitHub (Settings > Secrets and variables > Actions > Variables) dodaj dwie zmienne:"
echo "  GCP_PROJECT_ID     = $PROJECT_ID"
echo "  GCP_PROJECT_NUMBER = $NUM"
