require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const Razorpay = require('razorpay');

const app = express();
const PORT = process.env.PORT || 5000;
app.use(express.json());

// Product catalogue is deliberately static: no database is used.
const products = [
  { id: 'p1', name: 'Everyday Linen Shirt', category: 'MEN', price: 1299, image: 'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?w=900&q=85', description: 'A breathable relaxed-fit essential.' },
  { id: 'p2', name: 'Classic Beige Trench', category: 'WOMEN', price: 2899, image: 'https://images.unsplash.com/photo-1548126032-079a0fb0099d?w=900&q=85', description: 'A timeless layer for every season.' },
  { id: 'p3', name: 'Minimal White Sneakers', category: 'FOOTWEAR', price: 2199, image: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=900&q=85', description: 'Clean lines, all-day comfort.' },
  { id: 'p4', name: 'Structured Daily Tote', category: 'ACCESSORIES', price: 1599, image: 'https://images.unsplash.com/photo-1547949003-9792a18a2601?w=900&q=85', description: 'Room for everything, style included.' },
  { id: 'p5', name: 'Soft Knit Co-ord', category: 'WOMEN', price: 2499, image: 'https://images.unsplash.com/photo-1551232864-3f0890e580d9?w=900&q=85', description: 'An easy outfit with a polished finish.' },
  { id: 'p6', name: 'Urban Denim Jacket', category: 'MEN', price: 1999, image: 'https://images.unsplash.com/photo-1529139574466-a303027c1d8b?w=900&q=85', description: 'Your new everyday statement layer.' }
];

let razorpay;
function getRazorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error('Razorpay keys are missing. Add them to the .env file.');
  }
  if (!razorpay) {
    razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  }
  return razorpay;
}

app.get('/api/products', (req, res) => res.json(products));

// The server calculates the total from its own catalogue; it never trusts a client-supplied price.
app.post('/api/create-order', async (req, res) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ message: 'Your cart is empty.' });

    let total = 0;
    const cleanItems = [];
    for (const item of items) {
      const product = products.find((p) => p.id === item.id);
      const quantity = Number(item.quantity);
      if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(400).json({ message: 'Invalid product or quantity in cart.' });
      }
      total += product.price * quantity;
      cleanItems.push({ id: product.id, name: product.name, quantity, unitPrice: product.price });
    }
    if (total < 1 || total > 500000) return res.status(400).json({ message: 'Order amount is outside the allowed demo limit.' });

    const receipt = `sc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const order = await getRazorpay().orders.create({
      amount: total * 100,
      currency: 'INR',
      receipt,
      notes: { items: JSON.stringify(cleanItems).slice(0, 240) }
    });
    res.json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID });
  } catch (error) {
    console.error('Create order error:', error.message);
    res.status(500).json({ message: error.message || 'Unable to create payment order.' });
  }
});

app.post('/api/verify-payment', (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Missing payment verification details.' });
    }
    if (!process.env.RAZORPAY_KEY_SECRET) throw new Error('Razorpay secret is not configured.');

    const expected = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(razorpay_signature);
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!valid) return res.status(400).json({ success: false, message: 'Payment signature verification failed.' });

    // No database: this confirmation exists only in this response/browser session.
    res.json({ success: true, message: 'Payment signature verified successfully.', paymentId: razorpay_payment_id, orderId: razorpay_order_id });
  } catch (error) {
    console.error('Verify payment error:', error.message);
    res.status(500).json({ success: false, message: 'Could not verify payment.' });
  }
});

const clientDist = path.join(__dirname, 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html'), (err) => {
  if (err) res.status(404).send('Frontend not built. Run the client build command first.');
}));

app.listen(PORT, () => console.log(`StyleCart server running at http://localhost:${PORT}`));
