#!/usr/bin/env sh
# Installs dependencies on first run, builds the web app, and starts the server.
# (For Git Bash on Windows; the server itself only controls Windows PCs.)
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi
exec npm start
