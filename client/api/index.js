function getApiOrigin() {
  const value = process.env.API_ORIGIN;
  if (!value) throw new Error('API_ORIGIN is required for the Vercel API proxy.');

  let origin;
  try {
    origin = new URL(value);
  } catch {
    throw new Error('API_ORIGIN must be a valid HTTPS origin.');
  }
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('API_ORIGIN must be an HTTPS origin without credentials, path, query, or fragment.');
  }
  return origin.origin;
}

function copyRequestHeaders(request) {
  const headers = new Headers();
  for (const name of ['accept', 'content-type', 'cookie', 'origin', 'user-agent', 'x-idempotency-key']) {
    const value = request.headers[name];
    if (value) headers.set(name, value);
  }
  return headers;
}

export const config = {
  maxDuration: 60,
};

export default async function handler(request, response) {
  try {
    const origin = getApiOrigin();
    let subPath = '';
    if (Array.isArray(request.query?.path)) {
      subPath = request.query.path.join('/');
    } else if (typeof request.query?.path === 'string') {
      subPath = request.query.path;
    } else if (request.url) {
      subPath = new URL(request.url, 'http://localhost').pathname.replace(/^\/api\/?/, '');
    }
    const targetUrl = new URL(`/api/${subPath.replace(/^\//, '')}`, origin);
    if (request.url) {
      const requestUrl = new URL(request.url, 'http://localhost');
      const search = new URLSearchParams(requestUrl.search);
      search.delete('path');
      targetUrl.search = search.toString();
    }
    const method = request.method || 'GET';
    const body = method === 'GET' || method === 'HEAD'
      ? undefined
      : Buffer.isBuffer(request.body)
        ? request.body
        : typeof request.body === 'string'
          ? request.body
          : JSON.stringify(request.body);

    const upstream = await fetch(targetUrl, {
      method,
      headers: copyRequestHeaders(request),
      body,
    });

    response.status(upstream.status);
    for (const name of ['cache-control', 'content-type', 'etag', 'vary']) {
      const value = upstream.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    const setCookies = typeof upstream.headers.getSetCookie === 'function'
      ? upstream.headers.getSetCookie()
      : upstream.headers.get('set-cookie') ? [upstream.headers.get('set-cookie')] : [];
    if (setCookies.length) response.setHeader('set-cookie', setCookies);

    const payload = Buffer.from(await upstream.arrayBuffer());
    response.send(payload);
  } catch (error) {
    response.status(502).setHeader('Content-Type', 'application/json').json({
      error: {
        code: 'BACKEND_UNAVAILABLE',
        message: 'The backend server is temporarily unavailable.',
      },
    });
  }
}
