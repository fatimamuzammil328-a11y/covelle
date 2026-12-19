---
title: Wardrobe API
emoji: 👗
colorFrom: pink
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# Wardrobe API (FastAPI backend)

This folder is the Hugging Face Space for the backend. The front-matter above
tells Hugging Face to build the `Dockerfile` and serve it on port 7860.

## Deploy to Hugging Face Spaces
1. Create a new Space, choose **Docker** as the SDK (Blank template), hardware **CPU basic (free)**.
2. Upload the contents of this `backend/` folder (including this README.md) to the Space root,
   via the web uploader or `git push`.
3. In the Space **Settings > Variables and secrets** add:
   - `AUTH_SECRET` (secret) – any long random string
   - `ALLOWED_ORIGINS` (variable, optional) – extra frontend origins, comma-separated.
     `*.vercel.app` and localhost are already allowed.
   - `DATABASE_URL` (secret, optional) – a PostgreSQL URL (e.g. Supabase/Neon) for data that persists.
4. When the build finishes the API is at `https://<username>-<space-name>.hf.space`
   (check `/api/health`). Put that URL into Vercel as `VITE_API_URL`.

## Important: data on the free tier
Without `DATABASE_URL`, the app uses SQLite and stores uploads in `storage/` inside the
container. On free Spaces that disk is **not persistent**: every restart, rebuild, or sleep
(after ~48h without visits) resets it to the copy you uploaded. Use a free Postgres
(`DATABASE_URL`) and Supabase storage (`SUPABASE_*`) if you need data to survive.

## Free alternative: Render
Since mid-2026 Hugging Face asks for a paid plan to create new Docker Spaces on many
accounts. The same Dockerfile also runs on Render's free web service (it reads `$PORT`):
New > Web Service > connect the GitHub repo > Root Directory `backend` > Runtime Docker >
Instance type Free. Add the same environment variables there. The free service sleeps after
15 minutes idle (about 1 minute to wake) and its disk also resets.
