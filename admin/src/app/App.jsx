import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';

const emptyProduct = { name: '', price: '', category: '', image: '', description: '', rating: '4.5', featured: false };
const deliveryOptions = ['Processing', 'Packed', 'Shipped', 'Out for delivery', 'Delivered', 'Cancelled'];
const paymentOptions = ['Pending', 'Paid', 'Pay on delivery', 'Refunded'];
const ADMIN_SESSION_KEY = 'nova-admin-session';

function redirectToCustomerLogin() {
  const storefrontUrl = import.meta.env.VITE_STOREFRONT_URL || `${window.location.protocol}//${window.location.hostname}:3000/auth`;
  window.location.replace(storefrontUrl);
}

function getSession() {
  const url = new URL(window.location.href);
  const handoff = new URLSearchParams(url.hash.slice(1));
  const token = handoff.get('adminToken');
  if (token) {
    const session = { token, email: handoff.get('adminEmail') || 'Administrator' };
    localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    return session;
  }

  try {
    return JSON.parse(localStorage.getItem(ADMIN_SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

function CustomerLoginRedirect() {
  useEffect(() => {
    redirectToCustomerLogin();
  }, []);

  return <main className="admin-login-page"><section className="login-card"><h1>Redirecting to sign in…</h1></section></main>;
}

async function api(path, options) {
  const session = JSON.parse(localStorage.getItem(ADMIN_SESSION_KEY) || 'null');
  const response = await fetch(path, { ...options, headers: { ...(options?.headers || {}), ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    localStorage.removeItem(ADMIN_SESSION_KEY);
    redirectToCustomerLogin();
    const error = new Error('Your admin session has expired. Please sign in again.');
    error.sessionExpired = true;
    throw error;
  }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function App() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [users, setUsers] = useState([]);
  const [message, setMessage] = useState('');
  const [session, setSession] = useState(getSession);
  const navigate = useNavigate();

  const refresh = async () => {
    try {
      const [productData, categoryData, orderData, userData] = await Promise.all([api('/api/admin/products'), api('/api/categories'), api('/api/admin/orders'), api('/api/admin/users')]);
      setProducts(productData.products || []); setCategories(categoryData.categories || []); setOrders(orderData.orders || []); setUsers(userData.users || []);
    } catch (error) { if (!error.sessionExpired) setMessage(error.message); }
  };
  useEffect(() => { if (session) refresh(); }, [session]);
  const stats = useMemo(() => ({ revenue: orders.reduce((sum, order) => sum + (order.total || 0), 0), orders: orders.length, customers: users.length, products: products.length }), [orders, users, products]);

  if (!session) return <CustomerLoginRedirect />;
  const logout = async () => { try { await api('/api/admin/auth/logout', { method: 'POST' }); } catch { /* Session may already be expired. */ } localStorage.removeItem(ADMIN_SESSION_KEY); setSession(null); navigate('/'); };

  return <div className="admin-shell">
    <aside className="sidebar"><div className="brand"><span className="brand-mark">N</span><div><h2>Nova Admin</h2><p>{session.email}</p></div></div><nav><Link to="/">Overview</Link><Link to="/products">Products</Link><Link to="/categories">Categories</Link><Link to="/orders">Orders & delivery</Link><Link to="/customers">Customers</Link></nav><div className="sidebar-footer"><span className="live-dot" /> Store operations live<button className="logout-btn" onClick={logout}>Sign out</button></div></aside>
    <main className="main-panel"><header className="topbar"><div><p className="eyebrow">Operations center</p><h1>Store management</h1></div><button className="action-btn" onClick={() => navigate('/products')}>+ Add product</button></header>{message && <div className="admin-message">{message}</div>}
      <Routes>
        <Route path="/" element={<Overview stats={stats} orders={orders} />} />
        <Route path="/products" element={<Products products={products} categories={categories} refresh={refresh} notify={setMessage} />} />
        <Route path="/categories" element={<Categories categories={categories} refresh={refresh} notify={setMessage} />} />
        <Route path="/orders" element={<Orders orders={orders} refresh={refresh} notify={setMessage} />} />
        <Route path="/customers" element={<Customers users={users} orders={orders} refresh={refresh} />} />
      </Routes>
    </main>
  </div>;
}

function Overview({ stats, orders }) {
  return <section className="page-stack"><div className="stats-grid"><Stat label="Store revenue" value={`Rs. ${stats.revenue.toLocaleString()}`} tone="accent" /><Stat label="Orders" value={stats.orders} tone="blue" /><Stat label="Customers" value={stats.customers} tone="green" /><Stat label="Catalog products" value={stats.products} tone="dark" /></div><div className="panel"><div className="panel-heading"><div><p className="section-kicker">Fulfilment</p><h3>Recent orders</h3></div><Link to="/orders">View all orders</Link></div>{orders.length ? <OrderTable orders={orders.slice(0, 5)} /> : <Empty text="Orders placed by customers will appear here." />}</div></section>;
}
function Stat({ label, value, tone }) { return <div className={`stat-card ${tone}`}><p>{label}</p><strong>{value}</strong><span>Live store data</span></div>; }

function Products({ products, categories, refresh, notify }) {
  const [form, setForm] = useState(emptyProduct); const [editingId, setEditingId] = useState(null); const [saving, setSaving] = useState(false);
  const edit = (product) => { setEditingId(product.id); setForm({ ...product, price: String(product.price), rating: String(product.rating) }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const submit = async (event) => { event.preventDefault(); setSaving(true); try { await api(editingId ? `/api/admin/products/${editingId}` : '/api/admin/products', { method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, price: Number(form.price), rating: Number(form.rating) }) }); notify(editingId ? 'Product updated successfully.' : 'Product added to the catalog.'); setForm(emptyProduct); setEditingId(null); refresh(); } catch (error) { notify(error.message); } finally { setSaving(false); } };
  return <section className="page-stack"><div className="panel product-form"><div className="panel-heading"><div><p className="section-kicker">Catalog</p><h3>{editingId ? 'Edit product' : 'Add a new product'}</h3></div>{editingId && <button className="text-btn" onClick={() => { setEditingId(null); setForm(emptyProduct); }}>Cancel edit</button>}</div><form onSubmit={submit} className="admin-form"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Product name" required /><input type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="Price" required /><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required><option value="">Select category</option>{categories.map((category) => <option key={category}>{category}</option>)}</select><input value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} placeholder="Image URL (optional)" /><textarea className="form-full" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Product description" required /><input type="number" min="1" max="5" step="0.1" value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })} placeholder="Rating" /><label className="check-field"><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} /> Feature this product</label><button className="action-btn" disabled={saving}>{saving ? 'Saving...' : editingId ? 'Save changes' : 'Add product'}</button></form></div><div className="panel"><div className="panel-heading"><div><p className="section-kicker">Catalog</p><h3>All products</h3></div><span className="count-pill">{products.length} products</span></div><div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Rating</th><th /></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.description}</small></td><td><span className="tag">{product.category}</span></td><td>Rs. {product.price}</td><td>{product.rating} ★</td><td><button className="text-btn" onClick={() => edit(product)}>Edit</button></td></tr>)}</tbody></table></div></div></section>;
}

