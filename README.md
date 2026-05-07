# Rho Multi-Account Scheduler

This project now contains:

- `backend/`: local Node service for encrypted account storage, daily scheduling, serial account execution, SOCKS5-aware Rho requests, and REST APIs
- `frontend/`: Vue 3 + Vite dashboard for scheduler config, account management, and recent run status
- `rho-funding-bot.mjs`: compatibility CLI wrapper around the refactored backend trading services

## Features

- Multiple Rho accounts managed from one local page
- API key and secret encrypted at rest with a startup master password
- One global daily execution time and one unified notional amount
- Optional per-account local SOCKS5 host/port
- Manual run for all enabled accounts or one account at a time
- Per-account latest status and recent backend logs

## Start

Install dependencies from `Rho/`:

```powershell
npm install
```

Start backend:

```powershell
npm run dev:backend
```

The backend will prompt for the master password and listen on `http://localhost:3010`.

Start frontend:

```powershell
npm run dev:frontend
```

The frontend will run on `http://localhost:5173`.

## Backend API

- `GET /api/config`
- `PUT /api/config`
- `GET /api/accounts`
- `POST /api/accounts`
- `PUT /api/accounts/:id`
- `DELETE /api/accounts/:id`
- `POST /api/run`
- `POST /api/accounts/:id/run`
- `GET /api/logs`

## Tests

Backend:

```powershell
npm run test:backend
```

Frontend:

```powershell
npm run test:frontend
```
