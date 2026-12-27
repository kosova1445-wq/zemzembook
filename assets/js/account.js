const ACC_SB_URL = 'https://www.zemzem.al/native-api-stage';
const ACC_SB_KEY = 'zemzem-native-public';
const ACC_SESSION_KEY = 'zemzem_customer_session';

let accSession = null;
let accProfile = null;
let accAddresses = [];
let accOrders = [];
let accEntitlements = [];
let accRecoveryMode = false;

const aq = (s) => document.querySelector(s);
const aqq = (s) => [...document.querySelectorAll(s)];
const aesc = (v) => String(v ?? '').replace(/[&<>'"]/g, (m) => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]));
const amoney = (n) => `${Number(n || 0).toFixed(2)} €`;
const adate = (v) => v ? new Intl.DateTimeFormat('sq-AL', {dateStyle:'medium', timeStyle:'short'}).format(new Date(v)) : '—';
const aday = (v) => v ? new Intl.DateTimeFormat('sq-AL', {dateStyle:'medium'}).format(new Date(v)) : 'Pa afat';
const statusLabels = {pending:'Në pritje',processing:'Në përpunim',paid:'E paguar',confirmed:'E konfirmuar',shipped:'E dërguar',delivered:'E dorëzuar',cancelled:'E anuluar',refunded:'E rimbursuar',failed:'E dështuar'};
const authErrors = {
  'Invalid login credentials':'Emaili ose fjalëkalimi nuk është i saktë.',
  'Email not confirmed':'Emaili nuk është verifikuar ende. Kontrollo mesazhin që të kemi dërguar.',
  'User already registered':'Ky email është regjistruar më parë.',
  'Password should be at least 6 characters':'Fjalëkalimi duhet të ketë së paku 8 karaktere.'
};
const friendlyError = (error) => authErrors[String(error?.message || error)] || String(error?.message || error || 'Ndodhi një gabim. Provo përsëri.');

function setBusy(form, busy, busyText) {
  const btn = form?.querySelector('button[type="submit"]');
  if (!btn) return;
  if (busy) btn.dataset.label = btn.textContent;
  btn.disabled = busy;
  btn.textContent = busy ? busyText : (btn.dataset.label || btn.textContent);
  form?.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function msg(text, error = false) {
  const el = aq('#authMsg');
  if (!el) return;
  el.textContent = text;
  el.className = `account-msg${error ? ' error' : ''}`;
  el.hidden = false;
}

function toast(text, error = false) {
  const el = aq('#accountToast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  el.style.background = error ? '#9b3f3a' : '';
  clearTimeout(window.__acct);
  window.__acct = setTimeout(() => {
    el.hidden = true;
    el.style.background = '';
  }, 2800);
}

function storeSession(d) {
  if (!d?.access_token) return;
  accSession = {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (Number(d.expires_in) || 3600),
    user: d.user || null
  };
  localStorage.setItem(ACC_SESSION_KEY, JSON.stringify(accSession));
}

function loadStored() {
  try { accSession = JSON.parse(localStorage.getItem(ACC_SESSION_KEY) || 'null'); }
  catch { accSession = null; }
}

function clearStored() {
  accSession = null;
  localStorage.removeItem(ACC_SESSION_KEY);
}

async function araw(path, {method = 'GET', body, token, headers = {}} = {}) {
  const h = {apikey: ACC_SB_KEY, ...headers};
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  const r = await fetch(ACC_SB_URL + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store'
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) throw new Error(data?.message || data?.msg || data?.error_description || data?.error || `HTTP ${r.status}`);
  return data;
}

async function refreshAcc() {
  if (!accSession?.refresh_token) throw new Error('Sesioni ka skaduar');
  const d = await araw('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: {refresh_token: accSession.refresh_token}
  });
  storeSession(d);
}

async function ensureAcc() {
  if (!accSession) return false;
  if ((accSession.expires_at || 0) - Math.floor(Date.now() / 1000) < 90) {
    try { await refreshAcc(); }
    catch { clearStored(); return false; }
  }
  return true;
}

async function aapi(path, {method = 'GET', body, prefer} = {}) {
  if (!await ensureAcc()) throw new Error('Duhet të hysh në llogari.');
  const headers = {};
  if (prefer) headers.Prefer = prefer;
  return araw('/rest/v1/' + path, {method, body, token: accSession.access_token, headers});
}

async function aedge(name, body = {}) {
  if (!await ensureAcc()) throw new Error('Duhet të hysh në llogari.');
  const r = await fetch(`${ACC_SB_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      apikey: ACC_SB_KEY,
      Authorization: `Bearer ${accSession.access_token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    cache: 'no-store'
  });
  const text = await r.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!r.ok) {
    const code = String(data?.error || data?.message || `HTTP ${r.status}`);
    const labels = {
      DOWNLOAD_LIMIT_REACHED: 'E ke arritur limitin e shkarkimeve.',
      ENTITLEMENT_EXPIRED: 'Qasja për këtë eBook ka skaduar.',
      ENTITLEMENT_INACTIVE: 'Qasja për këtë eBook nuk është aktive.',
      ORDER_NOT_PAID: 'Pagesa e këtij eBook-u nuk është konfirmuar.',
      EBOOK_FILE_NOT_AVAILABLE: 'Skedari i këtij eBook-u nuk është i disponueshëm.',
      DOWNLOAD_TOO_FAST: 'Prit pak sekonda para shkarkimit tjetër.'
    };
    throw new Error(labels[code] || code);
  }
  return data;
}

function parseAuthHash() {
  if (!location.hash.includes('access_token=')) return;
  const p = new URLSearchParams(location.hash.slice(1));
  const access_token = p.get('access_token');
  const refresh_token = p.get('refresh_token');
  const expires_in = Number(p.get('expires_in') || 3600);
  if (access_token) {
    accRecoveryMode = p.get('type') === 'recovery';
    storeSession({access_token, refresh_token, expires_in, user: null});
    history.replaceState({}, '', location.pathname + location.search);
  }
}


const ACC_FREE_PENDING='zemzem_pending_free_ebook';
function requestedFreeEbook(){
  const params=new URLSearchParams(location.search);
  if(params.has('view'))return null;
  const valid=id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id||''));
  const explicit=params.get('free_ebook');
  if(explicit)return valid(explicit)?explicit:null;
  try{const p=JSON.parse(localStorage.getItem(ACC_FREE_PENDING)||'null');if(valid(p?.id)&&Number.isFinite(p?.at)&&Date.now()-p.at>=0&&Date.now()-p.at<24*60*60*1000)return p.id}catch{}
  return null;
}
function showAuth() {
  aq('#authPanel').hidden = false;
  aq('#accountPanel').hidden = true;
  if(requestedFreeEbook()){
    const h=aq('#authPanel .auth-copy h1'),p=aq('#authPanel .auth-copy p');
    if(h)h.textContent='Kyçu për ta marrë librin falas';
    if(p)p.textContent='Ke llogari? Hyr. Nëse nuk ke, regjistrohu falas dhe verifiko emailin për ta ruajtur librin në bibliotekën tënde.';
  }
}

