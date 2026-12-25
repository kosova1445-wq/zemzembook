const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('assets/js/ebooks.js','utf8');
function setup(ok=true){
 const nodes=Object.fromEntries(['#ebookGrid','#ebookCount','#ebookCatalogTitle','#ebookRetry'].map(id=>[id,{innerHTML:'',textContent:'',addEventListener(){}}]));
 const context=vm.createContext({document:{querySelector:s=>nodes[s]||null,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){},dispatchEvent(){}},localStorage:{getItem:()=>null},console:{error(){}},CustomEvent:class{},URLSearchParams,location:{search:''},fetch:async()=>({ok,status:503,json:async()=>[{id:'1',title:'Libri shqip',language:'sq',price:5},{id:'2',title:'English book',language:'en',price:10}]})});
 vm.runInContext(source,context);return {context,nodes};
}
test('catalog renders before a stalled account check; language and search work',async()=>{
 const {context,nodes}=setup();
 vm.runInContext('loadOwnedEbooks=()=>new Promise(()=>{})',context);
 await vm.runInContext('loadEbooks()',context);
 assert.match(nodes['#ebookGrid'].innerHTML,/Libri shqip/);
 assert.doesNotMatch(nodes['#ebookGrid'].innerHTML,/English book/);
 assert.equal(nodes['#ebookCount'].textContent,'1 eBook në katalog.');
 vm.runInContext("ACTIVE_EBOOK_LANGUAGE='en';renderEbookGrid()",context);
 assert.match(nodes['#ebookGrid'].innerHTML,/English book/);
 vm.runInContext("ACTIVE_EBOOK_LANGUAGE='all';renderEbookGrid()",context);
 assert.equal(nodes['#ebookCount'].textContent,'2 eBook-a në katalog.');
});
test('failed request clears loading state and offers retry',async()=>{
 const {context,nodes}=setup(false);await vm.runInContext('loadEbooks()',context);
 assert.equal(nodes['#ebookCount'].textContent,'Ngarkimi nuk përfundoi.');
 assert.match(nodes['#ebookGrid'].innerHTML,/Provo përsëri/);
});
test('optimized catalogue covers match exact original URLs; new/replaced covers fall back',()=>{
 const {context}=setup();
 const [url,path]=vm.runInContext('Object.entries(EBOOK_COVER_PREVIEWS)[0]',context);
 assert.match(path,/^assets\/ebook-catalog-covers\/[a-f0-9-]+\.webp$/);
 context.probe={title:'Cover <test>',cover_url:url};
 assert.equal(vm.runInContext('catalogueCoverUrl(probe)',context),path);
 assert.match(vm.runInContext('cover(probe)',context),/data-original-cover=/);
 assert.match(vm.runInContext('cover(probe)',context),/loading="lazy"/);
 assert.match(vm.runInContext('cover(probe)',context),/Cover &lt;test&gt;/);
 context.probe.cover_url=url+'?new=1';
 assert.equal(vm.runInContext('catalogueCoverUrl(probe)',context),context.probe.cover_url);
 assert.doesNotMatch(vm.runInContext('cover(probe)',context),/data-original-cover=/);
});
test('all mapped derivatives exist and have WebP signatures',()=>{
 const {context}=setup();
 const values=vm.runInContext('Object.values(EBOOK_COVER_PREVIEWS)',context);
 assert.equal(values.length,26);
 for(const path of values){let bytes=fs.readFileSync(path);assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WEBP');assert.ok(bytes.length<=180000,path);}
});
