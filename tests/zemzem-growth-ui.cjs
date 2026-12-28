const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
// All routes are synthetic; no production traffic, accounts, emails or financial actions.
const root=path.join(__dirname,'..'),i='11111111-1111-1111-1111-111111111111',j='22222222-2222-2222-2222-222222222222',bundle='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const books=[{id:i,title:'Libri sintetik A',price:3,status:'published'},{id:j,title:'Libri sintetik B',price:4,status:'published'}];
const extras={bundles:[{id:bundle,title:'Koleksion prove',bundle_price:1}],bundle_items:books.map(b=>({bundle_id:bundle,ebook_id:b.id}))};
const mockPdf=`export const GlobalWorkerOptions={}; export const Util={transform:()=>[1,0,0,1,0,0]}; export function getDocument(){return {promise:Promise.resolve({numPages:3,getOutline:async()=>[],getPage:async(n)=>({getViewport:({scale})=>({width:600*scale,height:800*scale,transform:[]}),render:({canvasContext})=>{let reject,resolve;const promise=new Promise((a,b)=>{resolve=a;reject=b});const timer=setTimeout(()=>{canvasContext.fillRect(0,0,10,10);resolve()},70);return {promise,cancel:()=>{clearTimeout(timer);reject(Object.assign(new Error('canceled'),{name:'RenderingCancelledException'}))}}},getTextContent:async()=>({items:[]})})})}}`;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/fixture.html'){
   res.setHeader('Content-Type','text/html');res.end(`<main id="ebookCatalog"><div id="ebookGrid"></div></main><div id="ebookDetail"><div class="ebook-buy-panel"></div></div><div id="ebookRecommendations"></div><script>let c=['${i}'];window.ZemZemEbooks={books:${JSON.stringify(books)},owned:new Set(),getEbookCart:()=>c,setEbookCart:x=>{c=x;sessionStorage.setItem('test-cart',JSON.stringify(x));return c}}</script><script defer src="/assets/js/zemzem-growth-v2.js"></script><script defer src="/assets/js/pwa-install.js"></script>`);return;
 }
 if(url.pathname==='/ebook-samples/manifest.json'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({version:1,samples:{[i]:{approved:true,pages:5}}}));return}
 if(url.pathname==='/ebook-samples/'+i+'.pdf'){res.setHeader('Content-Type','application/pdf');res.end();return}
 if(url.pathname==='/ebook-checkout.html'){res.end('Synthetic checkout only');return}
 const file=path.join(root,url.pathname);if(!file.startsWith(root)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;res.end();return}
 const ext=path.extname(file);res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webmanifest':'application/manifest+json'})[ext]||'text/plain');res.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try {
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await context.route('**/*',async route=>{
   const u=route.request().url();if(u.startsWith(origin))return route.continue();
   const json=v=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS'},body:JSON.stringify(v)});
   if(route.request().method()==='OPTIONS')return json({});
   if(u.includes('pdf.min.mjs'))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:mockPdf});
   if(u.endsWith('/auth/v1/user'))return json({id:'44444444-4444-4444-4444-444444444444'});
   if(u.includes('/ebook-reader-session'))return json({url:origin+'/synthetic.pdf',ebook:{id:i,title:'Reader test'},watermark:{enabled:true,text:'QA'},license:{}});
   if(u.includes('/ebook-experience'))return json(extras);
   if(u.includes('/rest/v1/'))return json([]);
   return route.abort();
  });
  await page.goto(origin+'/fixture.html');const collection=page.locator('#zzBundleCollections');
  await collection.waitFor({state:'visible'});assert.match(await collection.innerText(),/Koleksion prove/);assert.match(await collection.innerText(),/Çmimet individuale/);await page.locator('#zzCartReminder').waitFor({state:'visible'});
  await collection.getByRole('button',{name:'Shto koleksionin në shportë'}).click();await page.waitForURL('**/ebook-checkout.html');assert.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-cart'))),[i,j]);
  await page.goto(origin+'/fixture.html?id='+i);const sample=page.locator('#zzApprovedSample');await sample.waitFor({state:'visible'});assert.equal(await sample.locator('a').getAttribute('href'),'/ebook-samples/'+i+'.pdf');
  // Installation prompt is a genuine browser event in production; synthetic event verifies handler only.
  await page.evaluate(()=>{const event=new Event('beforeinstallprompt',{cancelable:true});event.prompt=async()=>{};event.userChoice=Promise.resolve({outcome:'accepted'});window.dispatchEvent(event)});
  await page.getByRole('button',{name:'Instalo ZemZem'}).click();assert.equal(await page.locator('.zz-pwa-install').count(),0);
  await page.evaluate(()=>localStorage.setItem('zemzem_customer_session',JSON.stringify({access_token:'synthetic',expires_at:Math.floor(Date.now()/1000)+3600})));
  await page.goto(origin+'/ebook-reader.html?entitlement='+i);
  await page.locator('#readerFit[aria-pressed=true]').waitFor();await page.waitForFunction(()=>document.querySelector('#readerProgressLabel').textContent==='33%');
  const width=await page.locator('#readerCanvas').evaluate(el=>el.getBoundingClientRect().width);assert.ok(width<=390,'canvas fits mobile width');
  await page.locator('#readerNext').click();await page.waitForFunction(()=>document.querySelector('#readerProgressLabel').textContent==='67%');
  assert.equal(await page.locator('#readerWatermark').innerText(),'QA');
  await page.locator('#readerTheme').click();assert.equal(await page.locator('#readerTheme').getAttribute('aria-pressed'),'true');
  await page.locator('#readerFit').click();assert.equal(await page.locator('#readerFit').getAttribute('aria-pressed'),'false');
  await page.locator('#readerPrev').click();await page.locator('#readerNext').click();await page.waitForFunction(()=>document.querySelector('#readerProgressLabel').textContent==='67%');
  assert.deepEqual(errors,[]);console.log('PASS: collection/cart, approved sample, install event, fit-to-width, page navigation, watermark, dark mode, rapid render');
 } finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
