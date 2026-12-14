'use strict';

/**
 * Trie-based router. Each path segment is a node; children are split into
 * static segments (exact match, checked first), one `:param` child, and one
 * `*wildcard` child. Lookup is O(number of segments), independent of the
 * number of routes registered.
 */
class Node {
  constructor() {
    this.static = new Map();
    this.param = null;      // { name, node }
    this.wildcard = null;   // { name, handlers }
    this.handlers = new Map(); // METHOD -> handler[]
  }
}

function split(path) {
  return path.split('/').filter(Boolean);
}

class Router {
  constructor() {
    this.root = new Node();
  }

  add(method, path, handlers) {
    let node = this.root;
    for (const seg of split(path)) {
      if (seg.startsWith('*')) {
        node.wildcard = node.wildcard || { name: seg.slice(1) || 'wildcard', handlers: new Map() };
        node.wildcard.handlers.set(method, handlers);
        return;
      }
      if (seg.startsWith(':')) {
        const name = seg.slice(1);
        if (node.param && node.param.name !== name) {
          throw new Error(`Conflicting param names ':${node.param.name}' and ':${name}' at ${path}`);
        }
        node.param = node.param || { name, node: new Node() };
        node = node.param.node;
      } else {
        if (!node.static.has(seg)) node.static.set(seg, new Node());
        node = node.static.get(seg);
      }
    }
    node.handlers.set(method, handlers);
  }

  /**
   * @returns {{handlers: Function[]|null, params: object, allowed: string[]}}
   *   `allowed` lists methods registered at the matched path (for 405s).
   */
  find(method, path) {
    const segs = split(path);
    const params = {};
    const match = this._walk(this.root, segs, 0, params);
    if (!match) return { handlers: null, params: {}, allowed: [] };
    const handlers = match.get(method) || (method === 'HEAD' ? match.get('GET') : null) || match.get('ALL');
    return { handlers: handlers || null, params, allowed: [...match.keys()] };
  }

  _walk(node, segs, i, params) {
    if (i === segs.length) {
      if (node.handlers.size) return node.handlers;
      if (node.wildcard) { params[node.wildcard.name] = ''; return node.wildcard.handlers; }
      return null;
    }
    const seg = segs[i];
    const child = node.static.get(seg);
    if (child) {
      const found = this._walk(child, segs, i + 1, params);
      if (found) return found;
    }
    if (node.param) {
      let value;
      try { value = decodeURIComponent(seg); } catch { value = seg; }
      params[node.param.name] = value;
      const found = this._walk(node.param.node, segs, i + 1, params);
      if (found) return found;
      delete params[node.param.name]; // backtrack
    }
    if (node.wildcard) {
      params[node.wildcard.name] = segs.slice(i).join('/');
      return node.wildcard.handlers;
    }
    return null;
  }
}

module.exports = { Router };