function showAccount() {
  aq('#authPanel').hidden = true;
  aq('#accountPanel').hidden = false;
}

async function getUser() {
  const u = await araw('/auth/v1/user', {token: accSession.access_token});
  accSession.user = u;
  localStorage.setItem(ACC_SESSION_KEY, JSON.stringify(accSession));
  return u;
}

async function loadAccount() {
  if (accRecoveryMode) {
    showAuth();
    aq('#loginForm').hidden = true;
    aq('#signupForm').hidden = true;
    aq('#forgotForm').hidden = true;
    aq('#resetPasswordForm').hidden = false;
    aqq('[data-auth-tab]').forEach((x) => x.classList.remove('active'));
    return;
  }
  if (!await ensureAcc()) { showAuth(); return; }
  try {
    const user = await getUser();
    if (!user?.id) throw new Error('Sesioni nuk është valid.');
    const freeId=requestedFreeEbook();
    if(freeId){location.replace('ebook.html?id='+encodeURIComponent(freeId)+'&claim=1');return;}
    showAccount();
    aq('#customerEmail').textContent = user.email || '';
    await Promise.all([loadProfile(), loadOrders(), loadAddresses(), loadWishlist(), loadMyEbooks(), loadEbookCenter()]);
    aq('#welcomeTitle').textContent = accProfile?.first_name ? `Përshëndetje, ${accProfile.first_name}` : 'Llogaria ime';
    const avatar = aq('#customerAvatar');
    if (avatar) {
      const initials = [accProfile?.first_name, accProfile?.last_name].filter(Boolean).map(v => String(v).trim().charAt(0).toUpperCase()).join('').slice(0,2);
      avatar.textContent = initials || String(user.email || 'ZZ').charAt(0).toUpperCase();
    }
    openRequestedView();
  } catch (e) {
    clearStored();
    showAuth();
    msg(e.message, true);
  }
}

async function loadProfile() {
  const rows = await aapi(`profiles?id=eq.${accSession.user.id}&select=*`);
  accProfile = rows?.[0] || {id: accSession.user.id};
  aq('#profileFirst').value = accProfile.first_name || '';
  aq('#profileLast').value = accProfile.last_name || '';
  aq('#profilePhone').value = accProfile.phone || '';
}

async function loadOrders() {
  accOrders = await aapi(`customer_orders?user_id=eq.${accSession.user.id}&select=*&order=created_at.desc&limit=100`) || [];
  const box = aq('#ordersList');
  if (!accOrders.length) {
    box.innerHTML = '<div class="empty-state">Ende nuk ke porosi të lidhura me këtë llogari.</div>';
    return;
  }
  box.innerHTML = accOrders.map((o) => `
    <article class="order-card">
      <div class="order-card-top">
        <div><strong>${aesc(o.order_number)}</strong><div class="order-meta"><span>${adate(o.created_at)}</span><span>${aesc((o.payment_method || '').toUpperCase())}</span><span>${amoney(o.total)}</span></div></div>
        <span class="status-chip status-${aesc(o.order_status)}">${aesc(statusLabels[o.order_status] || o.order_status || 'Në pritje')}</span>
      </div>
      ${o.tracking_number ? `<div class="order-meta"><strong>Gjurmimi:</strong> ${aesc(o.shipping_carrier || '')} <span class="tracking-number">${aesc(o.tracking_number)}</span></div>` : ''}
      <div class="order-card-actions"><button class="text-btn" data-order-detail="${o.id}">Shiko artikujt</button><button class="text-btn" data-order-invoice="${o.id}">Fatura / PDF</button><button class="text-btn" data-order-buyagain="${o.id}">Blej përsëri</button></div>
      <div id="od-${o.id}" hidden></div>
    </article>`).join('');
  aqq('[data-order-detail]').forEach((b) => b.onclick = () => toggleOrderItems(b.dataset.orderDetail));
  aqq('[data-order-invoice]').forEach((b) => b.onclick = () => openProfessionalCustomerInvoice(b.dataset.orderInvoice));
  aqq('[data-order-buyagain]').forEach((b) => b.onclick = () => buyAgainOrder(b.dataset.orderBuyagain, b));
}

