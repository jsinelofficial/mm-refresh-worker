# mm-refresh-worker

Lightweight Node.js webhook worker that refreshes Supabase materialized views
after every data upload. Deployed on Railway.

## How it works

```
Upload page → /api/upload (Next.js) → POST /webhook/refresh → refresh_materialized_views()
```

1. User uploads an Excel file on the Next.js app
2. `/api/upload` upserts rows to Supabase, then calls this worker's webhook
3. Worker runs `SELECT refresh_materialized_views()` on Supabase
4. `mv_anomalies`, `mv_monthly_rollup`, `mv_weekly_rollup` are all refreshed

## Deploy to Railway

### 1. Create a new Railway project

Push this folder to a GitHub repo (e.g. `mm-refresh-worker`), then:
- Go to railway.app → New Project → Deploy from GitHub repo
- Select this repo

### 2. Set environment variables in Railway

| Variable | Value | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres:[password]@db.rpzbugszenookpaepicl.supabase.co:5432/postgres` | Get from Supabase → Settings → Database → Connection string (URI format) |
| `WEBHOOK_SECRET` | any random string e.g. `mm-webhook-secret-2026` | Must match `REFRESH_WEBHOOK_SECRET` in Vercel |
| `PORT` | `3001` | Railway sets this automatically — no need to add manually |

### 3. Get the DATABASE_URL from Supabase

1. Go to your Supabase project
2. Settings → Database → Connection string
3. Select **URI** format
4. Copy — it looks like: `postgresql://postgres:[YOUR-PASSWORD]@db.rpzbugszenookpaepicl.supabase.co:5432/postgres`

### 4. Get your Railway webhook URL

After deploying, Railway gives you a public URL like:
`https://mm-refresh-worker-production.up.railway.app`

Your webhook endpoint is:
`https://mm-refresh-worker-production.up.railway.app/webhook/refresh`

### 5. Add to Vercel environment variables

Add these two to your Vercel project (Settings → Environment Variables):

| Variable | Value |
|---|---|
| `REFRESH_WEBHOOK_URL` | `https://mm-refresh-worker-production.up.railway.app/webhook/refresh` |
| `REFRESH_WEBHOOK_SECRET` | same secret you set in Railway |

### 6. Redeploy Vercel

After adding the env vars, trigger a redeploy in Vercel so `/api/upload` picks them up.

## Endpoints

- `GET /health` — health check (Railway uses this)
- `POST /webhook/refresh` — triggers refresh (requires `Authorization: Bearer <secret>` header if `WEBHOOK_SECRET` is set)

## Local testing

```bash
# Set env vars
export DATABASE_URL="postgresql://postgres:..."
export WEBHOOK_SECRET="test-secret"

# Run
npm start

# Test health
curl http://localhost:3001/health

# Test webhook
curl -X POST http://localhost:3001/webhook/refresh \
  -H "Authorization: Bearer test-secret" \
  -H "Content-Type: application/json" \
  -d '{"filename": "test.xlsx", "rows": 100}'
```
