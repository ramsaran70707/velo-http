# Velo

A tiny, **zero-dependency** web framework for Node.js, built from scratch on `node:http`. It has a trie-based router, Koa-style async "onion" middleware, mountable sub-apps, and the built-in middleware you need for a real API.

```js
const velo = require('velo-http');

const app = velo();
app.use(velo.logger());
app.use(velo.cors());

app.get('/users/:id', (ctx) => {
  ctx.json({ id: ctx.params.id, expand: ctx.query.expand });
});

app.post('/users', velo.validate({ name: 'string', age: 'number?' }), (ctx) => {
  ctx.status(201).json(ctx.state.body);
});

app.listen(3000);
```

## Features

| | |
|---|---|
| **Trie router** | O(segments) lookup with static, `:param` and `*wildcard` segments. Static routes win over params, and the matcher backtracks when a static branch dead-ends. |
| **Onion middleware** | `async (ctx, next) => { before; await next(); after; }`, with protection against `next()` being called twice |
| **Route-level middleware** | `app.get('/admin', auth, handler)` |
| **Sub-apps** | `app.use('/api/v1', apiApp)` mounts routes with their own middleware |
| **Correct HTTP semantics** | 404 vs **405 with an `Allow` header**, HEAD falls back to GET, 204 for empty bodies |
| **Body parsing** | JSON and urlencoded, with a configurable **size limit (413)** enforced while streaming, and 400 on malformed JSON |
| **Safe errors** | `ctx.throw(404, 'msg')`; 5xx messages are hidden from clients; custom handler via `app.error()` |
| **Built-in middleware** | `logger`, `responseTime`, `cors` (with preflight), token-bucket `rateLimit` (429 + `Retry-After`), schema `validate` (422 with details) |

## Context API

```js
ctx.params / ctx.query / ctx.path / ctx.method / ctx.state
ctx.get('header')                    // read a request header
await ctx.body()                     // parsed request body
ctx.status(201).set('X-Foo', 'bar')  // chainable
ctx.json(obj) | ctx.text(str) | ctx.html(str) | ctx.redirect(url)
ctx.throw(status, message)
```

Responses are buffered on the context and written once at the end, so "after" middleware (timers, CORS, logging) can still change headers after the handler has run.

## Example app

`examples/todo-api.js` is a complete CRUD API with validation, rate limiting and CORS:

```bash
npm run example
curl -X POST localhost:3000/api/todos -H 'content-type: application/json' -d '{"title":"ship it"}'
curl localhost:3000/api/todos?done=false
```

## Tests

```bash
npm test
```

This uses Node's built-in `node:test` runner, so there's nothing to install. The tests cover router edge cases (precedence, backtracking, decoding, wildcards) and end-to-end HTTP tests against a real server for every feature above.

## Design notes

- **Why a trie?** A list of regexes is O(routes) per request. A trie makes matching cost depend only on path depth, and it makes conflicts (like `/:id` vs `/:name`) detectable when routes are registered.
- **Why buffer responses?** Writing directly to `res` makes middleware ordering fragile, because headers can't be set after the first byte is sent. Buffering trades streaming for predictability, which is the right default for JSON APIs.

## License

MIT
