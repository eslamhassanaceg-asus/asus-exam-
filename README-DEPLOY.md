# ASUS exam platform - Render + Neon

Node server, results in Postgres. No filesystem storage: the only state is one
row in the database, so a free Render instance can restart or spin down safely.

## What to create

1. Neon (free, no card): create a project, copy the connection string
   (`postgresql://user:pass@ep-xxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`).
2. Render (free): New > Blueprint, point it at this repo, then fill the two
   secret variables: `DATABASE_URL` (the Neon string) and `ADMIN_PASSWORD`
   (your owner password). `ADMIN_USER` defaults to `admin`.

By hand instead of the blueprint:

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Build command | `npm install` |
| Start command | `npm start` |
| Plan | Free |
| Health check path | `/healthz` |
| Environment | `DATABASE_URL`, `ADMIN_PASSWORD`, optional `ADMIN_USER` |

## After it deploys

- Examinee page: `https://<service>.onrender.com/`
- Admin page: `https://<service>.onrender.com/admin`
- The owner account is created on first boot from `ADMIN_USER` / `ADMIN_PASSWORD`.
- The eight seed questions load once, when the database is empty.

## Free-tier behaviour to know

- The free service spins down after 15 minutes without traffic; the next request
  takes about a minute while it starts. During an exam there is traffic, so it
  stays awake; between sessions expect that first slow load.
- Free instance hours: 750 per workspace per month, reset monthly.
- Neon free: 100 CU-hours per project per month, scale to zero after 5 minutes
  idle (first query after that wakes it), 1 GB storage.
- Nothing is written to disk, so a restart loses nothing.

## Run it locally

```
DATABASE_URL=postgres://... ADMIN_PASSWORD=secret npm start
```
