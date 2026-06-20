# Cloudflare Pages debug checklist (yttomp4.com)

## 1) Confirm BACKEND_URL secret
Cloudflare Pages → **Settings** → **Environment variables**:
- Key: `BACKEND_URL`
- Value: `https://technoveer-vps01.hf.space` (NO trailing slash)

Redeploy after saving.

## 2) Confirm backend endpoints from your local machine
Run (PowerShell) from your PC:

### Health
`curl https://technoveer-vps01.hf.space/health`

Expected:
- JSON like `{ "ok": true, ... }`

### Create conversion job
`$body='{"url":"https://www.youtube.com/watch?v=dQw4w9WgXcQ"}'; curl -Method POST https://technoveer-vps01.hf.space/api/convert -H 'Content-Type: application/json' -Body $body`

Expected: `{"status":"ok","jobId":"..."}`

### Poll job
`curl https://technoveer-vps01.hf.space/api/convert/<jobId>`

Expected: eventually `{"status":"ready", ...}`

### Download file
`curl -I https://technoveer-vps01.hf.space/api/convert/<jobId>/file`

Expected: `Content-Type: audio/mpeg`

## 3) Browser-side verification
In your browser DevTools → Network:
- `POST /api/convert` returns 200
- `GET /api/convert/<jobId>` eventually returns JSON with `status: "ready"`
- Then `GET /api/convert/<jobId>/file` should be downloadable.

If `ready` never arrives, backend is either failing or polling endpoint differs.

## 4) Worker behavior
Your Cloudflare Pages worker is `public/_worker.js` and proxies any request starting with `/api/` to:
- `${BACKEND_URL}${url.pathname}${url.search}`

So the backend base URL MUST expose exactly:
- `/api/convert` (POST)
- `/api/convert/:jobId` (GET)
- `/api/convert/:jobId/file` (GET)

