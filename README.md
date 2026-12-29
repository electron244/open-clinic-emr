# Open Clinic EMR

Queue, consultations, prescriptions, billing and finance for a solo doctor or small clinic.
React Native and Expo on the front, FastAPI and SQLite on the back.

The full guide, with screenshots, is in `docs/Open Clinic EMR Documentation.pdf`.

> This project has had no legal, regulatory or clinical-safety review. Get one before entering real patient records.

## Start on Windows

1. Install Python 3.10 or newer (tick **Add python.exe to PATH**) and Node.js 22 LTS or newer.
2. Double-click `setup.bat` once.
3. Double-click `start-demo.bat` to explore fictional records, or `start.bat` for a real, empty clinic.
4. The app opens at http://localhost:8081. API documentation is at http://localhost:8000/docs.

With `start.bat`, the first screen asks for a **setup code**. It is printed in the "Clinic API" window and saved in `backend/data/setup-code.txt`. It works once, to create the clinic owner. There are no built-in accounts.

## Start on macOS or Linux

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
python -m uvicorn main:app --host 0.0.0.0 --port 8000
# in a second terminal
cd frontend && npm install && npm run web
```

Demo data: `DATABASE_URL=sqlite:///./data/demo.db DEMO_MODE=true python manage.py seed-demo`, then start uvicorn with the same two variables.

## Android and iOS

Run the API with `--host 0.0.0.0` (as `start.bat` does), then `cd frontend && npx expo start` and scan the code with Expo Go on the same Wi-Fi. The app looks for the API on port 8000 of the computer that serves it. For a different address, set `EXPO_PUBLIC_API_URL` in `frontend/.env`. Allow Python through the Windows firewall if the phone cannot connect.

## Configuration

Copy `backend/.env.example` to `backend/.env`. The file explains each setting: database, allowed web origins, session length and demo mode.
To open the web app from another computer, add its address (for example `http://192.168.1.20:8081`) to `CORS_ORIGINS`.

## Maintenance (run in `backend`)

| Command | What it does |
| --- | --- |
| `python manage.py migrate` | Updates the database. A SQLite file is backed up first. Also runs by itself at start. |
| `python manage.py create-clinic` | Creates a clinic and owner from the terminal. |
| `python manage.py reset-password EMAIL` | Gives a locked-out person a temporary password. |
| `python manage.py seed-demo` | Fills an empty demo database with fictional records. |

To back up, stop the API and copy the `backend/data` folder.

## Tests

```bash
cd backend  && python -m pytest             # 57 tests
cd frontend && npm test && npm run typecheck
cd frontend && npm run export:web && cd .. && python e2e/run.py    # needs: pip install playwright
```

## Layout

```text
backend/main.py            app, middleware, health check
backend/app/routers/       auth, clinic, patients, queue, consultations, billing, finance
backend/app/models.py      tables and constraints       backend/alembic/   migrations
frontend/src/screens/      one file per area            frontend/src/api/  every server call, typed
frontend/src/components/   shared interface             frontend/src/documents/  receipt and prescription layouts
e2e/run.py                 the whole workflow in a real browser
```

## Known limits

- Native Android and iOS bundles compile, but the app has not been run on a phone or emulator.
- The queue refreshes every 8 seconds. It is not a live connection.
- Card and UPI payments are records of money already received. No gateway is connected.
- Allergy checks compare names as text. They do not know drug classes or interactions.
- Data is not encrypted on disk. Use disk encryption, and HTTPS if the app leaves the clinic network.
- SQLite is what has been tested. PostgreSQL is supported by the code but has not been run.

## Architecture Overview

![Open Clinic EMR Architecture Diagram](./electron244-open-clinic-emr-diagram.png)

Open Clinic EMR follows a modular three-layer architecture connecting the React Native / Expo frontend to the FastAPI backend and a SQLite database.

### 1. Client & API Layer (`frontend/src/`)
- **Screens (`screens/`):** Dedicated views for each clinic area including queue management, consultations, patient records, billing, and finance.
- **Typed API Client (`api/`):** Centralizes all HTTP requests to the FastAPI backend with typed request/response shapes.
- **Shared UI & Documents (`components/`, `documents/`):** Reusable interface components alongside printable receipt and prescription layouts.

### 2. Backend API (`backend/`)
- **Entry & Middleware (`main.py`):** Initializes the FastAPI app, CORS/middleware configuration, and health check endpoint.
- **Domain Routers (`app/routers/`):** Handles core endpoints separated by module—`auth`, `clinic`, `patients`, `queue`, `consultations`, `billing`, and `finance`.
- **Database Models & Migrations (`app/models.py`, `alembic/`):** Defines relational tables, constraints, and schema migrations.

### 3. Data & Verification
- **Persistence (`backend/data/`):** Stores the SQLite database (with automated backups prior to migration) and single-use setup code (`setup-code.txt`).
- **End-to-End Flow (`e2e/run.py`):** Automates the full clinic workflow in a real browser using Playwright.
