const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

const products = require('./data/products');

const userStorePath = path.join(__dirname, '..', 'data', 'users.json');

function loadUsers() {
  if (process.env.NODE_ENV === 'test') return [];

  try {
    const savedUsers = JSON.parse(fs.readFileSync(userStorePath, 'utf8'));
    return Array.isArray(savedUsers) ? savedUsers : [];
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Unable to load saved customers:', error.message);
    return [];
  }
}

function saveUsers() {
  if (process.env.NODE_ENV === 'test') return;

  try {
    fs.mkdirSync(path.dirname(userStorePath), { recursive: true });
    fs.writeFileSync(userStorePath, JSON.stringify(users, null, 2));
  } catch (error) {
    console.error('Unable to save customers:', error.message);
  }
}

const users = loadUsers();
const categories = new Set(products.map((product) => product.category));
const otpStore = new Map();
const pendingLogins = new Map();
const orders = [];
const pendingRazorpayOrders = new Map();
const adminSessions = new Map();
const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function normalizeText(value = '') {
  return String(value).trim().toLowerCase();
}

function createAdminSession() {
  const email = normalizeText(process.env.ADMIN_EMAIL || 'admin@croma.local');
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { email, expiresAt: Date.now() + 8 * 60 * 60 * 1000 });
  return { token, admin: { email } };
}

function isAdminCredential(email, password) {
  return email === normalizeText(process.env.ADMIN_EMAIL || 'admin@croma.local')
    && password === (process.env.ADMIN_PASSWORD || 'Admin@123');
}

function requireAdmin(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  const session = token && adminSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) adminSessions.delete(token);
    return res.status(401).json({ error: 'Admin login is required.' });
  }
  req.admin = session;
  next();
}

function getMailTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
    const error = new Error('Email delivery is not configured. Add SMTP settings to server/.env.');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
}

function useDemoOtpDelivery() {
  const hasSmtpSettings = Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASS);
  return process.env.OTP_DELIVERY_MODE === 'console' || (!hasSmtpSettings && process.env.NODE_ENV !== 'production');
}

async function deliverOtpEmail(email, code) {
  if (useDemoOtpDelivery()) {
    console.log(`Demo verification code for ${email}: ${code} (expires in 10 minutes)`);
    return true;
  }

  const transport = getMailTransport();
  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'Your Croma verification code',
    text: `Your Croma app OTP is ${code}. It expires in 10 minutes. Do not share this code with anyone.`,
    html: `<p>Your Croma app OTP is <strong>${code}</strong>.</p><p>It expires in 10 minutes. Do not share this code with anyone.</p>`
  });
  return false;
}

async function createOtpChallenge(email) {
  const existing = otpStore.get(email);
  if (existing && Date.now() - existing.sentAt < OTP_RESEND_COOLDOWN_MS) {
    return { error: 'Please wait before requesting another verification code.', retryAfter: Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existing.sentAt)) / 1000) };
  }

  const demoMode = useDemoOtpDelivery();
  const code = demoMode ? (process.env.OTP_DEMO_CODE || '123456') : String(Math.floor(100000 + Math.random() * 900000));
  const deliveredAsDemo = await deliverOtpEmail(email, code);
  otpStore.set(email, { code, expiresAt: Date.now() + OTP_EXPIRY_MS, attempts: 0, sentAt: Date.now() });
  return { expiresIn: Math.floor(OTP_EXPIRY_MS / 1000), demoOtp: deliveredAsDemo ? code : undefined };
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'E-commerce API is running' });
});

app.get('/api/products', (req, res) => {
  const { category = 'All', search = '', sort = 'featured', page = '1', limit = '8' } = req.query;
  const selectedCategory = category && category !== 'All' ? category : null;
  const normalizedSearch = normalizeText(search);
  const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
  const currentLimit = Math.min(24, Math.max(1, Number.parseInt(limit, 10) || 8));

  let filteredProducts = products.filter((product) => {
    const matchesCategory = !selectedCategory || product.category === selectedCategory;
    const searchableText = `${product.name} ${product.category} ${product.description}`.toLowerCase();
    const matchesSearch = !normalizedSearch || searchableText.includes(normalizedSearch);
    return matchesCategory && matchesSearch;
  });

  switch (sort) {
    case 'price_asc':
      filteredProducts = [...filteredProducts].sort((a, b) => a.price - b.price);
      break;
    case 'price_desc':
      filteredProducts = [...filteredProducts].sort((a, b) => b.price - a.price);
      break;
    case 'newest':
      filteredProducts = [...filteredProducts].sort((a, b) => b.id - a.id);
      break;
    case 'rating':
      filteredProducts = [...filteredProducts].sort((a, b) => b.rating - a.rating);
      break;
    default:
      filteredProducts = [...filteredProducts].sort((a, b) => Number(b.featured) - Number(a.featured));
      break;
  }

  const totalItems = filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / currentLimit));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * currentLimit;
  const items = filteredProducts.slice(startIndex, startIndex + currentLimit);

  res.json({
    items,
    totalItems,
    totalPages,
    page: safePage,
    limit: currentLimit,
    categories: Array.from(categories).sort()
  });
});

