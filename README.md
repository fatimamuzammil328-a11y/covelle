# Covelle (Intelligent Virtual Wardrobe System)

## First-time setup
```bash
cd backend
pip install -r requirements.txt          # core (required)
pip install -r requirements-ml.txt       # optional: TensorFlow MobileNetV2 confidence scoring
cd ../frontend
npm install
```

## Run
Double-click `start_wardrobe.bat` (Windows), or run in two terminals:
```bash
cd backend  && python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
cd frontend && npm run dev
```
Open http://localhost:3000. Demo login: `owner@wardrobe.os` / `wardrobe123`.

## Optional environment (backend/.env)
- `DATABASE_URL` – PostgreSQL URL (falls back to local SQLite `wardrobe.db`)
- `OPENWEATHER_API_KEY` – optional; without it the free Open-Meteo service is used for weather
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_BUCKET` – optional cloud image storage
- `AUTH_SECRET` – token signing secret (set this in production)
