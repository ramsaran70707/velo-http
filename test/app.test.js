'use strict';

process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const velo = require('../src');

async function serve(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

test('routes, params, query and JSON responses', async () => {
  const app = velo();
  app.get('/hello/:name', (ctx) => ctx.json({ hi: ctx.params.name, loud: ctx.query.loud === '1' }));
  await serve(app, async (base) => {
    const res = await fetch(`${base}/hello/ada?loud=1`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { hi: 'ada', loud: true });
  });
});

test('middleware runs in onion order', async () => {
  const order = [];
  const app = velo();
  app.use(async (ctx, next) => { order.push('a-in'); await next(); order.push('a-out'); });
  app.use(async (ctx, next) => { order.push('b-in'); await next(); order.push('b-out'); });
  app.get('/', (ctx) => { order.push('handler'); ctx.text('ok'); });
  await serve(app, async (base) => {
    await fetch(base);
  });
  assert.deepEqual(order, ['a-in', 'b-in', 'handler', 'b-out', 'a-out']);
});

test('route-level middleware chains', async () => {
  const auth = async (ctx, next) => {
    if (ctx.get('authorization') !== 'Bearer secret') ctx.throw(401, 'Unauthorized');
    ctx.state.user = 'ada';
    await next();
  };
  const app = velo();
  app.get('/me', auth, (ctx) => ctx.json({ user: ctx.state.user }));
  await serve(app, async (base) => {
    assert.equal((await fetch(`${base}/me`)).status, 401);
    const ok = await fetch(`${base}/me`, { headers: { Authorization: 'Bearer secret' } });
    assert.deepEqual(await ok.json(), { user: 'ada' });
  });
});

test('404, 405 with Allow header, and hidden 500 messages', async () => {
  const app = velo();
  app.get('/x', (ctx) => ctx.text('x'));
  app.get('/boom', () => { throw new Error('secret db password in stack'); });
  await serve(app, async (base) => {
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    const r405 = await fetch(`${base}/x`, { method: 'DELETE' });
    assert.equal(r405.status, 405);
    assert.equal(r405.headers.get('allow'), 'GET');
    const r500 = await fetch(`${base}/boom`);
    assert.equal(r500.status, 500);
    assert.deepEqual(await r500.json(), { error: 'Internal Server Error' });
  });
});

test('JSON body parsing, invalid JSON and size limit', async () => {
  const app = velo({ bodyLimit: 100 });
  app.post('/echo', async (ctx) => ctx.status(201).json(await ctx.body()));
  await serve(app, async (base) => {
    const post = (body) => fetch(`${base}/echo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    const ok = await post(JSON.stringify({ a: 1 }));
    assert.equal(ok.status, 201);
    assert.deepEqual(await ok.json(), { a: 1 });
    assert.equal((await post('{bad')).status, 400);
    assert.equal((await post(JSON.stringify({ big: 'x'.repeat(500) }))).status, 413);
  });
});

test('validate middleware returns 422 with details', async () => {
  const app = velo();
  app.post('/users', velo.validate({ name: 'string', age: 'number?' }), (ctx) => ctx.status(201).json(ctx.state.body));
  await serve(app, async (base) => {
    const res = await fetch(`${base}/users`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ age: 'old' }),
    });
    assert.equal(res.status, 422);
    assert.deepEqual((await res.json()).details, ['name is required', 'age must be number']);
  });
});

test('rate limiter returns 429 with Retry-After', async () => {
  let now = 0;
  const app = velo();
  app.use(velo.rateLimit({ capacity: 2, refillPerSec: 1, now: () => now }));
  app.get('/', (ctx) => ctx.text('ok'));
  await serve(app, async (base) => {
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await fetch(base)).status, 200);
    const limited = await fetch(base);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '1');
    now += 1000; // one token refills
    assert.equal((await fetch(base)).status, 200);
  });
});

test('sub-apps mount under a prefix with their own middleware', async () => {
  const api = velo();
  api.use(async (ctx, next) => { ctx.set('X-Api', 'v1'); await next(); });
  api.get('/items/:id', (ctx) => ctx.json({ id: ctx.params.id }));
  const app = velo();
  app.use('/api/v1', api);
  app.get('/', (ctx) => ctx.text('home'));
  await serve(app, async (base) => {
    const res = await fetch(`${base}/api/v1/items/9`);
    assert.deepEqual(await res.json(), { id: '9' });
    assert.equal(res.headers.get('x-api'), 'v1');
    assert.equal((await fetch(base)).headers.get('x-api'), null);
  });
});

test('CORS preflight and custom error handler', async () => {
  const app = velo();
  app.use(velo.cors({ origin: 'https://example.com' }));
  app.error((err, ctx) => ctx.status(err.status || 500).json({ oops: err.message }));
  app.get('/teapot', (ctx) => ctx.throw(418, "I'm a teapot"));
  await serve(app, async (base) => {
    const pre = await fetch(`${base}/teapot`, {
      method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'GET', Origin: 'https://example.com' },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://example.com');
    const res = await fetch(`${base}/teapot`);
    assert.equal(res.status, 418);
    assert.deepEqual(await res.json(), { oops: "I'm a teapot" });
  });
});

test('compose rejects next() called twice', async () => {
  const run = velo.compose([async (ctx, next) => { await next(); await next(); }]);
  await assert.rejects(run({}), /multiple times/);
});
