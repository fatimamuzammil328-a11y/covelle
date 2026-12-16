@echo off
cd /d "%~dp0"
start "Wardrobe System Backend (FastAPI + PostgreSQL + CV)" cmd /k "cd /d ""%~dp0backend"" && python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload"
start "Wardrobe System Frontend (React + Tailwind)" cmd /k "cd /d ""%~dp0frontend"" && npm run dev"
