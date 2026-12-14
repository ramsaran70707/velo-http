'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Router } = require('../src/router');

const h = (name) => [() => name];

test('static routes beat params', () => {
  const r = new Router();
  r.add('GET', '/users/:id', h('param'));
  r.add('GET', '/users/me', h('static'));
  assert.equal(r.find('GET', '/users/me').handlers[0](), 'static');
  const m = r.find('GET', '/users/42');
  assert.equal(m.handlers[0](), 'param');
  assert.deepEqual(m.params, { id: '42' });
});

test('multiple params and URL decoding', () => {
  const r = new Router();
  r.add('GET', '/repos/:owner/:repo/issues/:n', h('x'));
  const m = r.find('GET', '/repos/ada%20l/engine/issues/7');
  assert.deepEqual(m.params, { owner: 'ada l', repo: 'engine', n: '7' });
});

test('backtracks from a dead-end static branch into a param branch', () => {
  const r = new Router();
  r.add('GET', '/a/b/c', h('static'));
  r.add('GET', '/a/:x/d', h('param'));
  const m = r.find('GET', '/a/b/d');
  assert.equal(m.handlers[0](), 'param');
  assert.deepEqual(m.params, { x: 'b' });
});

test('wildcards capture the rest of the path', () => {
  const r = new Router();
  r.add('GET', '/files/*path', h('w'));
  assert.deepEqual(r.find('GET', '/files/a/b/c.txt').params, { path: 'a/b/c.txt' });
  assert.deepEqual(r.find('GET', '/files').params, { path: '' });
});

test('reports allowed methods when method does not match', () => {
  const r = new Router();
  r.add('GET', '/x', h('g'));
  r.add('POST', '/x', h('p'));
  const m = r.find('DELETE', '/x');
  assert.equal(m.handlers, null);
  assert.deepEqual(m.allowed.sort(), ['GET', 'POST']);
});

test('HEAD falls back to GET; trailing slashes are ignored', () => {
  const r = new Router();
  r.add('GET', '/health', h('ok'));
  assert.ok(r.find('HEAD', '/health/').handlers);
});

test('conflicting param names throw', () => {
  const r = new Router();
  r.add('GET', '/u/:id', h('a'));
  assert.throws(() => r.add('GET', '/u/:name/x', h('b')), /Conflicting/);
});
