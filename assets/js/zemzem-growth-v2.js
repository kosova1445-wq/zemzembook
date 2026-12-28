/* ZemZem digital merchandising. The server remains authoritative for prices and entitlements. */
(function () {
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const CART='zemzem_ebook_cart', MODES='zemzem_ebook_cart_modes';
  const money=n=>new Intl.NumberFormat('sq-AL',{style:'currency',currency:'EUR'}).format(n);
  function samplePath(manifest,id) {
    if(manifest?.version!==1||!UUID.test(id)||!Object.hasOwn(manifest.samples||{},id))return null;
    const entry=manifest.samples[id];
    if(entry?.approved!==true||!Number.isInteger(entry.pages)||entry.pages<1||entry.pages>40)return null;
    return '/ebook-samples/'+id.toLowerCase()+'.pdf';
  }
  function availableBundle(bundle,items,books,owned=new Set()) {
    if(!bundle||!UUID.test(String(bundle.id)))return null;
    const ids=[...new Set(items.filter(i=>String(i.bundle_id)===String(bundle.id)).map(i=>String(i.ebook_id)))];
    if(ids.length<2||ids.length>20||ids.some(id=>!UUID.test(id)))return null;
    const map=new Map(books.map(b=>[String(b.id),b]));
    // Fail closed for any unavailable, free, future-release or unpriced item.
    const all=ids.map(id=>map.get(id));
    if(all.some(b=>!b||b.status!=='published'||!Number.isFinite(Number(b.price))||Number(b.price)<=0||(b.release_at&&Date.parse(b.release_at)>Date.now())))return null;
    const remaining=all.filter(b=>!owned.has(String(b.id)));
    if(remaining.length<2)return null;
    return {id:String(bundle.id),title:String(bundle.title||'Koleksion eBook'),description:String(bundle.description||''),books:remaining,ownedCount:all.length-remaining.length,total:remaining.reduce((sum,b)=>sum+Math.round(Number(b.price)*100),0)/100};
  }
  function cartPlan(current,ids,modes={}) {
    const currentIds=[...new Set(current.filter(id=>UUID.test(id)))];
    const requested=[...new Set(ids.filter(id=>UUID.test(id)))];
    if(!requested.length)return {ok:false,reason:'EMPTY'};
    if(requested.some(id=>currentIds.includes(id)&&modes[id]?.purchase_type&&modes[id].purchase_type!=='purchase'))return {ok:false,reason:'MODE_CONFLICT'};
    const next=[...new Set([...currentIds,...requested])];
    return next.length>20?{ok:false,reason:'LIMIT'}:{ok:true,ids:next};
  }
  function cartReminder(cart,books,owned=new Set()) {
    const catalog=new Set(books.filter(x=>x.status==='published'&&Number(x.price)>0).map(x=>String(x.id)));
    return [...new Set(cart)].filter(x=>UUID.test(x)&&catalog.has(x)&&!owned.has(x));
  }
  if(typeof module==='object'&&module.exports){module.exports={samplePath,availableBundle,cartPlan,cartReminder};return;}
  const q=s=>document.querySelector(s), ZZ=()=>window.ZemZemEbooks;
  const id=new URLSearchParams(location.search).get('id')||'';
  function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
  let extras=null,manifest=null,sampleCheck=null;
  function json(path,options){return fetch(path,{cache:'no-store',...options}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()})}
  async function renderSample(){
    if(!id||q('#zzApprovedSample'))return;
    const book=ZZ()?.books?.find(b=>String(b.id)===id);
    const host=q('#ebookDetail .ebook-buy-panel')||q('#ebookDetail');
    if(!book||!host||!manifest)return;
    const path=samplePath(manifest,id);
    if(!path)return;
    sampleCheck ||= fetch(path,{method:'HEAD',cache:'no-store',redirect:'error'}).then(r=>r.ok&&/application\/pdf/i.test(r.headers.get('content-type')||'')).catch(()=>false);
    if(!await sampleCheck||q('#zzApprovedSample')||!host.isConnected)return;
    const section=el('section','zz-growth-sample');section.id='zzApprovedSample';
    section.append(el('h3',null,'Lexo para blerjes'),el('p',null,'Parapamje falas: '+manifest.samples[id].pages+' faqe.'));
    const a=el('a','btn btn-light','Hap parapamjen');a.href=path;a.target='_blank';a.rel='noopener';section.append(a);host.append(section);
  }
  function renderBundles(){
    const api=ZZ();if(!api?.books?.length||!extras)return;
    const host=id?q('#ebookRecommendations'):q('#ebookCatalog');
    if(!host)return;
    let root=q('#zzBundleCollections');
    if(!root){root=el('section','zz-growth-collections');root.id='zzBundleCollections';host.insertAdjacentElement(id?'afterend':'afterbegin',root);}
    const selections=(extras.bundles||[]).filter(b=>!id||(extras.bundle_items||[]).some(i=>String(i.bundle_id)===String(b.id)&&String(i.ebook_id)===id))
      .map(b=>availableBundle(b,extras.bundle_items||[],api.books,api.owned||new Set())).filter(Boolean).slice(0,8);
    root.replaceChildren();root.hidden=!selections.length;if(!selections.length)return;
    root.append(el('h2',null,'Koleksione librash'));
    const grid=el('div','zz-growth-grid');root.append(grid);
    for(const b of selections){
      const card=el('article','zz-growth-card');card.append(el('h3',null,b.title));if(b.description)card.append(el('p',null,b.description));
      const list=el('ul');b.books.forEach(book=>list.append(el('li',null,book.title)));card.append(list);
      if(b.ownedCount)card.append(el('small',null,b.ownedCount+' libër/a tashmë në bibliotekën tënde.'));
      card.append(el('strong',null,'Çmimet individuale: '+money(b.total)));
      card.append(el('small',null,'Zbritjet e mundshme verifikohen me kupon në shportë.'));
      const btn=el('button','btn btn-primary','Shto koleksionin në shportë');btn.type='button';
      btn.onclick=()=>{
        let modes={};try{modes=JSON.parse(localStorage.getItem(MODES)||'{}')||{}}catch{}
        const plan=cartPlan(api.getEbookCart(),b.books.map(x=>String(x.id)),modes);
        if(!plan.ok){status.textContent=plan.reason==='LIMIT'?'Shporta lejon deri në 20 libra.':'Shporta përmban një libër nga koleksioni në mënyrë tjetër blerjeje. Kontrolloje shportën.';return}
        const result=api.setEbookCart(plan.ids);
        if(!b.books.every(x=>result.includes(String(x.id)))){status.textContent='Shporta u ndryshua. Kontrolloje para pagesës.';return;}
        location.href='ebook-checkout.html';
      };
      const status=el('p','zz-growth-status');status.setAttribute('role','status');card.append(btn,status);grid.append(card);
    }
  }
  function renderCartReminder(){
    const api=ZZ();if(!api?.books?.length||id)return;
    const host=q('#ebookCatalog');if(!host)return;
    let root=q('#zzCartReminder');if(!root){root=el('aside','zz-growth-reminder');root.id='zzCartReminder';host.insertAdjacentElement('beforebegin',root);}
    const ids=cartReminder(api.getEbookCart(),api.books,api.owned||new Set());
    root.replaceChildren();root.hidden=!ids.length;if(!ids.length)return;
    root.append(el('div',null,ids.length===1?'Ke një eBook në shportë.':'Ke '+ids.length+' eBook në shportë.'));
    const a=el('a','btn btn-light','Vazhdo porosinë');a.href='ebook-checkout.html';root.append(a);
  }
  function boot(){
    const style=el('link');style.rel='stylesheet';style.href='assets/css/zemzem-growth-v2.css?v=20261228';document.head.append(style);
    const render=()=>{renderSample().catch(()=>{});renderBundles();renderCartReminder();};
    window.addEventListener('zemzem:ebooks-ready',render);
    window.addEventListener('zemzem:entitlements-ready',render);
    window.addEventListener('zemzem:ebook-cart-changed',render);
    // Existing catalogue re-renders after entitlement lookup without firing ready again.
    const grid=q('#ebookGrid')||q('#ebookDetail');
    if(grid)new MutationObserver(()=>{clearTimeout(boot.t);boot.t=setTimeout(render,80)}).observe(grid,{childList:true});
    json('/ebook-samples/manifest.json').then(d=>{manifest=d;render()}).catch(()=>{});
    json('https://www.zemzem.al/native-api-stage/functions/v1/ebook-experience',{method:'POST',headers:{apikey:'zemzem-native-public','Content-Type':'application/json'},body:JSON.stringify({action:'catalog_extras'})}).then(d=>{extras=d;render()}).catch(()=>{});
    render();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
