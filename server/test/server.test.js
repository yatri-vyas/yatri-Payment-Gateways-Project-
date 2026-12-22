const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
process.env.NODE_ENV = 'test';
process.env.OTP_DELIVERY_MODE = 'console';
const app = require('../src/app');

test('GET /api/health returns ok', async () => {
  const response = await request(app).get('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
});

test('admin endpoints require login and accept configured admin credentials', async () => {
  const blocked = await request(app).get('/api/admin/products');
  assert.equal(blocked.status, 401);

  const login = await request(app).post('/api/admin/auth/login').send({ email: 'admin@croma.local', password: 'Admin@123' });
  assert.equal(login.status, 200);
  assert.equal(typeof login.body.token, 'string');

  const allowed = await request(app).get('/api/admin/products').set('Authorization', `Bearer ${login.body.token}`);
  assert.equal(allowed.status, 200);
  assert.ok(Array.isArray(allowed.body.products));
});

test('customer login recognizes admin credentials and creates an admin session', async () => {
  const login = await request(app).post('/api/auth/login').send({ email: 'admin@croma.local', password: 'Admin@123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.isAdmin, true);
  assert.equal(typeof login.body.token, 'string');
});

test('register creates a pending account that requires OTP verification', async () => {
  const response = await request(app).post('/api/auth/register').send({
    name: 'Test User',
    email: 'otp-test@example.com',
    phone: '9999999999',
    password: 'secret123'
  });

  assert.equal(response.status, 201);
  assert.match(response.body.message, /Registration successful/i);
  assert.equal(response.body.requiresOtp, true);
  assert.equal(typeof response.body.otp, 'undefined');
});

test('registered customers are available through the protected admin directory', async () => {
  const adminLogin = await request(app).post('/api/admin/auth/login').send({ email: 'admin@croma.local', password: 'Admin@123' });
  const response = await request(app)
    .get('/api/admin/users')
    .set('Authorization', `Bearer ${adminLogin.body.token}`);

  assert.equal(response.status, 200);
  assert.ok(response.body.users.some((user) => user.email === 'otp-test@example.com'));
  assert.equal(Object.hasOwn(response.body.users.find((user) => user.email === 'otp-test@example.com'), 'password'), false);
});

test('login is blocked until OTP is verified', async () => {
  const response = await request(app).post('/api/auth/login').send({
    email: 'otp-test@example.com',
    password: 'secret123'
  });

  assert.equal(response.status, 403);
  assert.match(response.body.message, /OTP verification required/i);
});

test('GET /api/products supports category filtering and pagination', async () => {
  const response = await request(app).get('/api/products?category=Audio&sort=price_asc&page=1&limit=2');

  assert.equal(response.status, 200);
  assert.equal(response.body.items.length, 2);
  assert.ok(response.body.items.every((item) => item.category === 'Audio'));
  assert.equal(response.body.page, 1);
  assert.equal(response.body.limit, 2);
});
