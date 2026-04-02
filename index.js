const http = require('http')
const { Pool } = require('pg')

// ── Config ────────────────────────────────────────────────────────────────────
const PORT         = process.env.PORT         || 3001
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET  // shared secret with Next.js app
const DATABASE_URL   = process.env.DATABASE_URL    // Supabase direct connection string

if (!DATABASE_URL) {
  console.error('ERROR: DATABASE_URL environment variable is required')
  process.exit(1)
}

// ── Postgres pool ─────────────────────────────────────────────────────────────
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 2,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
})

pool.on('error', (err) => {
  console.error('Postgres pool error:', err.message)
})

// ── Refresh function ──────────────────────────────────────────────────────────
async function refreshViews() {
  const client = await pool.connect()
  try {
    console.log('[refresh] Starting materialized view refresh...')
    const start = Date.now()

    await client.query('SELECT refresh_materialized_views()')

    const elapsed = Date.now() - start
    console.log(`[refresh] Done in ${elapsed}ms`)
    return { ok: true, elapsed_ms: elapsed }
  } catch (err) {
    console.error('[refresh] Error:', err.message)
    throw err
  } finally {
    client.release()
  }
}

// ── HTTP server ───────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)

  // Health check — Railway uses this to confirm the service is running
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }))
    return
  }

  // Webhook endpoint
  if (req.method === 'POST' && url.pathname === '/webhook/refresh') {

    // Validate secret if set
    if (WEBHOOK_SECRET) {
      const authHeader = req.headers['authorization'] || ''
      const token = authHeader.replace('Bearer ', '')
      if (token !== WEBHOOK_SECRET) {
        console.warn('[webhook] Unauthorized request — invalid secret')
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
    }

    // Read body (optional — we log it for debugging)
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', async () => {
      let payload = {}
      try { payload = JSON.parse(body) } catch {}
      console.log('[webhook] Received refresh trigger:', payload)

      // Respond immediately so the Next.js app isn't blocked waiting
      res.writeHead(202, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ status: 'accepted', message: 'Refresh started' }))

      // Run refresh asynchronously after responding
      try {
        const result = await refreshViews()
        console.log('[webhook] Refresh complete:', result)
      } catch (err) {
        console.error('[webhook] Refresh failed:', err.message)
      }
    })
    return
  }

  // 404 for everything else
  res.writeHead(404, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: 'Not found' }))
})

server.listen(PORT, () => {
  console.log(`[server] mm-refresh-worker listening on port ${PORT}`)
  console.log(`[server] Webhook endpoint: POST /webhook/refresh`)
  console.log(`[server] Health check:     GET  /health`)
  console.log(`[server] Secret auth:      ${WEBHOOK_SECRET ? 'enabled' : 'disabled (set WEBHOOK_SECRET to enable)'}`)
})

// ── Graceful shutdown ─────────────────────────────────────────────────────────
process.on('SIGTERM', async () => {
  console.log('[server] SIGTERM received — shutting down gracefully')
  server.close(async () => {
    await pool.end()
    console.log('[server] Shutdown complete')
    process.exit(0)
  })
})