async function buyAgainOrder(id, button) {
  const old = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Duke shtuar…'; }
  try {
    const items = await aapi(`order_items?order_id=eq.${encodeURIComponent(id)}&select=book_id,quantity&order=created_at.asc`) || [];
    if (!items.length) throw new Error('Kjo porosi nuk ka artikuj për t’u shtuar.');
    const current = (() => { try { const x = JSON.parse(localStorage.getItem('zemzem_cart') || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } })();
    const map = new Map(current.map(x => [String(x.id), Number(x.qty || 0)]));
    for (const it of items) {
      const key = String(it.book_id || '');
      if (!key) continue;
      map.set(key, Math.min(20, (map.get(key) || 0) + Number(it.quantity || 1)));
    }
    const next = [...map.entries()].map(([id, qty]) => ({id, qty}));
    localStorage.setItem('zemzem_cart', JSON.stringify(next));
    try { window.ZemZemStore?.setCart?.(next); } catch {}
    toast('Artikujt u shtuan përsëri në shportë');
    setTimeout(() => { location.href = 'checkout.html'; }, 500);
  } catch (err) {
    toast(err.message || 'Buy Again dështoi.', true);
    if (button) { button.disabled = false; button.textContent = old || 'Blej përsëri'; }
  }
}

async function ensureProfessionalInvoiceModule() {
  if (window.ZemZemInvoice?.printCustomerInvoice) return true;
  const existing = document.querySelector('script[data-professional-invoice-loader]');
  if (existing) {
    await new Promise((resolve) => {
      if (window.ZemZemInvoice?.printCustomerInvoice) return resolve();
      existing.addEventListener('load', resolve, {once:true});
      existing.addEventListener('error', resolve, {once:true});
      setTimeout(resolve, 4000);
    });
    return !!window.ZemZemInvoice?.printCustomerInvoice;
  }
  await new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'assets/js/invoice-professional.js?v=3';
    s.dataset.professionalInvoiceLoader = '1';
    s.onload = resolve;
    s.onerror = resolve;
    document.head.appendChild(s);
  });
  return !!window.ZemZemInvoice?.printCustomerInvoice;
}

async function openProfessionalCustomerInvoice(id) {
  const ok = await ensureProfessionalInvoiceModule();
  if (!ok) {
    toast('Fatura profesionale nuk u ngarkua. Rifresko faqen dhe provo përsëri.', true);
    return;
  }
  return window.ZemZemInvoice.printCustomerInvoice(id);
}