app.get('/api/categories', (req, res) => {
  res.json({ categories: Array.from(categories).sort() });
});

app.post('/api/admin/auth/login', (req, res) => {
  const email = normalizeText(req.body.email);
  const password = req.body.password || '';
  if (!isAdminCredential(email, password)) return res.status(401).json({ error: 'Incorrect admin email or password.' });
  return res.json(createAdminSession());
});

app.post('/api/admin/auth/logout', requireAdmin, (req, res) => {
  adminSessions.delete(req.headers.authorization?.replace(/^Bearer\s+/i, ''));
  res.status(204).end();
});

app.get('/api/admin/products', requireAdmin, (req, res) => res.json({ products }));

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const { name, price, category, image = '', description = '', rating = 4.5, featured = false } = req.body;
  if (!name || !category || !Number.isFinite(Number(price)) || Number(price) < 0) return res.status(400).json({ error: 'Name, category, and a valid price are required.' });
  const product = { id: Date.now(), name: String(name).trim(), price: Number(price), category: String(category).trim(), image, description, rating: Number(rating) || 4.5, featured: Boolean(featured) };
  products.push(product);
  categories.add(product.category);
  return res.status(201).json({ product });
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const product = products.find((entry) => entry.id === Number(req.params.id));
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  const { name, price, category, image, description, rating, featured } = req.body;
  if (!name || !category || !Number.isFinite(Number(price)) || Number(price) < 0) return res.status(400).json({ error: 'Name, category, and a valid price are required.' });
  Object.assign(product, { name: String(name).trim(), price: Number(price), category: String(category).trim(), image: image || '', description: description || '', rating: Number(rating) || 4.5, featured: Boolean(featured) });
  categories.add(product.category);
  return res.json({ product });
});

app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const category = String(req.body.name || '').trim();
  if (!category) return res.status(400).json({ error: 'Category name is required.' });
  if (Array.from(categories).some((entry) => entry.toLowerCase() === category.toLowerCase())) return res.status(409).json({ error: 'This category already exists.' });
  categories.add(category);
  return res.status(201).json({ category });
});

app.get('/api/admin/users', requireAdmin, (req, res) => res.json({ users: users.map(({ password, ...user }) => user) }));

app.get('/api/admin/orders', requireAdmin, (req, res) => res.json({ orders: [...orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) }));

app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const order = orders.find((entry) => entry.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  const deliveryStatuses = ['Processing', 'Packed', 'Shipped', 'Out for delivery', 'Delivered', 'Cancelled'];
  const paymentStatuses = ['Pending', 'Paid', 'Pay on delivery', 'Refunded'];
  if (req.body.deliveryStatus && !deliveryStatuses.includes(req.body.deliveryStatus)) return res.status(400).json({ error: 'Invalid delivery status.' });
  if (req.body.paymentStatus && !paymentStatuses.includes(req.body.paymentStatus)) return res.status(400).json({ error: 'Invalid payment status.' });
  if (req.body.deliveryStatus) order.deliveryStatus = req.body.deliveryStatus;
  if (req.body.paymentStatus) order.paymentStatus = req.body.paymentStatus;
  order.updatedAt = new Date().toISOString();
  return res.json({ order });
});

