const EBOOK_SB_URL='https://ysvtrhizgcioyycwlkrk.supabase.co';
const EBOOK_SB_KEY='sb_publishable_HosI5ns0isB0FyQHrGbXwA_9LKzaFMD';
const EBOOK_CART_KEY='zemzem_ebook_cart';
const EBOOK_SESSION_KEY='zemzem_customer_session';
const EBOOK_FREE_PENDING='zemzem_pending_free_ebook';
const EBOOK_FREE_TTL=24*60*60*1000;
let freeClaimBusy=false,customerSessionRequest=null;
const isFreeEbook=b=>!!b && b.price!==null && b.price!==undefined && /^(0|0\.0+)$/.test(String(b.price)) && (!b.release_at || new Date(b.release_at)<=new Date());
const freeBookId=id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id||''));
let EBOOKS=[],OWNED_EBOOK_IDS=new Set();
let ACTIVE_EBOOK_LANGUAGE='sq';
const e$=s=>document.querySelector(s);
const eEsc=v=>String(v??'').replace(/[&<>'"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]));
const eMoney=n=>Number(n||0).toFixed(2)+' €';
function getEbookCart(){try{const v=JSON.parse(localStorage.getItem(EBOOK_CART_KEY)||'[]');return Array.isArray(v)?[...new Set(v.map(String))].slice(0,20):[]}catch{return[]}}
function setEbookCart(ids){const clean=[...new Set((ids||[]).map(String))].filter(id=>!OWNED_EBOOK_IDS.has(id)).slice(0,20);localStorage.setItem(EBOOK_CART_KEY,JSON.stringify(clean));updateEbookCartCount();return clean}
function updateEbookCartCount(){const n=getEbookCart().filter(id=>!OWNED_EBOOK_IDS.has(id)).length;document.querySelectorAll('[data-ebook-cart-count]').forEach(x=>x.textContent=n)}
function ebookToast(text,error=false){let t=document.getElementById('ebookToast');if(!t){t=document.createElement('div');t.id='ebookToast';Object.assign(t.style,{position:'fixed',right:'18px',bottom:'18px',background:'#233a4a',color:'#fff',padding:'12px 16px',borderRadius:'12px',zIndex:9999,fontWeight:'800',maxWidth:'360px'});document.body.appendChild(t)}t.textContent=text;t.style.background=error?'#8d342f':'#233a4a';t.style.display='block';clearTimeout(window.__ebookToast);window.__ebookToast=setTimeout(()=>t.style.display='none',2400)}
function readCustomerSession(){try{return JSON.parse(localStorage.getItem(EBOOK_SESSION_KEY)||'null')}catch{return null}}
async function refreshCustomerSession(s){if(!s?.refresh_token)return null;try{const r=await fetch(`${EBOOK_SB_URL}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:{apikey:EBOOK_SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:s.refresh_token}),cache:'no-store'});if(!r.ok)return null;const d=await r.json();const next={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:Math.floor(Date.now()/1000)+(Number(d.expires_in)||3600),user:d.user||null};localStorage.setItem(EBOOK_SESSION_KEY,JSON.stringify(next));return next}catch{return null}}
function validCustomerSession(){
  if(!customerSessionRequest)customerSessionRequest=resolveCustomerSession().finally(()=>{customerSessionRequest=null});
  return customerSessionRequest;
}
async function resolveCustomerSession(){let s=readCustomerSession();if(!s?.access_token)return null;if((s.expires_at||0)-Math.floor(Date.now()/1000)<90)s=await refreshCustomerSession(s);if(!s?.access_token)return null;try{const r=await fetch(`${EBOOK_SB_URL}/auth/v1/user`,{headers:{apikey:EBOOK_SB_KEY,Authorization:`Bearer ${s.access_token}`},cache:'no-store'});if(!r.ok)return null;const user=await r.json();if(!user?.id)return null;return{s,user}}catch{return null}}
function entitlementUsable(e){const active=e?.is_active===true,expired=e?.access_expires_at&&new Date(e.access_expires_at)<=new Date(),remaining=Number(e?.downloads_used||0)<Number(e?.max_downloads||0);return active&&!expired&&remaining}
async function loadOwnedEbooks(){OWNED_EBOOK_IDS=new Set();const ctx=await validCustomerSession();if(!ctx)return;try{const r=await fetch(`${EBOOK_SB_URL}/rest/v1/ebook_entitlements?user_id=eq.${encodeURIComponent(ctx.user.id)}&select=ebook_id,is_active,downloads_used,max_downloads,access_expires_at`,{headers:{apikey:EBOOK_SB_KEY,Authorization:`Bearer ${ctx.s.access_token}`},cache:'no-store'});if(!r.ok)return;const rows=await r.json()||[];rows.filter(entitlementUsable).forEach(e=>OWNED_EBOOK_IDS.add(String(e.ebook_id)));if(OWNED_EBOOK_IDS.size)setEbookCart(getEbookCart().filter(id=>!OWNED_EBOOK_IDS.has(String(id))))}catch{}}
function isOwned(id){return OWNED_EBOOK_IDS.has(String(id))}

function freePending(){
  try{const p=JSON.parse(localStorage.getItem(EBOOK_FREE_PENDING)||'null');return freeBookId(p?.id)&&Number.isFinite(p?.at)&&Date.now()-p.at>=0&&Date.now()-p.at<EBOOK_FREE_TTL?p:null}catch{return null}
}
function clearFreePending(id){try{if(freePending()?.id===String(id))localStorage.removeItem(EBOOK_FREE_PENDING)}catch{}}
function freeLogin(id){
  try{localStorage.setItem(EBOOK_FREE_PENDING,JSON.stringify({id:String(id),at:Date.now()}))}catch{}
  location.href='account.html?free_ebook='+encodeURIComponent(id);
}
function freeBookToken(){return crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)})}
async function claimFreeEbook(id){
  id=String(id);
  const b=EBOOKS.find(x=>String(x.id)===id);
  if(!freeBookId(id)||!isFreeEbook(b)||freeClaimBusy)return;
  freeClaimBusy=true;
  const buttons=()=>document.querySelectorAll('[data-free-claim]');
  for(const btn of buttons())if(btn.dataset.freeClaim===id){btn.disabled=true;btn.textContent='Po verifikohet…'}
  try{
    const ctx=await validCustomerSession();
    if(!ctx){freeLogin(id);return}
    clearFreePending(id);
    if(isOwned(id)){location.href='account.html?view=ebooks';return}
    const r=await fetch(EBOOK_SB_URL+'/functions/v1/wallet-checkout-create',{
      method:'POST',headers:{apikey:EBOOK_SB_KEY,Authorization:'Bearer '+ctx.s.access_token,'Content-Type':'application/json'},
      body:JSON.stringify({checkout_kind:'ebook',payload:{free_only:true,checkout_token:freeBookToken(),items:[{ebook_id:id,purchase_type:'purchase'}],coupon_code:null}}),cache:'no-store'
    });
    const d=await r.json().catch(()=>({}));
    if(r.status===401){freeLogin(id);return}
    if(!r.ok||d.completed!==true||d.free!==true){
      await loadOwnedEbooks();
      if(isOwned(id)||d.error==='EBOOK_ALREADY_OWNED'){location.href='account.html?view=ebooks';return}
      if(d.error==='PRICE_CHANGED')throw new Error('Çmimi ndryshoi. Rifresko faqen; nuk u krye asnjë pagesë.');
      throw new Error('Libri falas nuk u regjistrua. Provo përsëri.');
    }
    OWNED_EBOOK_IDS.add(id);
    setEbookCart(getEbookCart().filter(x=>x!==id));
    try{const modes=JSON.parse(localStorage.getItem('zemzem_ebook_cart_modes')||'{}');delete modes[id];localStorage.setItem('zemzem_ebook_cart_modes',JSON.stringify(modes))}catch{}
    location.href='account.html?view=ebooks';
  }catch(e){ebookToast(e.message||'Nuk u mor libri. Provo përsëri.',true)}
  finally{freeClaimBusy=false;for(const btn of buttons())if(btn.dataset.freeClaim===id){btn.disabled=false;btn.textContent='Merre falas'}}
}
function resumeFreeClaim(){
  const params=new URLSearchParams(location.search),id=params.get('id');
  if(!e$('#ebookDetail')||params.get('claim')!=='1'||freePending()?.id!==id)return;
  params.delete('claim');
  history.replaceState({},'',location.pathname+'?'+params.toString()+location.hash);
  void claimFreeEbook(id);
}

function addEbookToCart(id,go=false){const b=EBOOKS.find(x=>String(x.id)===String(id));if(!b)return;if(isFreeEbook(b)){void claimFreeEbook(id);return}if(isOwned(id)){ebookToast('Ky eBook është tashmë në bibliotekën tënde.');if(go)setTimeout(()=>location.href='account.html?view=ebooks',200);return}const c=getEbookCart();if(!c.includes(String(id)))c.push(String(id));setEbookCart(c);ebookToast(`${b.title} u shtua në shportën eBook`);if(go)setTimeout(()=>location.href='ebook-checkout.html',150)}
function removeEbookFromCart(id){setEbookCart(getEbookCart().filter(x=>x!==String(id)));window.dispatchEvent(new CustomEvent('zemzem:ebook-cart-changed'))}
async function loadEbooks(){try{const r=await fetch(`${EBOOK_SB_URL}/rest/v1/storefront_ebooks?select=*&order=is_featured.desc,created_at.desc`,{headers:{apikey:EBOOK_SB_KEY},cache:'no-store'});if(!r.ok)throw new Error(`HTTP ${r.status}`);EBOOKS=await r.json()||[];renderEbookCategories();renderLanguageNav();renderEbookGrid();renderEbookDetail();updateEbookCartCount();window.dispatchEvent(new CustomEvent('zemzem:ebooks-ready'));resumeFreeClaim();void loadOwnedEbooks().then(()=>{renderEbookGrid();renderEbookDetail();updateEbookCartCount()}).catch(console.error)}catch(err){console.error(err);const count=e$('#ebookCount');if(count)count.textContent='Ngarkimi nuk përfundoi.';const grid=e$('#ebookGrid');if(grid){grid.innerHTML='<div class="ebook-empty">Katalogu eBook nuk mund të ngarkohet për momentin.<br><button type="button" class="btn btn-primary" id="ebookRetry">Provo përsëri</button></div>';e$('#ebookRetry').addEventListener('click',()=>{grid.innerHTML='<div class="ebook-empty">Po ngarkohen eBook-at…</div>';if(count)count.textContent='Po ngarkohet katalogu…';loadEbooks()})}const detail=e$('#ebookDetail');if(detail)detail.innerHTML='<div class="ebook-empty">eBook-u nuk mund të ngarkohet për momentin.</div>'}}
function cover(b,detail=false){if(b.cover_url)return `<img src="${eEsc(b.cover_url)}" alt="${eEsc(b.title)}" ${detail?'':'loading="lazy"'}>`;return `<div class="ebook-cover-placeholder">${eEsc(b.title)}</div>`}
function ebook3dReady(b){return b?.cover_mode==='3d'&&!!(b.cover_url&&b.cover_spine_url&&b.cover_back_url)}
function ebook3dMarkup(b){const depth=Math.max(14,Math.min(42,Number(b.book_thickness_mm||24)));return `<div class="ebook-3d-scene" style="--ebook-depth:${depth}px" aria-label="Pamje 3D e ${eEsc(b.title)}"><div class="ebook-3d-shadow" aria-hidden="true"></div><div class="ebook-3d-back"><img src="${eEsc(b.cover_back_url)}" alt="Kopertina prapa – ${eEsc(b.title)}"></div><div class="ebook-3d-main"><div class="ebook-3d-spine"><img src="${eEsc(b.cover_spine_url)}" alt="Shpina – ${eEsc(b.title)}"></div><div class="ebook-3d-front"><img src="${eEsc(b.cover_url)}" alt="Kopertina para – ${eEsc(b.title)}"></div><div class="ebook-3d-pages" aria-hidden="true"></div></div></div>`}
function bindEbookDetailMedia(b){document.querySelectorAll('[data-ebook-media]').forEach(btn=>btn.addEventListener('click',()=>{const box=e$('#ebookDetailCover');if(!box)return;const mode=btn.dataset.ebookMedia;box.classList.toggle('is-3d',mode==='3d');if(mode==='3d')box.innerHTML=ebook3dMarkup(b);else{const url=mode==='front'?b.cover_url:mode==='spine'?b.cover_spine_url:b.cover_back_url;box.innerHTML=`<img src="${eEsc(url||b.cover_url)}" alt="${eEsc(b.title)}">`}document.querySelectorAll('[data-ebook-media]').forEach(x=>x.classList.toggle('active',x===btn))}))}
function ownedBadge(){return '<span style="display:inline-flex;align-items:center;gap:5px;background:#e8f5ed;color:#17653b;border-radius:999px;padding:4px 8px;font-size:11px;font-weight:800">✓ E blerë</span>'}
function card(b){const owned=isOwned(b.id),free=isFreeEbook(b),discount=b.compare_at_price&&Number(b.compare_at_price)>Number(b.price);return `<article class="ebook-card"><a class="ebook-cover-wrap" href="ebook.html?id=${encodeURIComponent(b.id)}"><span class="digital-tag">${free?'FALAS':'eBOOK'}</span>${cover(b)}</a><div class="ebook-card-body"><div class="ebook-author">${eEsc(b.author_name||'ZemZem')}</div><h3><a href="ebook.html?id=${encodeURIComponent(b.id)}">${eEsc(b.title)}</a></h3>${owned?`<div style="margin:6px 0">${ownedBadge()}</div>`:''}<div class="zz-ticket-wrap"><div class="zz-ticket-price ${discount?'has-discount':'regular'}"><div class="zz-ticket-top">${b.compare_at_price?`<span class="zz-ticket-old">${eMoney(b.compare_at_price)}</span>`:'<span class="zz-ticket-old-label">ÇMIMI</span>'}<span class="zz-ticket-bars" aria-hidden="true"></span></div><div class="zz-ticket-main"><span class="zz-ticket-current">${eMoney(b.price).replace(' €','')}</span><span class="zz-ticket-currency">€</span></div><div class="zz-ticket-ribbon">${free?'FALAS':discount?'OFERTË':'ÇMIM I MIRË'}</div></div></div><div class="ebook-price-row"><div></div><div style="display:flex;gap:7px">${owned?`<a class="ebook-view" href="account.html?view=ebooks" aria-label="Hap eBook-at e mi">✓</a>`:`${free?`<button class="ebook-view" style="width:auto;padding:0 9px;font-size:12px" type="button" data-free-claim="${b.id}" onclick="claimFreeEbook('${b.id}')">Merre falas</button>`:`<button class="ebook-view" type="button" onclick="addEbookToCart('${b.id}')" aria-label="Shto në shportën eBook">＋</button>`}`}<a class="ebook-view" href="ebook.html?id=${encodeURIComponent(b.id)}" aria-label="Hap">→</a></div></div></div></article>`}
function renderEbookCategories(){const s=e$('#ebookCategory');if(!s)return;const cats=[...new Set(EBOOKS.map(x=>x.category_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'sq'));s.innerHTML='<option value="">Të gjitha kategoritë</option>'+cats.map(c=>`<option value="${eEsc(c)}">${eEsc(c)}</option>`).join('')}
function normalizeLanguage(v){const x=String(v||'sq').trim().toLowerCase();if(['sq','alb','al','shqip','albanian'].includes(x))return'sq';if(['ar','ara','arabic','arabisht','العربية'].includes(x))return'ar';if(['en','eng','english','anglisht'].includes(x))return'en';if(['bs','bos','bosnian','boshnjakisht','bosnjakisht'].includes(x))return'bs';return x||'sq'}
function languageLabel(code){return({sq:'eBook në shqip',ar:'eBook në arabisht',en:'eBook në anglisht',bs:'eBook në boshnjakisht',other:'eBook në gjuhë të tjera',all:'Të gjithë eBook-at'})[code]||'eBook'}
function languageMatches(book,filter){if(filter==='all')return true;const lang=normalizeLanguage(book.language);if(filter==='other')return !['sq','ar','en','bs'].includes(lang);return lang===filter}
function renderLanguageNav(){const nav=e$('#ebookLanguageNav');if(!nav)return;nav.querySelectorAll('[data-ebook-language]').forEach(btn=>{const lang=btn.dataset.ebookLanguage;btn.classList.toggle('active',lang===ACTIVE_EBOOK_LANGUAGE);const count=EBOOKS.filter(b=>languageMatches(b,lang)).length;let badge=btn.querySelector('.ebook-language-count');if(!badge){badge=document.createElement('span');badge.className='ebook-language-count';btn.appendChild(badge)}badge.textContent=count});const title=e$('#ebookCatalogTitle');if(title)title.textContent=languageLabel(ACTIVE_EBOOK_LANGUAGE)}
function filtered(){const q=(e$('#ebookSearch')?.value||'').trim().toLowerCase(),cat=e$('#ebookCategory')?.value||'',sort=e$('#ebookSort')?.value||'new';let rows=EBOOKS.filter(b=>languageMatches(b,ACTIVE_EBOOK_LANGUAGE)&&(!cat||b.category_name===cat)&&(!q||`${b.title} ${b.author_name||''} ${b.publisher_name||''} ${b.isbn||''} ${b.category_name||''} ${b.language||''}`.toLowerCase().includes(q)));if(sort==='price_asc')rows.sort((a,b)=>Number(a.price)-Number(b.price));if(sort==='price_desc')rows.sort((a,b)=>Number(b.price)-Number(a.price));if(sort==='title')rows.sort((a,b)=>String(a.title).localeCompare(String(b.title),'sq'));return rows}
function renderEbookGrid(){const grid=e$('#ebookGrid');if(!grid)return;const rows=filtered(),count=e$('#ebookCount');if(count)count.textContent=`${rows.length} eBook${rows.length===1?'':'-a'} në katalog.`;grid.innerHTML=rows.length?rows.map(card).join(''):'<div class="ebook-empty"><strong>Ende nuk ka eBook në këtë kategori.</strong><br>Sapo të publikohen nga Admini, do të shfaqen këtu.</div>'}
function renderEbookDetail(){const root=e$('#ebookDetail');if(!root)return;const id=new URLSearchParams(location.search).get('id');const b=EBOOKS.find(x=>String(x.id)===String(id));if(!b){root.innerHTML='<div class="ebook-empty"><h2>eBook-u nuk u gjet.</h2><a class="btn btn-primary" href="ebooks.html">Kthehu te katalogu eBook</a></div>';return}document.title=`${b.title} — ZemZem eBook`;const access=b.access_days?`${b.access_days} ditë qasje`:'Pa afat skadimi',owned=isOwned(b.id),free=isFreeEbook(b),threeD=ebook3dReady(b);root.innerHTML=`<div class="ebook-detail-grid"><div class="ebook-detail-media"><div id="ebookDetailCover" class="ebook-detail-cover ${threeD?'is-3d':''}">${threeD?ebook3dMarkup(b):cover(b,true)}</div>${threeD?`<div class="ebook-detail-thumbs"><button type="button" class="active" data-ebook-media="3d">3D</button><button type="button" data-ebook-media="front"><img src="${eEsc(b.cover_url)}" alt=""></button><button type="button" data-ebook-media="spine"><img src="${eEsc(b.cover_spine_url)}" alt=""></button><button type="button" data-ebook-media="back"><img src="${eEsc(b.cover_back_url)}" alt=""></button></div>`:''}</div><div class="ebook-detail-info"><div class="eyebrow">${eEsc(b.category_name||'eBOOK')}</div><h1>${eEsc(b.title)}</h1><div class="ebook-detail-author">${eEsc(b.author_name||'ZemZem')}${b.publisher_name?` · ${eEsc(b.publisher_name)}`:''}</div>${owned?`<div style="margin:10px 0">${ownedBadge()}</div>`:''}<div class="ebook-detail-price">${free?'FALAS · 0.00 €':eMoney(b.price)} ${b.compare_at_price?`<span class="ebook-old">${eMoney(b.compare_at_price)}</span>`:''}</div><p class="ebook-detail-desc">${eEsc(b.description||b.short_description||'')}</p><div class="ebook-facts"><span>📱 Produkt digjital</span>${b.language?`<span>Gjuha: ${eEsc(b.language.toUpperCase())}</span>`:''}${b.pages?`<span>${b.pages} faqe</span>`:''}${b.isbn?`<span>ISBN: ${eEsc(b.isbn)}</span>`:''}<span>⬇ Deri ${Number(b.max_downloads||3)} shkarkime</span><span>⏱ ${eEsc(access)}</span></div>${owned?`<div class="ebook-buy-panel"><strong>✓ Ky eBook është në bibliotekën tënde</strong><p>Nuk ke nevojë ta blesh përsëri. Qasja aktive dhe shkarkimet menaxhohen nga llogaria jote.</p><a class="btn btn-primary" href="account.html?view=ebooks">Hap eBook-at e mi</a></div>`:free?`<div class="ebook-buy-panel" data-ebook-free="1"><strong>Ky eBook është falas</strong><p>Kyçu ose krijo një llogari falas. Libri ruhet te “eBook-at e mi”, pa pagesë dhe pa PayPal.</p><button class="btn btn-primary" style="width:100%" type="button" data-free-claim="${b.id}" onclick="claimFreeEbook('${b.id}')">Merre falas</button></div>`:`<div class="ebook-buy-panel"><strong>Pagesa online · sektor i veçantë</strong><p>eBook-u nuk hyn në shportën e librave fizikë, nuk ka transport dhe nuk mund të blihet me Cash on Delivery. Pas pagesës PayPal të konfirmuar shfaqet te “eBook-at e mi”.</p><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-light" type="button" onclick="addEbookToCart('${b.id}')">Shto në shportën eBook</button><button class="btn btn-primary" type="button" onclick="addEbookToCart('${b.id}',true)">Bli eBook</button></div></div>`}</div></div>`;if(threeD)bindEbookDetailMedia(b)}
let __ebookRenderTimer=0,__ebookRenderFrame=0;
function scheduleEbookRender(delay=0){
  clearTimeout(__ebookRenderTimer);
  cancelAnimationFrame(__ebookRenderFrame);
  __ebookRenderTimer=setTimeout(()=>{__ebookRenderFrame=requestAnimationFrame(renderEbookGrid)},delay);
}
function bind(){e$('#ebookLanguageNav')?.addEventListener('click',ev=>{const btn=ev.target.closest('[data-ebook-language]');if(!btn)return;ACTIVE_EBOOK_LANGUAGE=btn.dataset.ebookLanguage||'sq';renderLanguageNav();scheduleEbookRender()});e$('#ebookSearchForm')?.addEventListener('submit',ev=>{ev.preventDefault();scheduleEbookRender()});e$('#ebookSearch')?.addEventListener('input',()=>scheduleEbookRender(180));e$('#ebookCategory')?.addEventListener('change',()=>scheduleEbookRender());e$('#ebookSort')?.addEventListener('change',()=>scheduleEbookRender());window.addEventListener('storage',ev=>{if(ev.key===EBOOK_SESSION_KEY||ev.key===EBOOK_CART_KEY)loadOwnedEbooks().then(()=>{scheduleEbookRender();renderEbookDetail();updateEbookCartCount()})})}
document.addEventListener('DOMContentLoaded',()=>{updateEbookCartCount();bind();loadEbooks()});
window.claimFreeEbook=claimFreeEbook;window.addEbookToCart=addEbookToCart;window.removeEbookFromCart=removeEbookFromCart;window.ZemZemEbooks={getEbookCart,setEbookCart,removeEbookFromCart,get books(){return EBOOKS},get owned(){return OWNED_EBOOK_IDS},isFree:isFreeEbook,money:eMoney};