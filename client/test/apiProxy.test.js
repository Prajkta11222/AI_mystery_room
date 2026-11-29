import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/index.js';

function createResponse() {
  return {
    statusCode: null,
    headers: {},
    payload: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    send(payload) { this.payload = payload; return this; },
    json(payload) { this.payload = payload; return this; },
  };
}

test('Vercel API proxy preserves rewritten path, query, cookie, body, and session cookie', async () => {
  const originalFetch = globalThis.fetch;
  const originalOrigin = process.env.API_ORIGIN;
  process.env.API_ORIGIN = 'https://api.example.com';
  let upstreamRequest;
  globalThis.fetch = async (url, options) => {
    upstreamRequest = { url: String(url), options };
    return {
      status: 201,
      headers: {
        get: (name) => name === 'content-type' ? 'application/json' : null,
        getSetCookie: () => ['mystery_session=session-token; Path=/; HttpOnly'],
      },
      arrayBuffer: async () => Buffer.from('{"ok":true}'),
    };
  };

  try {
    const response = createResponse();
    await handler({
      method: 'POST',
      url: '/api?path=cases&language=hi',
      query: { path: 'cases' },
      headers: { cookie: 'mystery_session=old', 'content-type': 'application/json' },
      body: { random: true },
    }, response);

    assert.equal(upstreamRequest.url, 'https://api.example.com/api/cases?language=hi');
    assert.equal(upstreamRequest.options.headers.get('cookie'), 'mystery_session=old');
    assert.equal(upstreamRequest.options.body, '{"random":true}');
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.headers['set-cookie'], ['mystery_session=session-token; Path=/; HttpOnly']);
    assert.equal(response.payload.toString(), '{"ok":true}');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOrigin === undefined) delete process.env.API_ORIGIN;
    else process.env.API_ORIGIN = originalOrigin;
  }
});

test('Vercel API proxy returns a bounded error when the backend cannot be reached', async () => {
  const originalFetch = globalThis.fetch;
  const originalOrigin = process.env.API_ORIGIN;
  process.env.API_ORIGIN = 'https://api.example.com';
  globalThis.fetch = async () => { throw new Error('upstream unavailable'); };

  try {
    const response = createResponse();
    await handler({ method: 'GET', url: '/api?path=health', query: { path: 'health' }, headers: {} }, response);

    assert.equal(response.statusCode, 502);
    assert.deepEqual(response.payload, {
      error: {
        code: 'BACKEND_UNAVAILABLE',
        message: 'The backend server is temporarily unavailable.',
      },
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOrigin === undefined) delete process.env.API_ORIGIN;
    else process.env.API_ORIGIN = originalOrigin;
  }
});