app.post('/api/orders', (req, res) => {
  const { customerName, email, phone, address, landmark = '', city, state, postalCode, paymentMethod, note = '', items = [] } = req.body;

  if (!customerName || !email || !phone || !address || !city || !state || !postalCode || !paymentMethod || items.length === 0) {
    return res.status(400).json({ error: 'Please complete your billing details and select at least one item.' });
  }

  const orderItems = items.map((item) => {
    const product = products.find((entry) => entry.id === Number(item.id));
    const qty = Math.max(1, Number.parseInt(item.qty, 10) || 0);
    return product && qty ? { id: product.id, name: product.name, price: product.price, qty } : null;
  });
  if (orderItems.some((item) => !item)) return res.status(400).json({ error: 'One or more cart products are unavailable.' });

  const subtotal = orderItems.reduce((sum, item) => sum + item.price * item.qty, 0);
  const delivery = subtotal >= 500 ? 0 : 25;
  const tax = Math.round(subtotal * 0.18 * 100) / 100;
  const order = {
    id: `ORD-${Date.now()}`,
    invoiceNumber: `INV-${Date.now()}`,
    customerName,
    email,
    phone,
    address,
    landmark,
    city,
    state,
    postalCode,
    paymentMethod,
    note,
    items: orderItems,
    subtotal,
    delivery,
    tax,
    total: subtotal + delivery + tax,
    deliveryStatus: 'Processing',
    paymentStatus: paymentMethod === 'Cash on delivery' ? 'Pay on delivery' : 'Pending',
    createdAt: new Date().toISOString()
  };

  orders.push(order);
  return res.status(201).json({ message: 'Order placed successfully', order });
});

app.post('/api/payments/razorpay/order', async (req, res) => {
  const { customerName, email, phone, address, landmark = '', city, state, postalCode, note = '', items = [] } = req.body;
  if (!customerName || !email || !phone || !address || !city || !state || !postalCode || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Please complete your billing details and select at least one item.' });
  }
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ error: 'Razorpay is not configured. Add your test or live API keys to server/.env.' });
  }

  const orderItems = items.map((item) => {
    const product = products.find((entry) => entry.id === Number(item.id));
    const qty = Math.max(1, Number.parseInt(item.qty, 10) || 0);
    return product && qty ? { id: product.id, name: product.name, price: product.price, qty } : null;
  });
  if (orderItems.some((item) => !item)) return res.status(400).json({ error: 'One or more cart products are unavailable.' });

  const subtotal = orderItems.reduce((sum, item) => sum + item.price * item.qty, 0);
  const delivery = subtotal >= 500 ? 0 : 25;
  const tax = Math.round(subtotal * 0.18 * 100) / 100;
  const total = subtotal + delivery + tax;
  try {
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ amount: Math.round(total * 100), currency: 'INR', receipt: `rcpt_${Date.now()}` })
    });
    const razorpayOrder = await response.json();
    if (!response.ok) return res.status(502).json({ error: razorpayOrder.error?.description || 'Unable to start Razorpay checkout.' });
    pendingRazorpayOrders.set(razorpayOrder.id, {
      customerName, email, phone, address, landmark, city, state, postalCode, note,
      items: orderItems, subtotal, delivery, tax, total
    });
    return res.status(201).json({ keyId: process.env.RAZORPAY_KEY_ID, orderId: razorpayOrder.id, amount: razorpayOrder.amount, currency: razorpayOrder.currency });
  } catch (error) {
    console.error('Razorpay order creation failed:', error.message);
    return res.status(502).json({ error: 'Unable to connect to Razorpay. Please try again.' });
  }
});

