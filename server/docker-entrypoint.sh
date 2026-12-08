#!/bin/sh
set -eu

mkdir -p /data

echo "[chuya] applying database migrations"
npx prisma migrate deploy

if [ ! -f /data/.seeded ]; then
  echo "[chuya] seeding launcher configuration (first boot)"
  npx tsx prisma/seed.ts
  touch /data/.seeded
else
  echo "[chuya] seed marker present; preserving admin configuration"
fi

echo "[chuya] starting backend on ${HOST:-0.0.0.0}:${PORT:-3000}"
exec node dist/index.js
