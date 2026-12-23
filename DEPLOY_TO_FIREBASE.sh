#!/usr/bin/env bash
set -euo pipefail
PROJECT_ID="${1:-}"
if [ -z "$PROJECT_ID" ]; then
  echo "Usage: ./DEPLOY_TO_FIREBASE.sh <YOUR_FIREBASE_PROJECT_ID>"
  exit 1
fi
echo "Deploying Madrasah Management ERP to Firebase project: ${PROJECT_ID}"
firebase login
firebase use "$PROJECT_ID"
firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting
echo "Deployment complete. Open your Firebase Hosting URL to test all 6 panels and PWA."
