import { useEffect, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';

const fallbackImage = 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80';
const USER_STORAGE_KEY = 'ecommerce-session-user';

function getAdminAppUrl() {
  return import.meta.env.VITE_ADMIN_APP_URL || `${window.location.protocol}//${window.location.hostname}:3001`;
}

function calculateTotals(items) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const delivery = subtotal === 0 || subtotal >= 500 ? 0 : 25;
  const tax = Math.round(subtotal * 0.18 * 100) / 100;
  return { subtotal, delivery, tax, total: subtotal + delivery + tax };
}

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return { error: text, message: text };
  }
}

function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Unable to load Razorpay checkout. Check your connection and try again.'));
    document.body.appendChild(script);
  });
}

function ProductImage({ src, alt, className }) {
  const [imageSrc, setImageSrc] = useState(src || fallbackImage);

  return (
    <img
      src={imageSrc}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => setImageSrc(fallbackImage)}
    />
  );
}

function App() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [productMeta, setProductMeta] = useState({ page: 1, limit: 8, totalItems: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [apiStatus, setApiStatus] = useState('Checking API...');
  const [cart, setCart] = useState([]);
  const [cartLoadedFor, setCartLoadedFor] = useState(null);
  const [wishlist, setWishlist] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [otpStep, setOtpStep] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(USER_STORAGE_KEY)) || null;
    } catch {
      return null;
    }
  });
  const [authForm, setAuthForm] = useState({ name: '', email: '', phone: '', password: '', otp: '' });
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [sortBy, setSortBy] = useState('featured');
  const [page, setPage] = useState(1);
  const [checkoutMessage, setCheckoutMessage] = useState('');
  const [orderId, setOrderId] = useState('');
  const [completedOrder, setCompletedOrder] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    async function loadProducts() {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          category: activeCategory,
          search: searchTerm,
          sort: sortBy,
          page: String(page),
          limit: '8'
        });
        const response = await fetch(`/api/products?${params.toString()}`);
        const data = await response.json();
        const mapped = (data.items || []).map((item) => ({
          ...item,
          badge: item.featured ? 'Featured' : 'New arrival',
          description: item.description || `${item.category} device designed for everyday performance.`
        }));
        setProducts(mapped);
        setProductMeta({
          page: data.page || 1,
          limit: data.limit || 8,
          totalItems: data.totalItems || 0,
          totalPages: data.totalPages || 1
        });
        setApiStatus('API connected');
      } catch (error) {
        setApiStatus('API unavailable');
      } finally {
        setLoading(false);
      }
    }

    loadProducts();
  }, [activeCategory, page, searchTerm, sortBy]);

  useEffect(() => {
    async function loadCategories() {
      try {
        const response = await fetch('/api/categories');
        const data = await response.json();
        setCategories(['All', ...(data.categories || [])]);
      } catch {
        setCategories(['All', 'Mobiles', 'Audio', 'Televisions', 'Computing', 'Smart Home', 'Gaming', 'Wearables', 'Tablets', 'Cameras', 'Drones']);
      }
    }

    loadCategories();
  }, []);

  useEffect(() => {
    if (!user) {
      setCart([]);
      setCartLoadedFor(null);
      return;
    }

    try {
      setCart(JSON.parse(localStorage.getItem(`ecommerce-cart-${user.id}`)) || []);
    } catch {
      setCart([]);
    }
    setCartLoadedFor(user.id);
  }, [user]);

  useEffect(() => {
    if (user && cartLoadedFor === user.id) {
      localStorage.setItem(`ecommerce-cart-${user.id}`, JSON.stringify(cart));
    }
  }, [cart, cartLoadedFor, user]);

  const setSignedInUser = (nextUser) => {
    setUser(nextUser);
    if (nextUser) localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
    else localStorage.removeItem(USER_STORAGE_KEY);
  };

  const requireSignedIn = () => {
    if (user) return true;
    setAuthMessage('Please log in to add products to your cart or check out.');
    navigate('/auth');
    return false;
  };

  const addToCart = (product) => {
    if (!requireSignedIn()) return;
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) => (item.id === product.id ? { ...item, qty: item.qty + 1 } : item));
      }
      return [...prev, { ...product, qty: 1 }];
    });
    setCartOpen(true);
  };

  const updateCartQty = (productId, delta) => {
    if (!user) return;
    setCart((prev) => prev.flatMap((item) => {
      if (item.id !== productId) {
        return [item];
      }

      const nextQty = item.qty + delta;
      return nextQty <= 0 ? [] : [{ ...item, qty: nextQty }];
    }));
  };

  const toggleWishlist = (productId) => {
    setWishlist((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
  };

  const openProduct = (product) => setSelectedProduct(product);
  const closeProduct = () => setSelectedProduct(null);

  const handleCategorySelect = (category) => {
    setActiveCategory(category);
    setPage(1);
    navigate('/products');
  };

  const handleSearchChange = (value) => {
    setSearchTerm(value);
    setPage(1);
  };

  const handleSortChange = (value) => {
    setSortBy(value);
    setPage(1);
  };

  const handleAuthChange = (event) => {
    const { name, value } = event.target;
    setAuthForm((prev) => ({ ...prev, [name]: value }));
  };

  const submitAuth = async (event) => {
    event.preventDefault();
    setAuthLoading(true);
    setAuthMessage('');

    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = authMode === 'register'
        ? { name: authForm.name, email: authForm.email, phone: authForm.phone, password: authForm.password }
        : { email: authForm.email, password: authForm.password };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await readJsonResponse(response);
      if (!response.ok) {
        const message = data?.message || data?.error || 'Authentication failed';
        if (response.status === 403 || /OTP|verification/i.test(message)) {
          setOtpStep(true);
          setAuthMessage(message);
          return;
        }
        throw new Error(message);
      }

      if (data?.isAdmin && data?.token) {
        const adminUrl = new URL(getAdminAppUrl());
        // Use the URL fragment so the short-lived session token is not sent to
        // the admin web server or included in its request logs.
        const handoff = new URLSearchParams({
          adminToken: data.token,
          adminEmail: data.admin?.email || authForm.email
        });
        adminUrl.hash = handoff.toString();
        window.location.assign(adminUrl.toString());
        return;
      }

      setAuthMessage(data?.demoOtp ? `Your Croma app OTP for ${authForm.email} is: ${data.demoOtp}` : data?.message || 'Enter the verification code we sent to your email.');
      setOtpStep(Boolean(data?.requiresOtp));
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(authForm.otp)) {
      setAuthMessage('Enter the six-digit verification code.');
      return;
    }
    setAuthLoading(true);
    setAuthMessage('');

    try {
      const response = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: authForm.email, otp: authForm.otp })
      });

      const data = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(data?.error || 'OTP verification failed');
      }

      setSignedInUser(data?.user || null);
      setOtpStep(false);
      setAuthMessage('Account verified. Welcome back!');
      navigate('/profile');
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const resendOtp = async () => {
    setAuthLoading(true);
    setAuthMessage('');
    try {
      const response = await fetch('/api/auth/resend-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: authForm.email })
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || data?.message || 'Unable to resend the verification code.');
      setAuthForm((prev) => ({ ...prev, otp: '' }));
      setAuthMessage(data?.demoOtp ? `Your Croma app OTP for ${authForm.email} is: ${data.demoOtp}` : data?.message || 'A new verification code has been sent.');
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    setSignedInUser(null);
    setOtpStep(false);
    setAuthForm({ name: '', email: '', phone: '', password: '', otp: '' });
    setAuthMessage('');
    setCheckoutMessage('');
    setOrderId('');
    setCompletedOrder(null);
    navigate('/');
  };

  const placeOrder = async (billingData) => {
    if (!requireSignedIn()) return;
    if (cart.length === 0) {
      setCheckoutMessage('Your cart is empty. Add a few products before checkout.');
      return;
    }

    try {
      const payload = {
        ...billingData,
        items: cart.map((item) => ({ id: item.id, qty: item.qty }))
      };

      if (billingData.paymentMethod === 'Razorpay') {
        const response = await fetch('/api/payments/razorpay/order', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        const data = await readJsonResponse(response);
        if (!response.ok) throw new Error(data?.error || 'Unable to start payment.');
        await loadRazorpayCheckout();
        const options = {
          key: data.keyId,
          amount: data.amount,
          currency: data.currency,
          name: 'Croma Store',
          description: 'Order payment',
          order_id: data.orderId,
          prefill: { name: billingData.customerName, email: billingData.email, contact: billingData.phone },
          handler: async (payment) => {
            try {
              const verifyResponse = await fetch('/api/payments/razorpay/verify', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payment)
              });
              const verified = await readJsonResponse(verifyResponse);
              if (!verifyResponse.ok) throw new Error(verified?.error || 'Payment verification failed.');
              setCart([]);
              setOrderId(verified.order?.id || '');
              setCompletedOrder(verified.order || null);
              setCheckoutMessage(`Payment successful. Invoice ${verified.order?.invoiceNumber || verified.order?.id || 'created'}.`);
            } catch (error) {
              setCheckoutMessage(error.message);
            }
          },
          modal: { ondismiss: () => setCheckoutMessage('Payment was cancelled. Your cart is still available.') },
          theme: { color: '#d71920' }
        };
        new window.Razorpay(options).open();
        return;
      }

      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(data?.error || 'Unable to place your order right now.');
      }

      setCart([]);
      setOrderId(data.order?.id || '');
      setCompletedOrder(data.order || null);
      setCheckoutMessage(`Order confirmed! Your invoice number is ${data.order?.invoiceNumber || data.order?.id || 'on the way'}.`);
    } catch (error) {
      setCheckoutMessage(error.message);
    }
  };

  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0);
  const { subtotal, tax, delivery, total } = calculateTotals(cart);
  const featuredProducts = products.slice(0, 4);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Croma-inspired electronics</p>
          <h1>Elevated shopping for everyday tech</h1>
        </div>
        <nav className="nav-links">
          <span className="status-pill">{apiStatus}</span>
          <Link to="/">Home</Link>
          <Link to="/products">Products</Link>
          <Link to={user ? '/profile' : '/auth'}>{user ? `Hi, ${user.name}` : 'Login'}</Link>
          <button className="cart-pill" onClick={() => user ? setCartOpen(true) : requireSignedIn()}>Cart ({cartCount})</button>
        </nav>
      </header>

      <Routes>
        <Route path="/" element={<Home addToCart={addToCart} toggleWishlist={toggleWishlist} wishlist={wishlist} openProduct={openProduct} products={featuredProducts} loading={loading} onCategorySelect={handleCategorySelect} />} />
        <Route path="/products" element={<Products products={products} addToCart={addToCart} toggleWishlist={toggleWishlist} wishlist={wishlist} openProduct={openProduct} loading={loading} categories={categories} activeCategory={activeCategory} setActiveCategory={handleCategorySelect} searchTerm={searchTerm} setSearchTerm={handleSearchChange} sortBy={sortBy} setSortBy={handleSortChange} page={page} setPage={setPage} productMeta={productMeta} />} />
        <Route path="/checkout" element={<Checkout cart={cart} totals={{ subtotal, tax, delivery, total }} onPlaceOrder={placeOrder} checkoutMessage={checkoutMessage} orderId={orderId} completedOrder={completedOrder} user={user} />} />
        <Route path="/profile" element={<Profile user={user} onLogout={handleLogout} orderId={orderId} />} />
        <Route path="/auth" element={<Auth authMode={authMode} setAuthMode={setAuthMode} authForm={authForm} onChange={handleAuthChange} onSubmit={submitAuth} onVerifyOtp={verifyOtp} onResendOtp={resendOtp} otpStep={otpStep} authMessage={authMessage} authLoading={authLoading} />} />
      </Routes>

      {cartOpen && <div className="overlay" onClick={() => setCartOpen(false)} />}
      {cartOpen && (
        <aside className="cart-sidebar">
          <div className="cart-header">
            <h3>Your cart</h3>
            <button onClick={() => setCartOpen(false)}>Close</button>
          </div>
          {cart.length === 0 ? (
            <p className="empty-state">Your cart is empty. Add a few favorites to get started.</p>
          ) : (
            <div className="cart-items">
              {cart.map((item) => (
                <div key={item.id} className="cart-item">
                  <ProductImage src={item.image} alt={item.name} className="cart-item-image" />
                  <div>
                    <strong>{item.name}</strong>
                    <p className="cart-item-meta">Qty {item.qty}</p>
                  </div>
                  <div className="cart-quantity-controls">
                    <button onClick={() => updateCartQty(item.id, -1)}>-</button>
                    <span>Rs. {item.price * item.qty}</span>
                    <button onClick={() => updateCartQty(item.id, 1)}>+</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="cart-footer">
            <div className="cart-total">
              <span>Subtotal</span>
              <strong>Rs. {subtotal}</strong>
            </div>
            <div className="cart-total"><span>Delivery</span><strong>{delivery === 0 ? 'Free' : `Rs. ${delivery}`}</strong></div>
            <div className="cart-total"><span>Taxes</span><strong>Rs. {tax}</strong></div>
            <div className="cart-total cart-grand-total"><span>Total</span><strong>Rs. {total}</strong></div>
            <Link className="primary-btn" to="/checkout" onClick={() => setCartOpen(false)}>Checkout</Link>
          </div>
        </aside>
      )}

      {selectedProduct && (
        <div className="modal-backdrop" onClick={closeProduct}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3>{selectedProduct.name}</h3>
              <button onClick={closeProduct}>×</button>
            </div>
            <ProductImage src={selectedProduct.image} alt={selectedProduct.name} className="product-image modal-image" />
            <p>{selectedProduct.description}</p>
            <p><strong>Category:</strong> {selectedProduct.category}</p>
            <div className="product-footer">
              <strong>Rs. {selectedProduct.price}</strong>
              <button onClick={() => addToCart(selectedProduct)}>Add to cart</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Home({ addToCart, toggleWishlist, wishlist, openProduct, products, loading, onCategorySelect }) {
  return (
    <section className="home-page">
      <div className="hero-card">
        <div className="hero-copy">
          <p className="eyebrow">Curated electronics, crafted for modern living</p>
          <h2>Upgrade your setup with smart, premium essentials.</h2>
          <p>Discover premium phones, audio, gaming gear, and home tech in one beautifully tailored experience.</p>
          <div className="hero-actions">
            <Link className="primary-btn" to="/products">Explore products</Link>
            <Link className="secondary-btn" to="/checkout">Go to billing</Link>
          </div>
        </div>
        <div className="hero-stats">
          <div><strong>24h</strong><span>Express dispatch</span></div>
          <div><strong>4.9★</strong><span>Rated by buyers</span></div>
          <div><strong>Free</strong><span>Returns on select items</span></div>
        </div>
      </div>

      <div className="categories-row">
        {['Mobiles', 'Audio', 'Computing', 'Gaming'].map((category) => (
          <button key={category} className="category-pill" onClick={() => onCategorySelect(category)}>{category}</button>
        ))}
      </div>

      <div className="section-heading">
        <h3>Trending now</h3>
        <Link to="/products">View all</Link>
      </div>

      {loading ? <p>Loading featured products...</p> : (
        <div className="product-grid">
          {products.map((product) => (
            <article key={product.id} className="product-card">
              <span className="badge">{product.badge}</span>
              <button className={wishlist.includes(product.id) ? 'heart active' : 'heart'} onClick={() => toggleWishlist(product.id)}>♡</button>
              <ProductImage src={product.image} alt={product.name} className="product-image" />
              <div className="product-meta">
                <h3>{product.name}</h3>
                <p>{product.description}</p>
              </div>
              <div className="product-footer">
                <strong>Rs. {product.price}</strong>
                <div className="product-actions">
                  <button onClick={() => openProduct(product)}>Quick view</button>
                  <button onClick={() => addToCart(product)}>Add to cart</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Checkout({ cart, totals, onPlaceOrder, checkoutMessage, orderId, completedOrder, user }) {
  const [billingForm, setBillingForm] = useState({ customerName: user?.name || '', email: user?.email || '', phone: user?.phone === 'Not provided' ? '' : user?.phone || '', address: '', landmark: '', city: '', state: '', postalCode: '', paymentMethod: 'Cash on delivery', note: '' });

  useEffect(() => {
    if (user) {
      setBillingForm((prev) => ({ ...prev, customerName: user.name || prev.customerName, email: user.email || prev.email, phone: user.phone === 'Not provided' ? prev.phone : user.phone || prev.phone }));
    }
  }, [user]);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setBillingForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    onPlaceOrder(billingForm);
  };

  if (!user) {
    return (
      <section className="checkout-page">
        <div className="panel-card checkout-card">
          <h2>Sign in to check out</h2>
          <p>Your cart and checkout are available only to the account currently signed in.</p>
          <Link className="primary-btn" to="/auth">Go to login</Link>
        </div>
      </section>
    );
  }

  if (completedOrder) return <OrderInvoice order={completedOrder} />;

  return (
    <section className="checkout-page">
      <div className="panel-card checkout-card">
        <div className="section-heading">
          <h2>Secure checkout</h2>
          <span className="status-pill">Secure checkout</span>
        </div>

        {checkoutMessage && <div className={`checkout-status ${orderId ? 'success' : 'error'}`}>{checkoutMessage}</div>}

        <form className="billing-form" onSubmit={handleSubmit}>
          <h3>Contact details</h3>
          <div className="form-grid">
            <input name="customerName" value={billingForm.customerName} onChange={handleChange} placeholder="Full name" required />
            <input name="phone" type="tel" value={billingForm.phone} onChange={handleChange} placeholder="Mobile number" pattern="[0-9+ -]{8,}" required />
            <input className="full-width" name="email" type="email" value={billingForm.email} onChange={handleChange} placeholder="Email address" required />
          </div>
          <h3>Delivery address</h3>
          <div className="form-grid">
            <input className="full-width" name="address" value={billingForm.address} onChange={handleChange} placeholder="House / flat number, building, street" required />
            <input className="full-width" name="landmark" value={billingForm.landmark} onChange={handleChange} placeholder="Landmark (optional)" />
            <input name="city" value={billingForm.city} onChange={handleChange} placeholder="City" required />
            <input name="state" value={billingForm.state} onChange={handleChange} placeholder="State" required />
            <input name="postalCode" value={billingForm.postalCode} onChange={handleChange} placeholder="Postal / PIN code" required />
          </div>
          <h3>Payment method</h3>
          <select name="paymentMethod" value={billingForm.paymentMethod} onChange={handleChange}><option>Cash on delivery</option><option>UPI on delivery</option><option>Card on delivery</option><option value="Razorpay">Razorpay (UPI, card, netbanking)</option></select>
          <textarea name="note" value={billingForm.note} onChange={handleChange} placeholder="Delivery instructions (optional)" rows="3" />
          <button className="primary-btn" type="submit" disabled={cart.length === 0}>Place order securely</button>
        </form>

        <div className="summary-card">
          <h3>Order summary</h3>
          {cart.length === 0 ? (
            <p className="empty-state">Add products to your cart to continue.</p>
          ) : (
            cart.map((item) => (
              <div key={item.id} className="checkout-item">
                <span>{item.name} × {item.qty}</span>
                <strong>Rs. {item.price * item.qty}</strong>
              </div>
            ))
          )}
          <div className="checkout-item"><span>Subtotal</span><strong>Rs. {totals.subtotal}</strong></div>
          <div className="checkout-item"><span>Delivery</span><strong>{totals.delivery === 0 ? 'Free' : `Rs. ${totals.delivery}`}</strong></div>
          <div className="checkout-item"><span>Estimated tax</span><strong>Rs. {totals.tax}</strong></div>
          <div className="checkout-total"><span>Total payable</span><strong>Rs. {totals.total}</strong></div>
          <p className="checkout-note">Free delivery on orders above Rs. 500. You will receive an invoice after placing your order.</p>
        </div>
      </div>
    </section>
  );
}

function OrderInvoice({ order }) {
  return (
    <section className="checkout-page">
      <div className="panel-card invoice-card">
        <div className="invoice-header">
          <div><p className="eyebrow">Order confirmed</p><h2>Thank you for your order</h2><p>Invoice {order.invoiceNumber || order.id}</p></div>
          <button className="secondary-dark-btn" onClick={() => window.print()}>Print invoice</button>
        </div>
        <div className="invoice-grid">
          <div><strong>Bill to</strong><p>{order.customerName}<br />{order.email}<br />{order.phone}</p></div>
          <div><strong>Deliver to</strong><p>{order.address}{order.landmark ? `, ${order.landmark}` : ''}<br />{order.city}, {order.state} {order.postalCode}</p></div>
          <div><strong>Payment</strong><p>{order.paymentMethod}<br />Status: Order placed</p></div>
        </div>
        <div className="invoice-lines">
          {order.items.map((item) => <div className="checkout-item" key={item.id}><span>{item.name} × {item.qty}</span><strong>Rs. {item.price * item.qty}</strong></div>)}
          <div className="checkout-item"><span>Subtotal</span><strong>Rs. {order.subtotal}</strong></div>
          <div className="checkout-item"><span>Delivery</span><strong>{order.delivery === 0 ? 'Free' : `Rs. ${order.delivery}`}</strong></div>
          <div className="checkout-item"><span>Tax</span><strong>Rs. {order.tax}</strong></div>
          <div className="checkout-total"><span>Total paid</span><strong>Rs. {order.total}</strong></div>
        </div>
      </div>
    </section>
  );
}

function Auth({ authMode, setAuthMode, authForm, onChange, onSubmit, onVerifyOtp, onResendOtp, otpStep, authMessage, authLoading }) {
  return (
    <section className="auth-page">
      <div className="panel-card auth-card">
        <h2>{otpStep ? 'Verify OTP' : 'Sign in to continue'}</h2>
        <p>{otpStep ? 'Enter the code we sent so your account can be verified.' : 'Create an account or log in to manage orders and delivery preferences.'}</p>
        <div className="auth-switch">
          <button type="button" className={authMode === 'login' ? 'filter-btn active' : 'filter-btn'} onClick={() => setAuthMode('login')}>Login</button>
          <button type="button" className={authMode === 'register' ? 'filter-btn active' : 'filter-btn'} onClick={() => setAuthMode('register')}>Register</button>
        </div>

        {otpStep ? (
          <form className="auth-form" onSubmit={onVerifyOtp}>
            <input name="otp" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" value={authForm.otp} onChange={(event) => { event.target.value = event.target.value.replace(/\D/g, ''); onChange(event); }} placeholder="6-digit verification code" autoComplete="one-time-code" required />
            <button className="primary-btn" type="submit" disabled={authLoading}>{authLoading ? 'Verifying...' : 'Verify OTP'}</button>
            <button className="secondary-btn" type="button" onClick={onResendOtp} disabled={authLoading}>Resend code</button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={onSubmit}>
            {authMode === 'register' && <input name="name" value={authForm.name} onChange={onChange} placeholder="Full name" />}
            <input name="email" value={authForm.email} onChange={onChange} placeholder="Email" />
            {authMode === 'register' && <input name="phone" value={authForm.phone} onChange={onChange} placeholder="Phone number" />}
            <input name="password" type="password" value={authForm.password} onChange={onChange} placeholder="Password" />
            <button className="primary-btn" type="submit" disabled={authLoading}>{authLoading ? 'Working...' : authMode === 'login' ? 'Login' : 'Register'}</button>
          </form>
        )}

        {authMessage && <p className="auth-message">{authMessage}</p>}
      </div>
    </section>
  );
}

function Profile({ user, onLogout, orderId }) {
  if (!user) {
    return (
      <section className="profile-page">
        <div className="panel-card">
          <h2>Profile</h2>
          <p>Please log in to see your account details.</p>
          <Link className="primary-btn" to="/auth">Go to login</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="profile-page">
      <div className="panel-card">
        <h2>My Profile</h2>
        <p>Welcome back, your account is ready for orders and delivery updates.</p>
        <div className="profile-grid">
          <div>
            <strong>Name</strong>
            <p>{user.name}</p>
          </div>
          <div>
            <strong>Email</strong>
            <p>{user.email}</p>
          </div>
          <div>
            <strong>Phone</strong>
            <p>{user.phone}</p>
          </div>
        </div>
        {orderId && <div className="checkout-status success">Latest order: {orderId}</div>}
        <button className="primary-btn" onClick={onLogout}>Logout</button>
      </div>
    </section>
  );
}

function Products({ products, addToCart, toggleWishlist, wishlist, openProduct, loading, categories, activeCategory, setActiveCategory, searchTerm, setSearchTerm, sortBy, setSortBy, page, setPage, productMeta }) {
  return (
    <section className="products-page">
      <div className="section-heading">
        <h2>Product library</h2>
        <p>Search, sort, and browse premium tech with effortless filters.</p>
      </div>

      <div className="toolbar">
        <input
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Search by name, category, or feature"
        />
        <div className="filter-row">
          {categories.map((category) => (
            <button
              key={category}
              className={activeCategory === category ? 'filter-btn active' : 'filter-btn'}
              onClick={() => setActiveCategory(category)}
            >
              {category}
            </button>
          ))}
        </div>
        <div className="toolbar-actions">
          <label className="sort-select">
            <span>Sort by</span>
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="featured">Featured</option>
              <option value="price_asc">Price: Low to high</option>
              <option value="price_desc">Price: High to low</option>
              <option value="newest">Newest</option>
              <option value="rating">Top rated</option>
            </select>
          </label>
          <span className="result-pill">{productMeta.totalItems} products</span>
        </div>
      </div>

      {loading ? <p>Loading products...</p> : (
        products.length === 0 ? (
          <p className="empty-state">No products match your search yet. Try another keyword or category.</p>
        ) : (
          <>
            <div className="product-grid">
              {products.map((product) => (
                <article key={product.id} className="product-card">
                  <span className="badge">{product.badge}</span>
                  <button className={wishlist.includes(product.id) ? 'heart active' : 'heart'} onClick={() => toggleWishlist(product.id)}>♡</button>
                  <ProductImage src={product.image} alt={product.name} className="product-image" />
                  <div className="product-meta">
                    <h3>{product.name}</h3>
                    <p>{product.description}</p>
                  </div>
                  <div className="product-footer">
                    <strong>Rs. {product.price}</strong>
                    <div className="product-actions">
                      <button onClick={() => openProduct(product)}>Quick view</button>
                      <button onClick={() => addToCart(product)}>Add to cart</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="pagination">
              <button disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
              <span>Page {page} of {productMeta.totalPages}</span>
              <button disabled={page >= productMeta.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
            </div>
          </>
        )
      )}
    </section>
  );
}

export default App;
