# Covelle ko Vercel par free live karne ka guide

Dono hisse Vercel par jaate hain (card nahi chahiye): backend aur frontend ke do alag Vercel projects.
Data Supabase Postgres mein, photos Supabase Storage (`wardrobe-images` bucket) mein rehte hain.

## 0. Pehle code GitHub par
Code repo `fatimamuzammil328-a11y/covelle` (branch `main`) par push hona chahiye.

## 1. Vercel account
https://vercel.com/signup par **Continue with GitHub** (Hobby plan, free).

## 2. Backend project (FastAPI)
1. Add New > Project > `covelle` repo > Import.
2. **Root Directory:** `backend`. Framework Preset: FastAPI / Other (khud detect hota hai). Build settings khali chhor do.
3. **Environment Variables** (apni `backend/.env` se values copy karo):
   - `DATABASE_URL` (Supabase pooler URL)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_BUCKET` = `wardrobe-images`
   - `SUPABASE_ANON_KEY` = Supabase dashboard > Project Settings > API Keys > **anon / publishable** key
     (is se live sync chalta hai: ek device par badlaao doosre par foran nazar aata hai)
   - `AUTH_SECRET` = koi lambi random string
   - `CRON_SECRET` = koi aur lambi random string (raat wala dormancy check isi se chalta hai)
   - `OPENWEATHER_API_KEY` (agar hai)
4. Deploy. URL milega jaisa `https://covelle-api.vercel.app`. Check: `.../api/health` kholo,
   wahan `"storage": "supabase-bucket"` aur database `postgresql` dikhna chahiye.

## 3. Frontend project (React)
1. Add New > Project > wahi `covelle` repo dobara import karo.
2. **Root Directory:** `frontend` (Vite khud detect hoga).
3. Environment Variable: `VITE_API_URL` = upar wala backend URL (aakhir mein `/` nahi).
4. Deploy. Site milegi `https://<project>.vercel.app`. Backend `*.vercel.app` ko already allow karta hai.
   Apna domain lagao to us ka address backend ke `ALLOWED_ORIGINS` mein daalo.

## 4. Backend ko jagaye rakhna (cron-job.org, free)
Kuch der koi visit na ho to Vercel backend "so" jata hai aur pehli request thori der leti hai.
1. https://cron-job.org par free account banao.
2. Create cronjob: URL `https://<backend>.vercel.app/api/ping`, schedule **Every 5 minutes**. Save.
   (`/api/ping` bohat halka hai, database ko haath nahi lagata.)

## 5. Email verification (Gmail se code bhejna)
Naya account banane aur password reset karne par 6 digit ka code email hota hai. Is ke liye:
1. Jis Gmail se emails jaani hain us par 2-Step Verification on karo: https://myaccount.google.com/security
2. https://myaccount.google.com/apppasswords par "Covelle" naam ka App Password banao (16 letters).
   Ye Gmail ka asli password nahi hai. Isay kisi ko na bhejo aur GitHub par na daalo.
3. Backend ke Vercel project > Settings > Environment Variables mein daalo:
   - `SMTP_USER` = wo Gmail address
   - `SMTP_PASSWORD` = App Password
   Phir Deployments > latest > **Redeploy**. Apne computer ke liye yehi do lines `backend/.env` mein bhi daalo.
4. Check: `.../api/health` mein `"email_verification": "on"` aana chahiye.
Jab tak ye set na ho, naye account nahi bante aur password reset bhi band rehta hai (purane accounts ka sign in chalta hai).

## Yaad rakhna
- Photo pehchan ka AI model (MobileNetV2) TensorFlow Lite mein hai: `backend/ml_models/mobilenet_v2.tflite`,
  chhota LiteRT runtime is ko chalata hai. Nateeje poore TensorFlow jaise hi hain.
- Live sync Supabase Realtime se hota hai (`SUPABASE_ANON_KEY` zaroori). Key na ho to site
  khud thori thori der baad naya data le aati hai.
- Raat ka dormancy check Vercel Cron se rozana 02:00 (Pakistan time) chalta hai (`backend/vercel.json`).
- Demo login: `owner@wardrobe.os` / `wardrobe123`

## Doosre raste (card ya paid plan maangte hain)
Hugging Face Space (Docker) aur Render ke liye `backend/Dockerfile` aur `backend/README.md` tayyar hain.
