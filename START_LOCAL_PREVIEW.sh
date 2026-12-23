#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/public"
PORT="${1:-8080}"
echo "Starting Madrasah Management ERP local preview at http://localhost:${PORT}"
echo "Note: Update public/js/firebase-config.js with your Firebase project config for live Auth/Firestore."
if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT"
elif command -v python >/dev/null 2>&1; then
  exec python -m http.server "$PORT"
else
  echo "Python 3 not found. Run: npx serve -l ${PORT} ."
  exit 1
fi
