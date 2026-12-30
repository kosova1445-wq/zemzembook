const API='https://www.zemzem.al/native-api-stage',KEY='zemzem-native-public',SESSION='zemzem_admin_session';
const q=s=>document.querySelector(s);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const labels={pending:'Në pritje',draft:'Draft',published:'Publikuar',rejected:'Refuzuar',rolled_back:'Rikthyer',publishing:'Në publikim',rolling_back:'Në rikthim',publish_uncertain:'Kërkon verifikim',rollback_uncertain:'Kërkon verifikim'};
const cats={drejtshkrim:'Drejtshkrim',perkthim:'Përkthim',arabisht:'Arabisht',reference:'Referencë',faqosje:'Faqosje',tjeter:'Tjetër'};
const msg={EDITORIAL_DISABLED:'Moduli ende nuk është aktivizuar.',EDITORIAL_ENGINE_DISABLED:'Redaktimi është në pritje të konfigurimit të motorit PDF.',EDITORIAL_ENGINE_REJECTED:'Redaktimi nuk u krye. Kontrollo zonën, fontin ose PDF-në.',EDITORIAL_VERSION_CHANGED:'Versioni i librit ka ndryshuar. Rihape raportimin.',EDITORIAL_REPORT_STALE:'Raportimi i përket një versioni më të vjetër.',EDITORIAL_SOURCE_HASH_MISMATCH:'Origjinali nuk kaloi verifikimin SHA-256.',EDITORIAL_PUBLISH_DISABLED:'Publikimi ende nuk është aktivizuar.',EDITORIAL_PUBLICATION_UNCERTAIN:'Rezultati nuk u konfirmua. Mos e përsërit; përdor Verifiko rezultatin.',EDITORIAL_RECONCILIATION_REQUIRED:'Nuk u gjet version i konfirmuar. Kërko kontroll teknik.',AUTH_REQUIRED:'Sesioni ka skaduar. Kyçu në Admin eBook.',MFA_REQUIRED:'Kërkohet identifikimi 2FA.',EDITORIAL_EMPTY_REPORT:'Plotëso gabimin, korrigjimin ose shënimin.'};
let reports=[],picked=null,features={editing:false,publishing:false},session=null,busy=false;
const message=e=>msg[e.message]||'Kërkesa nuk u krye ('+String(e.message||'gabim').slice(0,100)+').';
async function parse(r){let d;try{d=await r.json()}catch{throw new Error('HTTP '+r.status)}if(!r.ok||d?.error)throw new Error(d?.error||'HTTP '+r.status);return d}
async function getSession(){
 try{session=JSON.parse(sessionStorage.getItem(SESSION)||'null')}catch{}
 if(!session?.access_token)throw new Error('AUTH_REQUIRED');
 if((session.expires_at||0)<=Date.now()/1000+60){
  const r=await parse(await fetch(API+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token}),cache:'no-store'}));
  session={...r,expires_at:Math.floor(Date.now()/1000)+r.expires_in};sessionStorage.setItem(SESSION,JSON.stringify(session));
 }
 return session.access_token;
}
async function post(body){const t=await getSession();return parse(await fetch(API+'/functions/v1/ebook-editorial',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'}))}
async function books(){const t=await getSession();return parse(await fetch(API+'/rest/v1/ebooks?select=id,title&order=title.asc&limit=1000',{headers:{apikey:KEY,Authorization:'Bearer '+t},cache:'no-store'}))}
function globalStatus(s){q('#globalStatus').textContent=s}
function renderList(){const root=q('#reports');root.replaceChildren();const term=q('#search').value.toLocaleLowerCase(),filter=q('#filter').value;
 for(const r of reports.filter(r=>(!filter||r.state===filter)&&(!term||[r.title,r.original,r.proposed].join(' ').toLocaleLowerCase().includes(term)))){
  const b=el('button',undefined,'ed-report');b.type='button';b.setAttribute('aria-current',String(picked===r.id));b.append(el('span',r.title,'ed-title'),el('small','Faqja '+r.page+' · '+(cats[r.category]||r.category)),el('span',labels[r.state]||r.state,'ed-pill'));b.onclick=()=>{if(busy)return;picked=r.id;renderList();renderDetail(r)};root.append(b);
 }if(!root.children.length)root.append(el('div','Nuk ka raportime.','ed-empty'));
}
async function load({select=picked}={}){
 try{const d=await post({op:'list'});reports=d.reports||[];features={editing:d.editing,publishing:d.publishing};q('#app').hidden=false;q('#refresh').disabled=false;q('#newReport').disabled=false;q('#pending').textContent='('+d.pending+' presin)';globalStatus(features.publishing?'Publikimi përdor versionim të sigurt të PDF-së.':features.editing?'Redaktimi aktiv; publikimi është i bllokuar deri në verifikim.':'Raportimi aktiv; redaktori PDF nuk është aktivizuar ende.');
 picked=select;renderList();if(picked){const r=reports.find(x=>x.id===picked);if(r)renderDetail(r);else q('#detail').replaceChildren(el('div','Raportimi nuk u gjet.','ed-empty'))}
 }catch(e){globalStatus(message(e));q('#refresh').disabled=false;}
}
const button=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b};
function textBox(title,value,cls){const d=el('div',undefined,'ed-text '+cls);d.append(el('h3',title),el('div',value||'—'));d.lastChild.dir='auto';return d}
function renderDetail(r){
 const root=q('#detail');root.replaceChildren();const title=el('h2',r.title);root.append(title,el('p','Faqja '+r.page+' · Versioni '+r.file_version+' · '+(r.origin==='admin'?'Administrator':'Lexues')+' · '+(labels[r.state]||r.state),'ed-meta'));
 const boxes=el('div',undefined,'ed-summary');boxes.append(textBox('Teksti origjinal',r.original,'bad'),textBox('Korrigjimi i propozuar',r.proposed,'good'));root.append(boxes);if(r.note)root.append(el('p',r.note,'ed-text-note'));if(r.decision_note)root.append(el('p','Arsyeja e refuzimit: '+r.decision_note,'ed-text-note'));if(r.approved_text!==undefined&&r.state!=='pending')root.append(textBox('Teksti editorial',r.approved_text,'good'));
 const status=el('p','','ed-msg');status.setAttribute('role','status');root.append(status);
 async function action(b,work){if(busy)return;busy=true;b.disabled=true;status.textContent='Duke përpunuar…';try{await work()}catch(e){status.textContent=message(e)}finally{busy=false;b.disabled=false}}
 if(['publishing','rolling_back','publish_uncertain','rollback_uncertain'].includes(r.state)){
  const verify=button('Verifiko rezultatin',()=>action(verify,async()=>{await post({op:'reconcile',id:r.id});await load()}),'ed-primary');root.append(verify);return
 }
 if(r.state==='published'){
  root.append(el('p','Versioni i publikuar: '+r.published_version,'ed-meta'));
  if(features.publishing){const rb=button('Rikthe versionin e mëparshëm',()=>{if(confirm('A dëshiron ta publikosh origjinalin si version të ri? Versionet e mëparshme ruhen.'))action(rb,async()=>{await post({op:'rollback',id:r.id});await load()})},'ed-danger');root.append(rb)}return
 }
 if(!['pending','draft'].includes(r.state))return;
 const actions=el('div',undefined,'ed-actions');root.append(actions);
 const edit=button('Hap faqen në PDF',()=>action(edit,async()=>{const d=await post({op:'inspect',id:r.id});status.textContent='';mountEditor(root,r,d,status,action)}),'ed-primary');edit.disabled=!features.editing;actions.append(edit);
 if(r.state==='draft'&&features.editing){const draft=button('Shiko draftin e ruajtur',()=>action(draft,async()=>{const d=await post({op:'draft',id:r.id});showDraft(root,r,d,status,action)}));actions.append(draft)}
 const reject=el('div',undefined,'ed-reject'),input=el('textarea');input.placeholder='Arsyeja e refuzimit';input.maxLength=1000;input.rows=2;const rb=button('Refuzo raportimin',()=>action(rb,async()=>{if(!input.value.trim())throw new Error('EDITORIAL_REASON_REQUIRED');await post({op:'reject',id:r.id,decision_note:input.value});await load()}),'ed-danger');reject.append(el('h3','Refuzimi'),input,rb);root.append(reject);
}
function mountEditor(root,r,d,status,action){
 root.querySelector('.ed-edit')?.remove();root.querySelector('.ed-draft')?.remove();
 const grid=el('div',undefined,'ed-edit'),preview=el('div',undefined,'ed-preview'),wrap=el('div',undefined,'ed-image-wrap'),img=el('img'),box=el('div',undefined,'ed-box');img.alt='Faqja origjinale e PDF-së';img.src=d.image;box.hidden=true;wrap.append(img,box);preview.append(el('h3','Origjinali · v'+d.version),wrap);
 const tools=el('div');tools.append(el('h3','Përzgjidh zonën e gabimit'),el('p','Tërhiq një drejtkëndësh rreth tekstit me gabim në faqen origjinale.','ed-meta'));
 let rect=null,start=null;
 const point=e=>{const b=wrap.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))]};
 const coordinates=el('p','Asnjë zonë e zgjedhur','ed-meta');
 function draw(a,b){rect=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];box.hidden=false;Object.assign(box.style,{left:rect[0]*100+'%',top:rect[1]*100+'%',width:(rect[2]-rect[0])*100+'%',height:(rect[3]-rect[1])*100+'%'});coordinates.textContent='Zona: '+Math.round((rect[2]-rect[0])*100)+'% × '+Math.round((rect[3]-rect[1])*100)+'%'}
 wrap.onpointerdown=e=>{if(busy)return;start=point(e);wrap.setPointerCapture(e.pointerId);draw(start,start);e.preventDefault()};wrap.onpointermove=e=>{if(start)draw(start,point(e))};wrap.onpointerup=e=>{if(start){draw(start,point(e));start=null}};wrap.onpointercancel=()=>{start=null};
 tools.append(coordinates);
 const label=el('label','Korrigjimi që do të vendoset'),replacement=el('textarea');replacement.rows=4;replacement.maxLength=2000;replacement.dir='auto';replacement.value=r.approved_text??r.proposed??'';label.append(replacement);tools.append(label);
 const sizes=el('div',undefined,'ed-controls'),sizeLabel=el('label','Madhësia (pt)'),size=el('input');size.type='number';size.min='5';size.max='48';size.step='0.5';size.value=r.font_size||12;sizeLabel.append(size);
 const dirLabel=el('label','Drejtimi'),dir=el('select');for(const [v,t] of [['auto','Automatik'],['ltr','Shqip / LTR'],['rtl','Arabisht / RTL']]){const o=el('option',t);o.value=v;dir.append(o)}dir.value=r.direction||'auto';dirLabel.append(dir);sizes.append(sizeLabel,dirLabel);tools.append(sizes);
 let review=null;if(d.stale){const warning=el('p','Raportimi është nga një version i vjetër. Verifiko tekstin në versionin aktual.','ed-warn');tools.append(warning);const l=el('label','E kontrollova versionin aktual.','ed-checkbox');review=el('input');review.type='checkbox';l.prepend(review);tools.append(l)}
 if(d.meta.mode==='rebuild_page')tools.append(el('p','Faqja e redaktuar rindërtohet në rezolucion të lartë; pjesa tjetër e librit mbetet e pandryshuar. Kontrollo pamjen dhe tekstin para publikimit. Lidhjet e brendshme në këtë faqe mund të humbasin.','ed-warn'));
 if(d.meta.rotation)tools.append(el('p','Faqja e rrotulluar nuk mbështetet nga ky redaktor.','ed-warn'));
 const stage=button('Përgatit parapamjen',()=>action(stage,async()=>{if(!rect||rect[2]-rect[0]<.002||rect[3]-rect[1]<.002)throw new Error('EDITORIAL_AREA_INVALID');const x=await post({op:'stage',id:r.id,sha256:d.meta.sha256,rect,replacement:replacement.value,font_size:Number(size.value),direction:dir.value,reviewed_latest:review?.checked===true});status.textContent='Parapamja u krijua. Krahaso faqen para publikimit.';showDraft(root,r,x,status,action)}),'ed-primary');stage.disabled=!!d.meta.rotation;tools.append(stage);
 grid.append(preview,tools);root.append(grid);
}
function showDraft(root,r,d,status,action){
 root.querySelector('.ed-draft')?.remove();const box=el('section',undefined,'ed-draft ed-preview');box.append(el('h3','Parapamja e versionit të korrigjuar'));
 const img=el('img');img.alt='Faqja e korrigjuar';img.src=d.image;img.style.cssText='width:min(100%,700px);display:block;margin:0 auto';box.append(img);
 const approve=button('Aprovo dhe publiko',()=>{if(!confirm('A e kontrollove parapamjen? Do të publikohet një PDF i ri, ndërsa versioni paraprak ruhet.'))return;action(approve,async()=>{await post({op:'publish',id:r.id,draft_hash:d.draft_hash});await load()})},'ed-primary');approve.disabled=!features.publishing;const line=el('div',undefined,'ed-actions ed-btn-line');line.append(approve,el('span',features.publishing?'Publikimi ruan versionin e mëparshëm.':'Publikimi është i bllokuar deri në verifikim.','ed-meta'));box.append(line);root.append(box);box.scrollIntoView({behavior:'smooth',block:'nearest'});
}
q('#search').oninput=renderList;q('#filter').onchange=renderList;q('#refresh').onclick=()=>load();
q('#newReport').onclick=async()=>{const dlg=q('#createDialog'),s=q('#createStatus'),b=q('#books');s.textContent='Duke ngarkuar librat…';b.replaceChildren();dlg.showModal();try{for(const x of await books()){const o=el('option',x.title);o.value=x.id;b.append(o)}s.textContent=b.children.length?'':'Nuk u gjetën libra.'}catch(e){s.textContent=message(e)}};
q('#closeCreate').onclick=()=>q('#createDialog').close();
q('#createForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,data=Object.fromEntries(new FormData(form)),submit=form.querySelector('[type=submit]');submit.disabled=true;try{const d=await post({op:'create',...data,page:Number(data.page)});q('#createDialog').close();form.reset();await load({select:d.id})}catch(e){q('#createStatus').textContent=message(e)}finally{submit.disabled=false}};
load();
