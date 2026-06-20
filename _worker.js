export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Proxy /api/* to the conversion backend (Node.js + yt-dlp + ffmpeg).
    // The backend URL is stored as a Cloudflare secret/env var named BACKEND_URL.
    // e.g. wrangler pages secret put BACKEND_URL  ->  https://your-backend.onrender.com
    if (url.pathname.startsWith('/api/')) {
      const backendBase = (env && env.BACKEND_URL ? env.BACKEND_URL : '').replace(/\/$/, '');
      if (!backendBase) {
        return new Response(
          JSON.stringify({
            status: 'error',
            message:
              'Backend is not configured. Set the BACKEND_URL secret in Cloudflare Pages (Project → Settings → Environment variables).'
          }),
          {
            status: 502,
            headers: { 'content-type': 'application/json; charset=utf-8' }
          }
        );
      }

      // Build the target URL preserving path + query string.
      const target = backendBase + url.pathname + url.search;

      // Allowed methods for our API.
      const method = request.method;
      if (!['GET', 'POST', 'HEAD', 'OPTIONS'].includes(method)) {
        return new Response(JSON.stringify({ status: 'error', message: 'Method not allowed' }), {
          status: 405,
          headers: { 'content-type': 'application/json; charset=utf-8' }
        });
      }

      // Forward the request to the backend.
      const proxyHeaders = new Headers(request.headers);
      proxyHeaders.set('Accept', 'application/json, audio/mpeg;q=0.9, */*;q=0.8');
      // Let the backend see the original client IP for rate limiting.
      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '';
      if (clientIp) proxyHeaders.set('X-Forwarded-For', clientIp);

      const init = {
        method,
        headers: proxyHeaders,
        redirect: 'manual'
      };

      // Forward body for POST.
      if (method === 'POST') {
        try {
          init.body = await request.text();
        } catch (_) {
          init.body = null;
        }
      }

      try {
        const upstream = await fetch(target, init);

        // Pass the response back, copying relevant headers.
        const respHeaders = new Headers();
        const passthrough = [
          'content-type',
          'content-length',
          'content-disposition',
          'cache-control',
          'etag',
          'last-modified',
          'accept-ranges'
        ];
        for (const h of passthrough) {
          const v = upstream.headers.get(h);
          if (v) respHeaders.set(h, v);
        }
        // CORS: allow the Pages origin (same-origin) and any configured origin.
        respHeaders.set('Access-Control-Allow-Origin', '*');
        respHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        respHeaders.set('Access-Control-Allow-Headers', 'Content-Type');

        // Handle preflight quickly.
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: respHeaders });
        }

        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: respHeaders
        });
      } catch (err) {
        return new Response(
          JSON.stringify({
            status: 'error',
            message: 'Backend unreachable: ' + (err && err.message ? err.message : String(err))
          }),
          {
            status: 502,
            headers: { 'content-type': 'application/json; charset=utf-8' }
          }
        );
      }
    }

    // Serve the Pages static site content for all non-API routes.
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    // Fallback: if ASSETS binding isn't present, return 404.
    return new Response('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' }
    });
  }
};