async function printCustomerInvoice(id) {
  const o = accOrders.find((row) => String(row.id) === String(id));
  if (!o) return;

  // Open the tab immediately from the click event so browsers do not block it.
  // Do not pass "noopener" to window.open here: some browsers return null while
  // still opening an about:blank tab, which leaves the invoice completely blank.
  const popup = window.open('', '_blank');
  if (!popup) {
    toast('Lejo dritaret pop-up për ZemZem që të hapet fatura.', true);
    return;
  }

  popup.document.write('<!doctype html><html lang="sq"><head><meta charset="utf-8"><title>Duke përgatitur faturën…</title></head><body style="font:14px Arial,sans-serif;padding:32px;color:#203847">Duke përgatitur faturën…</body></html>');
  popup.document.close();

  try {
    const items = await aapi(`order_items?order_id=eq.${encodeURIComponent(id)}&select=title,sku,quantity,unit_price,line_total&order=created_at.asc`) || [];
    const rows = items.map((i) => `<tr><td><strong>${aesc(i.title)}</strong><br><small>${aesc(i.sku||'')}</small></td><td>${Number(i.quantity||0)}</td><td>${amoney(i.unit_price)}</td><td>${amoney(i.line_total)}</td></tr>`).join('');
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="sq"><head><meta charset="utf-8"><title>${aesc(o.order_number)} — ZemZem</title><style>body{font:14px Arial,sans-serif;color:#203847;margin:0;padding:38px}.head{display:flex;justify-content:space-between;gap:30px;border-bottom:3px solid #203847;padding-bottom:18px}.brand{font-size:30px;font-weight:900;color:#159da8}.muted{color:#697880}.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:25px 0}.box{border:1px solid #dfe5e7;border-radius:10px;padding:16px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:12px 8px;border-bottom:1px solid #e5eaec}th{font-size:11px;text-transform:uppercase}.totals{margin:22px 0 0 auto;width:min(360px,100%)}.line{display:flex;justify-content:space-between;padding:7px 0}.total{font-size:20px;font-weight:900;border-top:2px solid #203847;margin-top:7px;padding-top:12px}.note{margin-top:30px;padding:12px;background:#f6f8f8;border-radius:8px;font-size:12px}.print{margin-bottom:22px;padding:11px 18px;border:0;border-radius:8px;background:#203847;color:#fff;font-weight:800;cursor:pointer}@media print{.print{display:none}body{padding:0}}</style></head><body><button class="print" onclick="window.print()">Printo / Ruaj PDF</button><div class="head"><div><div class="brand">ZEMZEM</div><div class="muted">Dokument i porosisë</div></div><div><strong>${aesc(o.order_number)}</strong><br><span class="muted">${adate(o.created_at)}</span></div></div><div class="grid"><div class="box"><strong>Klienti</strong><p>${aesc(o.first_name||'')} ${aesc(o.last_name||'')}<br>${aesc(o.guest_email||'')}<br>${aesc(o.phone||'')}</p></div><div class="box"><strong>Dërgesa</strong><p>${aesc(o.address_line1||'')}<br>${aesc(o.postal_code||'')} ${aesc(o.city||'')} · ${aesc(o.country_code||'')}</p></div></div><table><thead><tr><th>Artikulli</th><th>Sasia</th><th>Çmimi</th><th>Gjithsej</th></tr></thead><tbody>${rows}</tbody></table><div class="totals"><div class="line"><span>Librat</span><strong>${amoney(o.subtotal)}</strong></div><div class="line"><span>Zbritjet</span><strong>− ${amoney(Number(o.discount_amount||0)+Number(o.payment_discount_amount||0))}</strong></div><div class="line"><span>Transporti & tarifat</span><strong>${amoney(Number(o.shipping_amount||0)+Number(o.cod_fee||0))}</strong></div><div class="line total"><span>Totali</span><span>${amoney(o.total)}</span></div></div><div class="note">Ky është dokument i porosisë nga ZemZem.al. Fatura fiskale lëshohet sipas konfigurimit fiskal të biznesit.</div></body></html>`);
    popup.document.close();
    try { popup.opener = null; } catch {}
  } catch (e) {
    try { popup.close(); } catch {}
    toast(e.message, true);
  }
}

async function toggleOrderItems(id) {
  const box = aq('#od-' + id);
  if (!box) return;
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = '<p>Duke ngarkuar…</p>';
  try {
    const [items, history] = await Promise.all([
      aapi(`order_items?order_id=eq.${encodeURIComponent(id)}&select=title,sku,quantity,unit_price,line_total&order=created_at.asc`),
      aapi(`order_status_history?order_id=eq.${encodeURIComponent(id)}&select=old_status,new_status,created_at&order=created_at.asc`)
    ]);
    box.innerHTML = `<div class="order-lines">${(items || []).map((i) => `<p><strong>${aesc(i.title)}</strong> — ${i.quantity} × ${amoney(i.unit_price)} = ${amoney(i.line_total)}</p>`).join('')}</div><div class="order-history">${(history || []).map((h) => `<small>${adate(h.created_at)} · ${aesc(h.new_status)}</small>`).join('<br>')}</div>`;
  } catch (e) {
    box.innerHTML = `<p>${aesc(e.message)}</p>`;
  }
}

function entitlementRank(e) {
  const expired = e.access_expires_at && new Date(e.access_expires_at) <= new Date();
  const remaining = Math.max(0, Number(e.max_downloads || 0) - Number(e.downloads_used || 0));
  return (e.is_active && !expired && remaining > 0 ? 1000000 : 0) + remaining * 1000 + new Date(e.created_at || 0).getTime() / 1e13;
}

function dedupeEntitlements(rows) {
  const map = new Map();
  for (const e of rows || []) {
    const key = String(e.ebook_id);
    const old = map.get(key);
    if (!old || entitlementRank(e) > entitlementRank(old)) map.set(key, e);
  }
  return [...map.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

async function loadMyEbooks() {
  const root = aq('#myEbooksList');
  if (!root || !accSession?.user?.id) return;
  try {
    const rows = await aapi(`ebook_entitlements?user_id=eq.${encodeURIComponent(accSession.user.id)}&select=id,ebook_id,ebook_order_id,max_downloads,downloads_used,access_expires_at,is_active,created_at&order=created_at.desc`) || [];
    accEntitlements = dedupeEntitlements(rows);
    if (!accEntitlements.length) {
      root.innerHTML = '<div class="empty-state"><strong>Ende nuk ke eBook të blerë.</strong><br><a href="ebooks.html">Shfleto katalogun eBook →</a></div>';
      return;
    }
    const ids = [...new Set(accEntitlements.map((e) => String(e.ebook_id)))];
    let books = [];
    try {
      books = await aapi(`ebooks?id=in.(${ids.join(',')})&select=id,title,author_name,cover_url,status`);
    } catch {}
    if (!books?.length) {
      try {
        books = await araw(`/rest/v1/storefront_ebooks?id=in.(${ids.join(',')})&select=id,title,author_name,cover_url,status`, {headers:{apikey:ACC_SB_KEY}});
      } catch { books = []; }
    }
    const map = new Map((books || []).map((b) => [String(b.id), b]));
    root.innerHTML = accEntitlements.map((e) => {
      const b = map.get(String(e.ebook_id)) || {};
      const used = Number(e.downloads_used || 0);
      const max = Number(e.max_downloads || 0);
      const remaining = Math.max(0, max - used);
      const expired = e.access_expires_at && new Date(e.access_expires_at) <= new Date();
      const disabled = !e.is_active || expired || remaining <= 0;
      let label = 'Shkarko';
      if (!e.is_active) label = 'Qasja joaktive';
      else if (expired) label = 'Qasja skadoi';
      else if (remaining <= 0) label = 'Limiti u arrit';
      return `<article class="wish-card ebook-owned-card" style="align-items:center;margin-bottom:12px"><div class="wish-main">${b.cover_url ? `<img class="book-thumb" src="${aesc(b.cover_url)}" alt="${aesc(b.title || 'eBook')}">` : '<div class="book-thumb" style="display:grid;place-items:center;font-size:11px">eBook</div>'}<div><strong>${aesc(b.title || 'eBook')}</strong><div>${aesc(b.author_name || 'ZemZem')}</div><div style="margin-top:6px;font-size:12px;color:#758189">⬇ ${remaining} nga ${max} shkarkime kanë mbetur · ${e.access_expires_at ? `Qasje deri ${aday(e.access_expires_at)}` : 'Pa afat skadimi'}</div></div></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><a class="btn btn-light compact" href="ebook.html?id=${encodeURIComponent(e.ebook_id)}">Detajet</a><a class="btn btn-primary compact" href="ebook-reader.html?entitlement=${encodeURIComponent(e.id)}" ${(!e.is_active||expired)?'aria-disabled="true" style="pointer-events:none;opacity:.5"':''}>📖 Lexo online</a><button class="btn btn-light compact" data-ebook-kindle="${e.id}" ${disabled ? 'disabled' : ''}>Dërgo në Kindle</button><button class="btn btn-light compact" data-ebook-download="${e.id}" ${disabled ? 'disabled' : ''}>${label}</button></div></article>`;
    }).join('');
    aqq('[data-ebook-download]').forEach((btn) => btn.onclick = () => downloadOwnedEbook(btn.dataset.ebookDownload, btn));
    aqq('[data-ebook-kindle]').forEach((btn) => btn.onclick = () => sendOwnedEbookToKindle(btn.dataset.ebookKindle, btn));
  } catch (err) {
    root.innerHTML = `<div class="empty-state">${aesc(err.message || 'Biblioteka eBook nuk mund të ngarkohet.')}</div>`;
  }
}

function nativeEbookDevice(){let v=localStorage.getItem('zemzem_ebook_device_id')||'';if(!/^[a-z0-9-]{16,160}$/i.test(v)){v=(crypto.randomUUID?crypto.randomUUID():'zz-'+Date.now()+'-'+Math.random().toString(36).slice(2));localStorage.setItem('zemzem_ebook_device_id',v)}return {device_id:v,device_label:(navigator.platform||'Pajisje')}}
async function downloadOwnedEbook(entitlementId, button) {
  const old = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Duke përgatitur…'; }
  try {
    const d = await aedge('ebook-download', {entitlement_id: entitlementId,...nativeEbookDevice()});
    if (!d?.url) throw new Error('Linku i shkarkimit nuk u krijua.');
    const a = document.createElement('a');
    a.href = d.url;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Download gati · ${Number(d.remaining_downloads || 0)} shkarkime kanë mbetur`);
    setTimeout(loadMyEbooks, 700);
  } catch (err) {
    toast(err.message || 'Shkarkimi dështoi.', true);
    if (button) { button.disabled = false; button.textContent = old || 'Shkarko'; }
  }
}

async function sendOwnedEbookToKindle(entitlementId, button) {
  const old = button?.textContent;
  const kindleTab = window.open('about:blank', '_blank');
  if (kindleTab) {
    try { kindleTab.opener = null; } catch {}
    kindleTab.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Send to Kindle</title></head><body style="font:15px Arial,sans-serif;padding:28px;color:#203847">Duke përgatitur EPUB-in për Kindle…</body></html>');
    kindleTab.document.close();
  }
  if (button) { button.disabled = true; button.textContent = 'Duke përgatitur EPUB…'; }
  try {
    const d = await aedge('ebook-download', {entitlement_id: entitlementId, format: 'epub',...nativeEbookDevice()});
    if (!d?.url) throw new Error('EPUB-i për Kindle nuk u krijua.');
    const a = document.createElement('a');
    a.href = d.url;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (kindleTab) kindleTab.location.href = 'https://www.amazon.com/sendtokindle';
    else window.open('https://www.amazon.com/sendtokindle', '_blank', 'noopener');
    toast(`EPUB-i u shkarkua · hape Amazon Send to Kindle dhe ngarkoje skedarin · ${Number(d.remaining_downloads || 0)} shkarkime kanë mbetur`);
    setTimeout(loadMyEbooks, 700);
  } catch (err) {
    if (kindleTab) try { kindleTab.close(); } catch {}
    const raw = String(err?.message || err || '');
    const message = /FILE|NOT_AVAILABLE|NOT_FOUND/i.test(raw)
      ? 'Ky eBook nuk ka EPUB aktiv. Ngarko versionin EPUB nga Admini.'
      : (raw || 'Dërgimi në Kindle dështoi.');
    toast(message, true);
    if (button) { button.disabled = false; button.textContent = old || '📖 Dërgo në Kindle'; }
  }
}

async function loadAddresses() {
  accAddresses = await aapi(`addresses?user_id=eq.${accSession.user.id}&select=*&order=is_default.desc,created_at.asc`) || [];
  renderAddresses();
}

function renderAddresses() {
  const box = aq('#addressList');
  box.innerHTML = accAddresses.length ? accAddresses.map((a) => `<article class="address-card"><div class="address-card-top"><div><strong>${aesc(a.label || 'Adresa')}</strong>${a.is_default ? ' <span class="status-chip">Kryesore</span>' : ''}<p>${aesc(a.first_name)} ${aesc(a.last_name)}<br>${aesc(a.address_line1)}${a.address_line2 ? '<br>' + aesc(a.address_line2) : ''}<br>${aesc(a.postal_code || '')} ${aesc(a.city)}, ${aesc(a.country_code)}<br>${aesc(a.phone)}</p></div></div><div class="address-actions"><button class="text-btn" data-edit-address="${a.id}">Edito</button><button class="text-btn" data-delete-address="${a.id}">Fshi</button></div></article>`).join('') : '<div class="empty-state">Nuk ke ruajtur ende adresë.</div>';
  aqq('[data-edit-address]').forEach((b) => b.onclick = () => editAddress(b.dataset.editAddress));
  aqq('[data-delete-address]').forEach((b) => b.onclick = () => deleteAddress(b.dataset.deleteAddress));
}

function openAddressForm() {
  aq('#addressForm').hidden = false;
  aq('#addressForm').scrollIntoView({behavior:'smooth', block:'center'});
}

function resetAddress() {
  aq('#addressForm').reset();
  aq('#addressId').value = '';
  aq('#addrCountry').value = 'KS';
  aq('#addrFirst').value = accProfile?.first_name || '';
  aq('#addrLast').value = accProfile?.last_name || '';
  aq('#addrPhone').value = accProfile?.phone || '';
}

function editAddress(id) {
  const a = accAddresses.find((x) => x.id === id);
  if (!a) return;
  aq('#addressId').value = a.id;
  aq('#addrFirst').value = a.first_name;
  aq('#addrLast').value = a.last_name;
  aq('#addrLine1').value = a.address_line1;
  aq('#addrLine2').value = a.address_line2 || '';
  aq('#addrCity').value = a.city;
  aq('#addrPostal').value = a.postal_code || '';
  aq('#addrCountry').value = a.country_code;
  aq('#addrPhone').value = a.phone;
  aq('#addrDefault').checked = !!a.is_default;
  openAddressForm();
}

async function deleteAddress(id) {
  if (!confirm('Ta fshij këtë adresë?')) return;
  try {
    await aapi(`addresses?id=eq.${id}`, {method:'DELETE'});
    await loadAddresses();
    toast('Adresa u fshi');
  } catch (e) { toast(e.message, true); }
}

async function loadWishlist() {
  const rows = await aapi(`wishlist_items?user_id=eq.${accSession.user.id}&select=book_id,created_at&order=created_at.desc`) || [];
  const cat = await araw('/rest/v1/storefront_books?select=id,title,author_name,price,cover_url', {headers:{apikey:ACC_SB_KEY}});
  const map = new Map((cat || []).map((b) => [String(b.id), b]));
  const box = aq('#wishlistList');
  box.innerHTML = rows.length ? rows.map((w) => {
    const b = map.get(String(w.book_id));
    return b ? `<article class="wish-card"><div class="wish-main">${b.cover_url ? `<img class="book-thumb" src="${aesc(b.cover_url)}" alt="">` : '<div class="book-thumb"></div>'}<div><strong>${aesc(b.title)}</strong><div>${aesc(b.author_name || '')} · ${amoney(b.price)}</div></div></div><div><a class="btn btn-light compact" href="product.html?id=${encodeURIComponent(w.book_id)}">Hap</a> <button class="text-btn" data-remove-wish="${w.book_id}">Hiq</button></div></article>` : '';
  }).join('') : '<div class="empty-state">Wishlist-i është bosh.</div>';
  aqq('[data-remove-wish]').forEach((b) => b.onclick = async () => {
    await aapi(`wishlist_items?user_id=eq.${accSession.user.id}&book_id=eq.${b.dataset.removeWish}`, {method:'DELETE'});
    await loadWishlist();
  });
}


async function redeemEbookGift(ev){
  ev?.preventDefault();
  const input=aq('#ebookGiftCode'),status=aq('#ebookGiftRedeemStatus'),form=aq('#ebookGiftRedeemForm');
  const code=String(input?.value||'').trim();
  if(!code)return;
  const btn=form?.querySelector('button[type="submit"]'),old=btn?.textContent;
  if(btn){btn.disabled=true;btn.textContent='Duke aktivizuar…'}
  if(status){status.hidden=true;status.textContent=''}
  try{
    const d=await aapi('rpc/redeem_ebook_gift',{method:'POST',body:{p_code:code}});
    if(status){status.hidden=false;status.classList.remove('error');status.textContent=d?.duplicate?'Ky eBook ishte tashmë aktiv në llogarinë tënde.':'Gift Code u aktivizua me sukses. eBook-u u shtua në bibliotekën tënde.'}
    if(input)input.value='';
    toast(d?.duplicate?'eBook-u është tashmë në bibliotekën tënde':'Gift Code u aktivizua');
    await Promise.all([loadMyEbooks(),loadEbookCenter()]);
  }catch(err){
    const raw=String(err?.message||err||'');
    let m='Gift Code nuk mund të aktivizohet.';
    if(/GIFT_CODE_NOT_FOUND/i.test(raw))m='Kodi nuk u gjet.';
    else if(/GIFT_CODE_NOT_ACTIVE/i.test(raw))m='Ky kod është përdorur ose nuk është më aktiv.';
    else if(/GIFT_CODE_EXPIRED/i.test(raw))m='Ky Gift Code ka skaduar.';
    else if(/GIFT_RECIPIENT_EMAIL_MISMATCH/i.test(raw))m='Ky Gift Code është caktuar për një email tjetër.';
    if(status){status.hidden=false;status.classList.add('error');status.textContent=m}
    toast(m,true);
  }finally{if(btn){btn.disabled=false;btn.textContent=old||'Aktivizo eBook'}}
}

async function loadEbookCenter(){
  if(!accSession?.user?.id)return;
  const wishBox=aq('#ebookWishlistList'),devBox=aq('#ebookDevicesList'),updBox=aq('#ebookUpdatesList');
  try{
    const [wish,books,overview]=await Promise.all([
      aapi(`ebook_wishlist?user_id=eq.${encodeURIComponent(accSession.user.id)}&select=ebook_id,created_at&order=created_at.desc`).catch(()=>[]),
      araw('/rest/v1/storefront_ebooks?select=id,title,author_name,price,cover_url,status',{headers:{apikey:ACC_SB_KEY}}).catch(()=>[]),
      aedge('ebook-experience',{action:'account_overview'}).catch(()=>({entitlements:[],devices:[],updates:[],preferences:null}))
    ]);
    const map=new Map((books||[]).map(b=>[String(b.id),b]));
    if(wishBox)wishBox.innerHTML=(wish||[]).length?(wish||[]).map(w=>{const b=map.get(String(w.ebook_id))||{};return `<article class="wish-card"><div class="wish-main">${b.cover_url?`<img class="book-thumb" src="${aesc(b.cover_url)}" alt="">`:'<div class="book-thumb"></div>'}<div><strong>${aesc(b.title||'eBook')}</strong><div>${aesc(b.author_name||'ZemZem')} · ${amoney(b.price||0)}</div></div></div><div><a class="btn btn-light compact" href="ebook.html?id=${encodeURIComponent(w.ebook_id)}">Hap</a> <button class="text-btn" data-remove-ebook-wish="${w.ebook_id}">Hiq</button></div></article>`}).join(''):'<div class="empty-state">Wishlist eBook është bosh.</div>';
    aqq('[data-remove-ebook-wish]').forEach(btn=>btn.onclick=async()=>{await aapi(`ebook_wishlist?user_id=eq.${encodeURIComponent(accSession.user.id)}&ebook_id=eq.${encodeURIComponent(btn.dataset.removeEbookWish)}`,{method:'DELETE'});loadEbookCenter()});
    const ents=overview?.entitlements||[],devices=overview?.devices||[];
    if(devBox)devBox.innerHTML=ents.length?ents.map(e=>{
      const b=map.get(String(e.ebook_id))||{},ds=devices.filter(d=>String(d.entitlement_id)===String(e.id)&&d.is_active);
      return `<article class="address-card"><div><strong>${aesc(b.title||'eBook')}</strong><p>Licenca: ${aesc(e.license_code||'—')} · Limit pajisjesh: ${Number(e.device_limit||3)}${e.access_expires_at?` · Skadon: ${aday(e.access_expires_at)}`:' · Pa afat'}</p></div><div>${ds.length?ds.map(d=>`<div class="ebook-device-row"><span><b>${aesc(d.device_label||'Pajisje')}</b><small>${d.last_seen_at?' · '+aday(d.last_seen_at):''}</small></span><button class="text-btn" data-disable-ebook-device="${d.id}">Çaktivizo</button></div>`).join(''):'<div class="empty-state">Nuk ka pajisje aktive.</div>'}</div></article>`
    }).join(''):'<div class="empty-state">Nuk ka licenca eBook.</div>';
    aqq('[data-disable-ebook-device]').forEach(btn=>btn.onclick=async()=>{await aedge('ebook-experience',{action:'deactivate_device',device_row_id:btn.dataset.disableEbookDevice});toast('Pajisja u çaktivizua');loadEbookCenter()});
    if(updBox)updBox.innerHTML=(overview?.updates||[]).length?(overview.updates||[]).map(x=>`<article class="order-card"><strong>${aesc(x.title||'Version i ri')}</strong><div class="order-meta"><span>v${aesc(x.version||'')}</span><span>${x.created_at?aday(x.created_at):''}</span></div><p>${aesc(x.message||'Ka një version të ri të eBook-ut.')}</p></article>`).join(''):'<div class="empty-state">Nuk ka njoftime të reja.</div>';
    const p=overview?.preferences||{};
    if(aq('#prefVersionUpdates'))aq('#prefVersionUpdates').checked=p.version_updates!==false;
    if(aq('#prefWishlistDrops'))aq('#prefWishlistDrops').checked=p.wishlist_price_drops!==false;
    if(aq('#prefRecommendations'))aq('#prefRecommendations').checked=p.recommendations!==false;
    if(aq('#prefAbandonedCart'))aq('#prefAbandonedCart').checked=p.abandoned_cart_reminders!==false;
  }catch(err){
    if(wishBox)wishBox.innerHTML='<div class="empty-state">'+aesc(err.message||'eBook Center nuk u ngarkua.')+'</div>';
  }
}

async function saveEbookNotificationPrefs(ev){
  ev?.preventDefault();
  try{
    await aedge('ebook-experience',{action:'notification_preferences',preferences:{
      version_updates:!!aq('#prefVersionUpdates')?.checked,
      wishlist_price_drops:!!aq('#prefWishlistDrops')?.checked,
      recommendations:!!aq('#prefRecommendations')?.checked,
      abandoned_cart_reminders:!!aq('#prefAbandonedCart')?.checked
    }});
    toast('Preferencat e eBook u ruajtën');
  }catch(err){toast(err.message||'Preferencat nuk u ruajtën',true)}
}

function activateView(name) {
  const btn = aq(`[data-account-view="${name}"]`);
  if (!btn) return;
  aqq('[data-account-view]').forEach((x) => x.classList.toggle('active', x === btn));
  aqq('.account-view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  if (name === 'ebooks' && accSession?.user?.id) loadMyEbooks();
  if (name === 'ebook-center' && accSession?.user?.id) loadEbookCenter();
  if (name === 'wallet' && accSession?.user?.id) window.ZemZemWallet?.load?.();
}

function openRequestedView() {
  const v = new URLSearchParams(location.search).get('view');
  if (['orders','ebooks','ebook-center','wallet','profile','addresses','wishlist'].includes(v)) activateView(v);
}

function bindViews() {
  aqq('[data-account-view]').forEach((b) => b.onclick = () => activateView(b.dataset.accountView));
}

function bindAuthTabs() {
  aqq('[data-auth-tab]').forEach((b) => b.onclick = () => {
    aqq('[data-auth-tab]').forEach((x) => x.classList.toggle('active', x === b));
    aq('#loginForm').hidden = b.dataset.authTab !== 'login';
    aq('#signupForm').hidden = b.dataset.authTab !== 'signup';
    aq('#forgotForm').hidden = true;
    aq('#resetPasswordForm').hidden = true;
    aq('#authMsg').hidden = true;
  });
}

function bindAuthHelpers() {
  aqq('.password-toggle').forEach((button) => button.addEventListener('click', () => {
    const input = button.parentElement?.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'Fshih' : 'Shfaq';
    button.setAttribute('aria-label', show ? 'Fshih fjalëkalimin' : 'Shfaq fjalëkalimin');
  }));
  aq('[data-forgot-password]')?.addEventListener('click', () => {
    aq('#loginForm').hidden = true;
    aq('#signupForm').hidden = true;
    aq('#forgotForm').hidden = false;
    aq('#authMsg').hidden = true;
    aqq('[data-auth-tab]').forEach((x) => x.classList.remove('active'));
    const loginEmail = aq('#loginForm input[name="email"]')?.value || '';
    aq('#forgotForm input[name="email"]').value = loginEmail;
    aq('#forgotForm input[name="email"]').focus();
  });
  aq('[data-back-login]')?.addEventListener('click', () => aq('[data-auth-tab="login"]')?.click());
}

function bindForms() {
  aq('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(e.currentTarget);
    setBusy(form, true, 'Duke hyrë…');
    try {
      const d = await araw('/auth/v1/token?grant_type=password', {
        method:'POST',
        body:{email:String(f.get('email')).trim(), password:String(f.get('password'))}
      });
      storeSession(d);
      await loadAccount();
    } catch (err) { msg(friendlyError(err), true); }
    finally { setBusy(form, false); }
  });

  aq('#signupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')).trim();
    const password = String(f.get('password'));
    const form = e.currentTarget;
    setBusy(form, true, 'Duke krijuar…');
    try {
      const d = await araw('/auth/v1/signup?redirect_to=' + encodeURIComponent('https://www.zemzem.al/account.html'), {
        method:'POST',
        body:{email, password, data:{first_name:String(f.get('first_name')).trim(), last_name:String(f.get('last_name')).trim(), phone:String(f.get('phone')).trim(), app:'zemzem-customer'}}
      });
      if (d?.access_token) { storeSession(d); await loadAccount(); }
      else msg('Llogaria u krijua. Kontrollo emailin dhe kliko linkun e verifikimit; pastaj do të kthehesh te ZemZem.');
    } catch (err) { msg(friendlyError(err), true); }
    finally { setBusy(form, false); }
  });

  aq('#forgotForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = String(new FormData(form).get('email') || '').trim();
    setBusy(form, true, 'Duke dërguar…');
    try {
      await araw('/auth/v1/recover?redirect_to=' + encodeURIComponent('https://www.zemzem.al/account.html'), {method:'POST', body:{email}});
      msg('Nëse ky email është i regjistruar, udhëzimet për rivendosjen e fjalëkalimit janë dërguar.');
    } catch (err) { msg(friendlyError(err), true); }
    finally { setBusy(form, false); }
  });

  aq('#resetPasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get('password') || '');
    const confirmation = String(fields.get('password_confirm') || '');
    if (password !== confirmation) return msg('Fjalëkalimet nuk përputhen.', true);
    setBusy(form, true, 'Duke ruajtur…');
    try {
      await araw('/auth/v1/user', {method:'PUT', body:{password}, token:accSession?.access_token});
      accRecoveryMode = false;
      msg('Fjalëkalimi u ndryshua me sukses. Po hapim llogarinë tënde…');
      setTimeout(loadAccount, 700);
    } catch (err) { msg(friendlyError(err), true); }
    finally { setBusy(form, false); }
  });

  aq('#logoutBtn').onclick = async () => {
    try { await araw('/auth/v1/logout', {method:'POST', token:accSession?.access_token}); } catch {}
    clearStored();
    showAuth();
  };

  aq('#profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const body = {
        id: accSession.user.id,
        first_name: aq('#profileFirst').value.trim() || null,
        last_name: aq('#profileLast').value.trim() || null,
        phone: aq('#profilePhone').value.trim() || null,
        updated_at: new Date().toISOString()
      };
      await aapi(`profiles?id=eq.${accSession.user.id}`, {method:'PATCH', body, prefer:'return=minimal'});
      await loadProfile();
      toast('Profili u ruajt');
    } catch (err) { toast(err.message, true); }
  });

  aq('#newAddressBtn').onclick = () => { resetAddress(); openAddressForm(); };
  aq('#cancelAddress').onclick = () => { aq('#addressForm').hidden = true; };

  aq('#addressForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = aq('#addressId').value;
    const body = {
      user_id: accSession.user.id,
      first_name: aq('#addrFirst').value.trim(),
      last_name: aq('#addrLast').value.trim(),
      address_line1: aq('#addrLine1').value.trim(),
      address_line2: aq('#addrLine2').value.trim() || null,
      city: aq('#addrCity').value.trim(),
      postal_code: aq('#addrPostal').value.trim() || null,
      country_code: aq('#addrCountry').value,
      phone: aq('#addrPhone').value.trim(),
      is_default: aq('#addrDefault').checked,
      updated_at: new Date().toISOString()
    };
    try {
      if (body.is_default && accAddresses.length) {
        await aapi(`addresses?user_id=eq.${accSession.user.id}`, {method:'PATCH', body:{is_default:false, updated_at:new Date().toISOString()}, prefer:'return=minimal'});
      }
      if (id) await aapi(`addresses?id=eq.${id}`, {method:'PATCH', body, prefer:'return=minimal'});
      else await aapi('addresses', {method:'POST', body, prefer:'return=minimal'});
      aq('#addressForm').hidden = true;
      await loadAddresses();
      toast('Adresa u ruajt');
    } catch (err) { toast(err.message, true); }
  });

  aq('#refreshOrders').onclick = loadOrders;
  if(aq('#refreshEbookCenter'))aq('#refreshEbookCenter').onclick=loadEbookCenter;
  if(aq('#ebookNotifyPrefs'))aq('#ebookNotifyPrefs').addEventListener('submit',saveEbookNotificationPrefs);
  aq('#ebookGiftRedeemForm')?.addEventListener('submit',redeemEbookGift);
}

async function initAccount() {
  parseAuthHash();
  loadStored();
  bindViews();
  bindAuthTabs();
  bindAuthHelpers();
  bindForms();
  await loadAccount();
}

document.addEventListener('DOMContentLoaded', initAccount);
window.loadMyEbooks = loadMyEbooks;
if(!document.querySelector('script[data-account-advanced]')){const s=document.createElement('script');s.src='assets/js/account-advanced.js?v=2';s.dataset.accountAdvanced='1';document.body.appendChild(s)}
