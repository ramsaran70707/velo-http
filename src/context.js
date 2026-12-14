'use strict';

class HttpError extends Error {
  constructor(status, message, { expose = status < 500 } = {}) {
    super(message);
    this.status = status;
    this.expose = expose;
  }
}

/**
 * Per-request context wrapping Node's req/res. Responses are buffered on the
 * context and written once in `flush()`, so middleware that runs after the
 * handler (e.g. a timer or CORS) can still change headers.
 */
class Context {
  constructor(req, res, config) {
    this.req = req;
    this.res = res;
    this.config = config;
    const url = new URL(req.url, 'http://localhost');
    this.path = url.pathname;
    this.query = Object.fromEntries(url.searchParams);
    this.params = {};
    this.state = {};
    this._status = 200;
    this._headers = {};
    this._body = undefined;
    this._bodyPromise = null;
  }

  get method() {
    return this.req.method;
  }

  get(header) {
    return this.req.headers[header.toLowerCase()];
  }

  set(header, value) {
    this._headers[header.toLowerCase()] = value;
    return this;
  }

  status(code) {
    this._status = code;
    return this;
  }

  get statusCode() {
    return this._status;
  }

  json(data) {
    this.set('Content-Type', 'application/json; charset=utf-8');
    this._body = JSON.stringify(data);
    return this;
  }

  text(str) {
    this.set('Content-Type', 'text/plain; charset=utf-8');
    this._body = String(str);
    return this;
  }

  html(str) {
    this.set('Content-Type', 'text/html; charset=utf-8');
    this._body = String(str);
    return this;
  }

  redirect(location, code = 302) {
    this.status(code).set('Location', location);
    this._body = '';
    return this;
  }

  throw(status, message) {
    throw new HttpError(status, message);
  }

  /** Read the raw body once, enforcing the configured size limit. */
  rawBody() {
    if (!this._bodyPromise) {
      const limit = this.config.bodyLimit;
      this._bodyPromise = new Promise((resolve, reject) => {
        const declared = Number(this.get('content-length'));
        if (declared > limit) return reject(new HttpError(413, 'Payload Too Large'));
        const chunks = [];
        let size = 0;
        this.req.on('data', (chunk) => {
          size += chunk.length;
          if (size > limit) {
            reject(new HttpError(413, 'Payload Too Large'));
            this.req.resume();
            return;
          }
          chunks.push(chunk);
        });
        this.req.on('end', () => resolve(Buffer.concat(chunks)));
        this.req.on('error', reject);
      });
    }
    return this._bodyPromise;
  }

  async body() {
    const raw = await this.rawBody();
    if (!raw.length) return {};
    const type = this.get('content-type') || '';
    if (type.includes('application/json')) {
      try {
        return JSON.parse(raw.toString('utf8'));
      } catch {
        throw new HttpError(400, 'Invalid JSON body');
      }
    }
    if (type.includes('application/x-www-form-urlencoded')) {
      return Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
    }
    return raw.toString('utf8');
  }

  flush() {
    const { res } = this;
    if (res.writableEnded) return;
    let body = this._body;
    if (body === undefined) {
      body = '';
      if (this._status === 200) this._status = 204; // handler set nothing
    }
    for (const [k, v] of Object.entries(this._headers)) res.setHeader(k, v);
    if (this._status !== 204 && this._status !== 304) {
      res.setHeader('Content-Length', Buffer.byteLength(body));
    }
    res.statusCode = this._status;
    res.end(this.req.method === 'HEAD' || this._status === 204 ? undefined : body);
  }
}

module.exports = { Context, HttpError };
