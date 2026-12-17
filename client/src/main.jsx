import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShoppingBag, Menu, X, Plus, Minus, ArrowRight, CheckCircle2, ShieldCheck, Truck, RotateCcw } from 'lucide-react';
import './style.css';

const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);

function App() {
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState(() => JSON.parse(localStorage.getItem('stylecart-cart') || '[]'));
  const [cartOpen, setCartOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [category, setCategory] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [success, setSuccess] = useState(null);

  useEffect(() => { fetch('/api/products').then(r => r.json()).then(setProducts).catch(() => setNotice('Could not load products. Start the Node server and refresh.')); }, []);
  useEffect(() => { localStorage.setItem('stylecart-cart', JSON.stringify(cart)); }, [cart]);

  const filtered = category === 'ALL' ? products : products.filter(p => p.category === category);
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const total = useMemo(() => cart.reduce((sum, item) => {
    const product = products.find(p => p.id === item.id); return sum + (product ? product.price * item.quantity : 0);
  }, 0), [cart, products]);

  function add(product) {
    setSuccess(null); setNotice('');
    setCart(old => {
      const found = old.find(i => i.id === product.id);
      if (found) return old.map(i => i.id === product.id ? { ...i, quantity: Math.min(10, i.quantity + 1) } : i);
      return [...old, { id: product.id, quantity: 1 }];
    });
    setCartOpen(true);
  }
  function changeQty(id, delta) {
    setCart(old => old.map(i => i.id === id ? { ...i, quantity: i.quantity + delta } : i).filter(i => i.quantity > 0));
  }

  async function payNow() {
    if (!cart.length || busy) return;
    setBusy(true); setNotice('');
    try {
      const orderResponse = await fetch('/api/create-order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: cart })
      });
      const order = await orderResponse.json();
      if (!orderResponse.ok) throw new Error(order.message || 'Unable to start checkout.');

      if (!window.Razorpay) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script'); script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          script.onload = resolve; script.onerror = () => reject(new Error('Could not load Razorpay Checkout. Check your internet connection.'));
          document.body.appendChild(script);
        });
      }

      const options = {
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'StyleCart',
        description: 'Fashion order',
        order_id: order.orderId,
        theme: { color: '#243c32' },
        prefill: {},
        handler: async (response) => {
          try {
            const verifyResponse = await fetch('/api/verify-payment', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(response)
            });
            const result = await verifyResponse.json();
            if (!verifyResponse.ok || !result.success) throw new Error(result.message || 'Payment verification failed.');
            setSuccess({ paymentId: result.paymentId, orderId: result.orderId });
            setCart([]); setCartOpen(false);
          } catch (err) { setNotice(err.message); }
        },
        modal: { ondismiss: () => setNotice('Checkout closed. Your cart is still saved.') }
      };
      const checkout = new window.Razorpay(options);
      checkout.on('payment.failed', (response) => setNotice(response.error?.description || 'Payment failed. Please try again.'));
      checkout.open();
    } catch (err) { setNotice(err.message); }
    finally { setBusy(false); }
  }

  return <>
    <div className="announcement">COMPLIMENTARY SHIPPING ON ORDERS ABOVE ₹1,999</div>
    <header className="header">
      <button className="icon-btn mobile-only" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle menu">{mobileMenu ? <X/> : <Menu/>}</button>
      <a className="logo" href="#home">STYLE<span>CART</span><small>EVERYDAY, ELEVATED</small></a>
      <nav className={mobileMenu ? 'nav nav-open' : 'nav'}>
        <a href="#shop" onClick={() => setMobileMenu(false)}>SHOP</a><a href="#shop" onClick={() => {setCategory('WOMEN');setMobileMenu(false)}}>WOMEN</a><a href="#shop" onClick={() => {setCategory('MEN');setMobileMenu(false)}}>MEN</a><a href="#story" onClick={() => setMobileMenu(false)}>OUR STORY</a>
      </nav>
      <button className="bag-btn" onClick={() => setCartOpen(true)} aria-label="Open shopping bag"><ShoppingBag size={19}/><span>BAG ({count})</span></button>
    </header>

    <main>
      <section className="hero" id="home">
        <img className="hero-img" src="https://images.unsplash.com/photo-1483985988355-763728e1935b?w=1800&q=90" alt="Modern everyday fashion collection"/>
        <div className="hero-shade"></div>
        <div className="hero-copy"><p className="eyebrow light">THE EVERYDAY EDIT — 2026</p><h1>Less, but<br/><em>better.</em></h1><p>Thoughtful pieces. Effortless days.<br/>A wardrobe that feels like you.</p><a href="#shop" className="light-link">DISCOVER THE COLLECTION <ArrowRight size={16}/></a></div>
        <div className="hero-index">01 / 03</div>
      </section>

      <section className="intro" id="story"><p className="eyebrow">MADE FOR YOUR EVERY DAY</p><h2>Good style is never<br/><em>complicated.</em></h2><p>Versatile essentials, considered details and pieces you’ll reach for again and again.</p></section>

      <section className="shop-section" id="shop">
        <div className="section-top"><div><p className="eyebrow">CURATED FOR YOU</p><h2>The collection<span>.</span></h2></div><p className="product-count">{filtered.length} PIECES</p></div>
        <div className="filters">{['ALL','WOMEN','MEN','FOOTWEAR','ACCESSORIES'].map(c => <button key={c} className={category === c ? 'filter active' : 'filter'} onClick={() => setCategory(c)}>{c}</button>)}</div>
        <div className="product-grid">{filtered.map((p, index) => <article className="product" key={p.id}>
          <div className="product-image"><img src={p.image} alt={p.name}/><span className="product-number">0{index + 1}</span><button className="quick-add" onClick={() => add(p)}><Plus size={15}/> QUICK ADD</button></div>
          <div className="product-info"><div><p className="product-category">{p.category}</p><h3>{p.name}</h3><p className="product-desc">{p.description}</p></div><strong>{money(p.price)}</strong></div>
        </article>)}</div>
        {!filtered.length && <p className="empty-products">Loading the collection…</p>}
      </section>

      <section className="banner"><div><p className="eyebrow light">THE STYLECART PROMISE</p><h2>Wear what<br/><em>moves you.</em></h2><a href="#shop" className="light-link">SHOP THE EDIT <ArrowRight size={16}/></a></div><img src="https://images.unsplash.com/photo-1529139574466-a303027c1d8b?w=1200&q=85" alt="Fashion editorial"/></section>
      <section className="benefits"><div><Truck/><h3>Complimentary delivery</h3><p>On orders above ₹1,999</p></div><div><ShieldCheck/><h3>Secure checkout</h3><p>Payments powered by Razorpay</p></div><div><RotateCcw/><h3>Easy returns</h3><p>7-day return window (demo policy)</p></div></section>
    </main>

    <footer><a className="logo footer-logo" href="#home">STYLE<span>CART</span><small>EVERYDAY, ELEVATED</small></a><p>Thoughtful style for everyday living.</p><small>© 2026 STYLECART. DEMO STORE.</small></footer>

    {cartOpen && <div className="overlay" onMouseDown={e => {if(e.target === e.currentTarget) setCartOpen(false)}}><aside className="cart-drawer"><div className="drawer-head"><div><p className="eyebrow">YOUR SELECTION</p><h2>Your bag <span>({count})</span></h2></div><button className="icon-btn" onClick={() => setCartOpen(false)} aria-label="Close bag"><X/></button></div>
      {!cart.length ? <div className="empty-cart"><ShoppingBag size={34}/><h3>Your bag is waiting.</h3><p>Find something you’ll love wearing.</p><button className="dark-button" onClick={() => setCartOpen(false)}>CONTINUE SHOPPING</button></div> : <>
        <div className="cart-items">{cart.map(item => {const p = products.find(x => x.id === item.id); if(!p) return null; return <div className="cart-item" key={item.id}><img src={p.image} alt={p.name}/><div className="cart-item-info"><p>{p.name}</p><strong>{money(p.price)}</strong><div className="qty"><button onClick={() => changeQty(item.id,-1)} aria-label="Decrease quantity"><Minus size={13}/></button><span>{item.quantity}</span><button onClick={() => changeQty(item.id,1)} aria-label="Increase quantity"><Plus size={13}/></button></div></div></div>})}</div>
        <div className="cart-bottom"><div className="subtotal"><span>SUBTOTAL</span><strong>{money(total)}</strong></div><p>Shipping and taxes calculated at checkout.</p><button className="dark-button pay-button" disabled={busy} onClick={payNow}>{busy ? 'PLEASE WAIT…' : <>SECURE CHECKOUT <ArrowRight size={16}/></>}</button><div className="secure-note"><ShieldCheck size={14}/> SECURE PAYMENT BY RAZORPAY</div></div>
      </>}
    </aside></div>}

    {notice && <div className="toast" role="alert"><span>{notice}</span><button onClick={() => setNotice('')}><X size={16}/></button></div>}
    {success && <div className="success-overlay"><div className="success-card"><CheckCircle2 size={48}/><p className="eyebrow">PAYMENT VERIFIED</p><h2>Thank you<br/><em>for your order.</em></h2><p>Your Razorpay payment signature was verified successfully.</p><div className="payment-ref"><span>PAYMENT ID</span><strong>{success.paymentId}</strong></div><div className="payment-ref"><span>ORDER ID</span><strong>{success.orderId}</strong></div><button className="dark-button" onClick={() => setSuccess(null)}>CONTINUE SHOPPING</button></div></div>}
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
