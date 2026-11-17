#!/bin/sh
set -e

if [ -z "$DATABASE_URL" ]; then
  echo "DATABASE_URL is not set"
  exit 1
fi

echo "Running Prisma migrations..."
npx prisma migrate deploy

echo "Migrating WhatsApp template links and invitation tokens..."
node dist/scripts/migrate-template-links.js || echo "Template link migration failed; the app starts anyway."

echo "Starting app..."
exec "$@"