app.post('/api/payments/razorpay/verify', (req, res) => {
  const { razorpay_order_id: razorpayOrderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  const pendingOrder = pendingRazorpayOrders.get(razorpayOrderId);
  if (!pendingOrder || !paymentId || !signature) return res.status(400).json({ error: 'Payment details are missing or expired. Please start checkout again.' });

  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${razorpayOrderId}|${paymentId}`).digest('hex');
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(String(signature));
  if (expectedBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return res.status(400).json({ error: 'Payment verification failed. No order was placed.' });
  }

  pendingRazorpayOrders.delete(razorpayOrderId);
  const order = {
    id: `ORD-${Date.now()}`, invoiceNumber: `INV-${Date.now()}`,
    ...pendingOrder, paymentMethod: 'Razorpay', paymentStatus: 'Paid', deliveryStatus: 'Processing',
    razorpayOrderId, razorpayPaymentId: paymentId, createdAt: new Date().toISOString()
  };
  orders.push(order);
  return res.status(201).json({ message: 'Payment verified and order placed.', order });
});

app.post('/api/auth/register', async (req, res) => {
  const { name, email, phone, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const normalizedEmail = email.toLowerCase();
  const existing = users.find((user) => user.email.toLowerCase() === normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account already exists for this email' });
  }

  const user = {
    id: Date.now(),
    name: name || 'New customer',
    email: normalizedEmail,
    phone: phone || 'Not provided',
    password,
    verified: false,
    joinedAt: new Date().toISOString()
  };
  try {
    const challenge = await createOtpChallenge(normalizedEmail);
    if (challenge.error) return res.status(429).json(challenge);
    users.push(user);
    saveUsers();
    pendingLogins.delete(normalizedEmail);

    return res.status(201).json({ message: 'Registration successful. Enter the verification code we sent to your email.', requiresOtp: true, expiresIn: challenge.expiresIn, demoOtp: challenge.demoOtp });
  } catch (error) {
    console.error('OTP delivery failed:', error.message);
    return res.status(503).json({ error: 'We could not send a verification email. Please try again later.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = normalizeText(email);

  // The storefront is the single sign-in page. Admin credentials are recognized
  // here and receive an admin session without going through customer OTP flow.
  if (isAdminCredential(normalizedEmail, password || '')) {
    return res.json({ isAdmin: true, ...createAdminSession() });
  }

  const user = users.find((entry) => entry.email.toLowerCase() === normalizedEmail && entry.password === password);
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  if (!user.verified) {
    pendingLogins.set(normalizedEmail, { email: normalizedEmail, password });
    let challenge;
    try {
      challenge = await createOtpChallenge(normalizedEmail);
    } catch (error) {
      console.error('OTP delivery failed:', error.message);
      return res.status(503).json({ error: 'We could not send a verification email. Please try again later.' });
    }
    if (challenge.error) {
      return res.status(403).json({ message: 'OTP verification required. Use the code already sent to your email.', requiresOtp: true, retryAfter: challenge.retryAfter });
    }
    return res.status(403).json({ message: 'OTP verification required. Enter the code sent to your email.', requiresOtp: true, expiresIn: challenge.expiresIn, demoOtp: challenge.demoOtp });
  }

  pendingLogins.set(normalizedEmail, { email: normalizedEmail, password });
  let challenge;
  try {
    challenge = await createOtpChallenge(normalizedEmail);
  } catch (error) {
    console.error('OTP delivery failed:', error.message);
    return res.status(503).json({ error: 'We could not send a verification email. Please try again later.' });
  }
  if (challenge.error) return res.status(429).json(challenge);
  return res.json({ message: 'Enter the verification code sent to your email to finish signing in.', requiresOtp: true, expiresIn: challenge.expiresIn, demoOtp: challenge.demoOtp });
});

app.post('/api/auth/resend-otp', async (req, res) => {
  const normalizedEmail = (req.body.email || '').trim().toLowerCase();
  const user = users.find((entry) => entry.email.toLowerCase() === normalizedEmail);
  if (!user) return res.status(404).json({ error: 'We could not find an account for that email.' });

  let challenge;
  try {
    challenge = await createOtpChallenge(normalizedEmail);
  } catch (error) {
    console.error('OTP delivery failed:', error.message);
    return res.status(503).json({ error: 'We could not send a verification email. Please try again later.' });
  }
  if (challenge.error) return res.status(429).json(challenge);
  return res.json({ message: 'A new verification code has been sent.', requiresOtp: true, expiresIn: challenge.expiresIn, demoOtp: challenge.demoOtp });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const { email, otp } = req.body;
  const normalizedEmail = (email || '').toLowerCase();
  const challenge = otpStore.get(normalizedEmail);
  if (!challenge) {
    return res.status(400).json({ error: 'This verification code is no longer valid. Request a new one.' });
  }
  if (Date.now() > challenge.expiresAt) {
    otpStore.delete(normalizedEmail);
    return res.status(400).json({ error: 'This verification code has expired. Request a new one.' });
  }
  if (!/^\d{6}$/.test(String(otp)) || challenge.code !== String(otp)) {
    challenge.attempts += 1;
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      otpStore.delete(normalizedEmail);
      return res.status(429).json({ error: 'Too many incorrect attempts. Request a new verification code.' });
    }
    return res.status(401).json({ error: `Incorrect verification code. ${OTP_MAX_ATTEMPTS - challenge.attempts} attempt(s) remaining.` });
  }

  const user = users.find((entry) => entry.email.toLowerCase() === normalizedEmail);
  if (user) {
    user.verified = true;
    saveUsers();
  }
  otpStore.delete(normalizedEmail);
  pendingLogins.delete(normalizedEmail);

  return res.json({ message: 'OTP verified', user: user ? { ...user, password: undefined } : null });
});

let server;

if (require.main === module) {
  server = app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

module.exports = app;
module.exports.__server = () => server;
