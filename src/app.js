'use strict';

const http = require('node:http');
const { Router } = require('./router');
const { Context, HttpError } = require('./context');

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/**
 * Compose middleware into a single function using the "onion" model:
 * each middleware can run code before and after `await next()`.
 */
function compose(fns) {
  return function run(ctx, final) {
    let last = -1;
    const dispatch = (i) => {
      if (i <= last) return Promise.reject(new Error('next() called multiple times'));
      last = i;
      const fn = i === fns.length ? final : fns[i];
      if (!fn) return Promise.resolve();
      try {
        return Promise.resolve(fn(ctx, () => dispatch(i + 1)));
      } catch (err) {
        return Promise.reject(err);
      }
    };
    return dispatch(0);
  };
}

class App {
  constructor(options = {}) {
    this.router = new Router();
    this.middleware = [];
    this.config = { bodyLimit: 1024 * 1024, ...options };
    this.onError = null;
    for (const m of METHODS) {
      this[m.toLowerCase()] = (path, ...handlers) => this.route(m, path, ...handlers);
    }
  }

  use(prefixOrFn, maybeApp) {
    if (typeof prefixOrFn === 'function') {
      this.middleware.push(prefixOrFn);
    } else if (maybeApp instanceof App) {
      this.mount(prefixOrFn, maybeApp);
    } else {
      throw new TypeError('use() expects a middleware function or (prefix, app)');
    }
    return this;
  }

  all(path, ...handlers) {
    return this.route('ALL', path, ...handlers);
  }

  route(method, path, ...handlers) {
    if (!handlers.length) throw new TypeError(`No handler for ${method} ${path}`);
    this.router.add(method, path, handlers);
    return this;
  }

  /** Mount a sub-app under a prefix; its middleware runs only for its routes. */
  mount(prefix, sub) {
    const clean = prefix.replace(/\/+$/, '');
    const collect = (node, path) => {
      for (const [method, handlers] of node.handlers) {
        this.route(method, clean + (path || '/'), ...sub.middleware, ...handlers);
      }
      for (const [seg, child] of node.static) collect(child, `${path}/${seg}`);
      if (node.param) collect(node.param.node, `${path}/:${node.param.name}`);
      if (node.wildcard) {
        for (const [method, handlers] of node.wildcard.handlers) {
          this.route(method, `${clean}${path}/*${node.wildcard.name}`, ...sub.middleware, ...handlers);
        }
      }
    };
    collect(sub.router.root, '');
    return this;
  }

  error(fn) {
    this.onError = fn;
    return this;
  }

  handler() {
    const runGlobal = compose(this.middleware);
    return async (req, res) => {
      const ctx = new Context(req, res, this.config);
      try {
        await runGlobal(ctx, async () => {
          const { handlers, params, allowed } = this.router.find(req.method, ctx.path);
          if (!handlers) {
            if (allowed.length) {
              ctx.set('Allow', allowed.filter((m) => m !== 'ALL').join(', '));
              throw new HttpError(405, 'Method Not Allowed');
            }
            throw new HttpError(404, `Cannot ${req.method} ${ctx.path}`);
          }
          ctx.params = params;
          await compose(handlers)(ctx);
        });
      } catch (err) {
        await this._handleError(ctx, err);
      }
      ctx.flush();
    };
  }

  async _handleError(ctx, err) {
    if (this.onError) {
      try {
        await this.onError(err, ctx);
        return;
      } catch (e) {
        err = e;
      }
    }
    const status = err.status || 500;
    if (status >= 500 && process.env.NODE_ENV !== 'test') console.error(err);
    const payload = { error: status >= 500 && !err.expose ? 'Internal Server Error' : err.message };
    if (err.details) payload.details = err.details;
    ctx.status(status).json(payload);
  }

  listen(port, host, cb) {
    const server = http.createServer(this.handler());
    return server.listen(port, host, cb);
  }
}

module.exports = { App, compose };
