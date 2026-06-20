# Deployment Guide — yttomp4.com

This project uses a **split architecture** because Cloudflare Pages/Workers cannot run native binaries (`yt-dlp` + `ffmpeg`):

```
┌─────────────────────┐        ┌──────────────────────────────┐
│  Cloudflare Pages   │  /api  │  Backend (Node + yt-dlp +    │
│  (static frontend   │ ──────>│  ffmpeg) on Render/Railway/  │
│   + _worker.js)     │ <──────│  Fly.io/VPS                  │
└─────────────────────┘  mp3   └──────────────────────────────┘
```

- **Frontend** → static HTML/CSS/JS + a Cloudflare Worker (`_worker.js`) that proxies `/api/*` to the backend. Deployed to **Cloudflare Pages**.
- **Backend** → Node.js + Express + `yt-dlp` + `ffmpeg`. Converts YouTube → MP3. Deployed to any container host (**Render**, Railway, Fly.io, or a VPS).

---

## Part 1 — Deploy the Backend

The backend lives in `backend/`. It's a Docker container with Node.js, `yt-dlp`, and `ffmpeg` pre-installed.

### Option A: Render (recommended, free tier available)

1. Push this repo to GitHub/GitLab.
2. Go to <https://render.com> → **New +** → **Blueprint**.
3. Select your repo. Render will detect `backend/render.yaml`.
4. Click **Apply**. Render builds the Docker image and deploys.
5. Once live, copy the service URL, e.g. `https://yttomp4-backend.onrender.com`.

### Option B: Railway

1. Go to <https://railway.app> → **New Project** → **Deploy from GitHub repo**.
2. Select the `backend/` folder as the root.
3. Railway auto-detects the `Dockerfile`.
4. Add env var `PORT=3001` (or let Railway inject it).
5. Copy the generated public URL.

### Option C: Fly.io

```bash
cd backend
fly launch --no-deploy
fly deploy
```

### Option D: Any VPS with Docker

```bash
cd backend
docker build -t yttomp4-backend .
docker run -d -p 3001:3001 --name yttomp4-backend --restart unless-stopped yttomp4-backend
```

### Verify the backend

```bash
curl https://your-backend-url/health
# → {"ok":true,"runningCount":0}
```

---

## Part 2 — Deploy the Frontend to Cloudflare Pages

### Via Wrangler CLI

1. Install Wrangler (if not already):
   ```bash
   npm install -g wrangler
   ```

2. Log in:
   ```bash
   wrangler login
   ```

3. Deploy:
   ```bash
   wrangler pages deploy ./public --project-name yttomp4-pages
   ```

### Via Cloudflare Dashboard (Git integration)

1. Go to <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select your repo.
3. **Build settings:**
   - Framework preset: `None`
   - Build command: *(leave empty)*
   - Build output directory: `public`
4. **Save and Deploy.**

---

## Part 3 — Connect Frontend to Backend (CRITICAL)

The Cloudflare Worker (`_worker.js`) proxies `/api/*` to the backend using the `BACKEND_URL` environment variable.

### Set the `BACKEND_URL` secret

**Via Wrangler CLI:**
```bash
wrangler pages secret put BACKEND_URL --project-name yttomp4-pages
# When prompted, paste your backend URL, e.g.:
# https://yttomp4-backend.onrender.com
```

**Via Cloudflare Dashboard:**
1. Go to **Workers & Pages** → your `yttomp4-pages` project.
2. **Settings** → **Environment variables** → **Add**.
3. Key: `BACKEND_URL`
4. Value: `https://your-backend-url.onrender.com`
5. **Save** and **redeploy** the Pages project.

---

## Part 4 — Test the Full Flow

1. Visit your Cloudflare Pages URL (e.g. `https://yttomp4.pages.dev`).
2. Paste a YouTube URL and click **Convert**.
3. The progress bar should advance as the backend downloads + converts.
4. Click **Download MP3** to save the file.

### Local development

**Backend:**
```bash
cd backend
npm install
# Set these to match your local install:
#   YTDLP_LOCATION=yt-dlp  (or "python -m yt_dlp")
#   FFMPEG_LOCATION=ffmpeg (or full path)
npm start
# → http://localhost:3001
```

**Frontend:**
Serve the `public/` folder with any static server, and set `window.BACKEND_BASE_URL` in the HTML or rely on the Worker proxy:
```bash
npx serve public
```

---

## Environment Variables (Backend)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | HTTP port |
| `YTDLP_LOCATION` | `yt-dlp` | yt-dlp command (or `python -m yt_dlp`) |
| `FFMPEG_LOCATION` | `ffmpeg` | ffmpeg binary path |
| `WORKDIR` | `./jobs` | Temp working directory |
| `MAX_CONCURRENT` | `2` | Max simultaneous conversions |
| `MAX_DURATION_SEC` | `7200` | Reject videos longer than this (seconds) |
| `JOB_TTL_MS` | `7200000` | How long to keep job files (ms) |
| `AUDIO_QUALITY` | `0` | ffmpeg audio quality (0 = best VBR) |
| `RATE_LIMIT_MAX` | `10` | Max requests per IP per minute |

## Environment Variables (Cloudflare Pages)

| Variable | Description |
|---|---|
| `BACKEND_URL` | Full URL of the backend service (no trailing slash) |

---

## Architecture Notes

- **Why split?** Cloudflare Workers run in V8 isolates — they cannot spawn processes or run native binaries like `ffmpeg`. The conversion must happen on a traditional Linux container.
- **The Worker proxy** keeps the frontend same-origin (`/api/*`), avoiding CORS issues and hiding the backend URL from users.
- **Rate limiting** runs on the backend (per-IP) to prevent abuse.
- **Job files** are stored in-memory + on disk temporarily, auto-cleaned after 2 hours.