function Categories({ categories, refresh, notify }) { const [name, setName] = useState(''); const submit = async (e) => { e.preventDefault(); try { await api('/api/admin/categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }); setName(''); notify('Category added successfully.'); refresh(); } catch (error) { notify(error.message); } }; return <section className="page-stack"><div className="panel narrow-panel"><p className="section-kicker">Catalog structure</p><h3>Product categories</h3><p className="muted">Create categories before adding products to keep the customer catalog organized.</p><form onSubmit={submit} className="inline-form"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Home Appliances" required /><button className="action-btn">Add category</button></form><div className="category-list">{categories.map((category) => <span className="category-chip" key={category}>{category}</span>)}</div></div></section>; }

function Orders({ orders, refresh, notify }) { const update = async (id, field, value) => { try { await api(`/api/admin/orders/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: value }) }); notify('Order status updated.'); refresh(); } catch (error) { notify(error.message); } }; return <section className="page-stack"><div className="panel"><div className="panel-heading"><div><p className="section-kicker">Fulfilment</p><h3>Orders, delivery & payment</h3></div><span className="count-pill">{orders.length} orders</span></div>{orders.length ? <div className="table-wrap"><table><thead><tr><th>Order</th><th>Customer & delivery</th><th>Items</th><th>Total</th><th>Delivery status</th><th>Payment</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><strong>{order.invoiceNumber || order.id}</strong><small>{new Date(order.createdAt).toLocaleString()}</small></td><td><strong>{order.customerName}</strong><small>{order.phone}<br />{order.address}, {order.city}, {order.state} {order.postalCode}</small></td><td>{order.items.map((item) => <small className="line-item" key={item.id}>{item.name} × {item.qty}</small>)}</td><td><strong>Rs. {order.total}</strong><small>{order.paymentMethod}</small></td><td><select className="status-select" value={order.deliveryStatus || 'Processing'} onChange={(e) => update(order.id, 'deliveryStatus', e.target.value)}>{deliveryOptions.map((status) => <option key={status}>{status}</option>)}</select></td><td><select className="status-select" value={order.paymentStatus || 'Pending'} onChange={(e) => update(order.id, 'paymentStatus', e.target.value)}>{paymentOptions.map((status) => <option key={status}>{status}</option>)}</select></td></tr>)}</tbody></table></div> : <Empty text="Customer orders will appear here with payment and delivery controls." />}</div></section>; }

function Customers({ users, orders, refresh }) { return <section className="page-stack"><div className="panel"><div className="panel-heading"><div><p className="section-kicker">Customer directory</p><h3>Registered customers</h3></div><div><button className="text-btn" onClick={refresh}>Refresh</button><span className="count-pill">{users.length} customers</span></div></div>{users.length ? <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Contact</th><th>Joined</th><th>Orders</th></tr></thead><tbody>{users.map((user) => { const userOrders = orders.filter((order) => order.email === user.email); return <tr key={user.id}><td><strong>{user.name}</strong><small>{user.verified ? 'Email verified' : 'Verification pending'}</small></td><td>{user.email}<small>{user.phone}</small></td><td>{new Date(user.joinedAt).toLocaleDateString()}</td><td><strong>{userOrders.length}</strong><small>{userOrders.length ? `Rs. ${userOrders.reduce((sum, order) => sum + order.total, 0)}` : 'No purchases yet'}</small></td></tr>; })}</tbody></table></div> : <Empty text="Registered customer accounts will appear here." />}</div></section>; }

function OrderTable({ orders }) { return <div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Amount</th><th>Delivery</th><th>Payment</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td>{order.invoiceNumber || order.id}</td><td>{order.customerName}</td><td>Rs. {order.total}</td><td><span className="tag">{order.deliveryStatus || 'Processing'}</span></td><td>{order.paymentStatus || 'Pending'}</td></tr>)}</tbody></table></div>; }
function Empty({ text }) { return <div className="empty-admin">{text}</div>; }
export default App;
