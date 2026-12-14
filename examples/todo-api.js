'use strict';

// A small in-memory REST API built with Velo.
// Run: node examples/todo-api.js   then   curl localhost:3000/api/todos

const velo = require('../src');

const todos = new Map();
let nextId = 1;

const api = velo();

api.get('/todos', (ctx) => {
  let list = [...todos.values()];
  if (ctx.query.done !== undefined) list = list.filter((t) => String(t.done) === ctx.query.done);
  ctx.json(list);
});

api.get('/todos/:id', (ctx) => {
  const todo = todos.get(Number(ctx.params.id));
  if (!todo) ctx.throw(404, 'Todo not found');
  ctx.json(todo);
});

api.post('/todos', velo.validate({ title: 'string', done: 'boolean?' }), (ctx) => {
  const todo = { id: nextId++, title: ctx.state.body.title, done: ctx.state.body.done ?? false };
  todos.set(todo.id, todo);
  ctx.status(201).set('Location', `/api/todos/${todo.id}`).json(todo);
});

api.patch('/todos/:id', async (ctx) => {
  const todo = todos.get(Number(ctx.params.id));
  if (!todo) ctx.throw(404, 'Todo not found');
  const { title, done } = await ctx.body();
  if (title !== undefined) todo.title = String(title);
  if (done !== undefined) todo.done = Boolean(done);
  ctx.json(todo);
});

api.delete('/todos/:id', (ctx) => {
  if (!todos.delete(Number(ctx.params.id))) ctx.throw(404, 'Todo not found');
  ctx.status(204);
});

const app = velo();
app.use(velo.logger());
app.use(velo.responseTime());
app.use(velo.cors());
app.use(velo.rateLimit({ capacity: 100, refillPerSec: 10 }));
app.use('/api', api);
app.get('/', (ctx) => ctx.html('<h1>Velo Todo API</h1><p>Try <code>GET /api/todos</code></p>'));

const port = Number(process.env.PORT) || 3000;
app.listen(port, '127.0.0.1', () => console.log(`Listening on http://127.0.0.1:${port}`));
