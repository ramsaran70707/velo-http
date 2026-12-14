'use strict';

const { HttpError } = require('./context');

/** Logs `METHOD /path STATUS 12.3ms`. Shows the onion model: code after next(). */
function logger({ log = console.log } = {}) {
  return async (ctx, next) => {
    const start = process.hrtime.bigint();
    try {
      await next();
    } finally {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      log(`${ctx.method} ${ctx.path} ${ctx.statusCode} ${ms.toFixed(1)}ms`);
    }
  };
}

/** Adds an X-Response-Time header. */
function responseTime() {
  return async (ctx, next) => {
    const start = process.hrtime.bigint();
    await next();
    ctx.set('X-Response-Time', `${(Number(process.hrtime.bigint() - start) / 1e6).toFixed(2)}ms`);
  };
}

/** CORS with preflight handling. */
function cors({ origin = '*', methods = 'GET,POST,PUT,PATCH,DELETE', headers = 'Content-Type,Authorization' } = {}) {
  return async (ctx, next) => {
    ctx.set('Access-Control-Allow-Origin', origin);
    if (ctx.method === 'OPTIONS' && ctx.get('access-control-request-method')) {
      ctx.set('Access-Control-Allow-Methods', methods);
      ctx.set('Access-Control-Allow-Headers', headers);
      ctx.status(204);
      return;
    }
    await next();
  };
}

/**
 * Token-bucket rate limiter, keyed by client IP by default.
 * Each key gets `capacity` tokens that refill at `refillPerSec`.
 */
function rateLimit({ capacity = 60, refillPerSec = 1, key = (ctx) => ctx.req.socket.remoteAddress, now = Date.now } = {}) {
  const buckets = new Map();
  return async (ctx, next) => {
    const id = key(ctx);
    const t = now();
    let b = buckets.get(id);
    if (!b) {
      b = { tokens: capacity, last: t };
      buckets.set(id, b);
    }
    b.tokens = Math.min(capacity, b.tokens + ((t - b.last) / 1000) * refillPerSec);
    b.last = t;
    ctx.set('X-RateLimit-Limit', String(capacity));
    if (b.tokens < 1) {
      const retry = Math.ceil((1 - b.tokens) / refillPerSec);
      ctx.set('Retry-After', String(retry));
      ctx.set('X-RateLimit-Remaining', '0');
      throw new HttpError(429, 'Too Many Requests');
    }
    b.tokens -= 1;
    ctx.set('X-RateLimit-Remaining', String(Math.floor(b.tokens)));
    await next();
  };
}

/**
 * Validates `await ctx.body()` against a tiny schema:
 *   { name: 'string', age: 'number?', tags: 'array' }
 * The parsed body is stored on ctx.state.body.
 */
function validate(schema) {
  return async (ctx, next) => {
    const body = await ctx.body();
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new HttpError(400, 'Body must be a JSON object');
    }
    const errors = [];
    for (const [field, rule] of Object.entries(schema)) {
      const optional = rule.endsWith('?');
      const type = optional ? rule.slice(0, -1) : rule;
      const value = body[field];
      if (value === undefined) {
        if (!optional) errors.push(`${field} is required`);
        continue;
      }
      const actual = Array.isArray(value) ? 'array' : typeof value;
      if (actual !== type) errors.push(`${field} must be ${type}`);
    }
    if (errors.length) {
      const err = new HttpError(422, errors.join('; '));
      err.details = errors;
      throw err;
    }
    ctx.state.body = body;
    await next();
  };
}

module.exports = { logger, responseTime, cors, rateLimit, validate };
