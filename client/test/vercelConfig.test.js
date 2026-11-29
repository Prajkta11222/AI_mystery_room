import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVercelConfig } from '../vercel-config.js';
import viteConfig from '../vite.config.js';

test('Vercel config proxies API requests through the site origin and supports SPA routes', () => {
  const config = createVercelConfig('https://api.example.com');
  assert.deepEqual(config.rewrites, [
    { source: '/api/:path*', destination: 'https://api.example.com/api/:path*' },
    { source: '/(.*)', destination: '/index.html' },
  ]);
  assert.ok(config.headers[0].headers.some(({ key }) => key === 'Content-Security-Policy'));
});

test('Vercel config rejects insecure or malformed API origins', () => {
  for (const value of ['', 'not a URL', 'http://api.example.com', 'https://user:secret@api.example.com', 'https://api.example.com/path']) {
    assert.throws(() => createVercelConfig(value), /API_ORIGIN/);
  }
});

test('Vercel sends API paths to the shared function and keeps them out of the SPA rewrite', () => {
  for (const path of ['../vercel.json', '../../vercel.json']) {
    const config = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
    assert.deepEqual(config.rewrites, [
      { source: '/api/:path*', destination: '/api?path=:path*' },
      { source: '/((?!api/).*)', destination: '/index.html' },
    ]);
  }
});

test('CSP meta omits the header-only frame-ancestors directive', () => {
  const plugin = viteConfig.plugins.find(({ name }) => name === 'production-security-policy');
  const html = plugin.transformIndexHtml('<html><head></head></html>', {});
  const metaCsp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(metaCsp);
  assert.doesNotMatch(metaCsp, /frame-ancestors/);

  const headers = {};
  plugin.configurePreviewServer({ middlewares: { use(middleware) {
    middleware({}, { setHeader: (name, value) => { headers[name] = value; } }, () => {});
  } } });
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
});
