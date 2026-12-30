const API='https://www.zemzem.al/native-api-stage',KEY='zemzem-native-public',SESSION='zemzem_admin_session';
const q=s=>document.querySelector(s);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const labels={pending:'Në pritje',draft:'Draft',published:'Publikuar',rejected:'Refuzuar',rolled_back:'Rikthyer',publishing:'Në publikim',rolling_back:'Në rikthim',publish_uncertain:'Kërkon verifikim',rollback_uncertain:'Kërkon verifikim'};
const cats={drejtshkrim:'Drejtshkrim',gramatike:'Gramatikë',perkthim:'Përkthim',arabisht:'Arabisht',ajet_hadith:'Ajet/hadith',reference:'Referencë',faqosje:'Formatim',numerim:'Numërim',permbajtje:'Përmbajtje',tjeter:'Tjetër'};
const roles={owner:'Pronari',admin:'Administrator',editor:'Redaktor',corrector:'Korrektues',viewer:'Vetëm lexim'};
const events={submitted:'Raportuar',drafted:'Drafti u krijua',reviewed:'Drafti u shqyrtua',rejected:'Refuzuar',publish_started:'Filloi publikimi',published:'Publikuar',rollback_started:'Filloi rikthimi',rolled_back:'Rikthyer',reconciled:'Verifikuar',batch_publish_started:'Filloi publikimi i përbashkët',batch_published:'Publikuar në grup',batch_rollback_started:'Filloi rikthimi i grupit',batch_rolled_back:'Grupi u rikthye'};
const msg={EDITORIAL_DISABLED:'Moduli ende nuk është aktivizuar.',EDITORIAL_ENGINE_DISABLED:'Redaktimi është në pritje të konfigurimit të motorit PDF.',EDITORIAL_ENGINE_REJECTED:'Redaktimi nuk u krye. Kontrollo zonën, fontin ose PDF-në.',EDITORIAL_VERSION_CHANGED:'Versioni i librit ka ndryshuar. Rihape raportimin.',EDITORIAL_REPORT_STALE:'Raportimi i përket një versioni më të vjetër.',EDITORIAL_SOURCE_HASH_MISMATCH:'Origjinali nuk kaloi verifikimin SHA-256.',EDITORIAL_PUBLISH_DISABLED:'Publikimi ende nuk është aktivizuar.',EDITORIAL_PUBLICATION_UNCERTAIN:'Rezultati nuk u konfirmua. Mos e përsërit; përdor Verifiko rezultatin.',EDITORIAL_RECONCILIATION_REQUIRED:'Nuk u gjet version i konfirmuar. Kërko kontroll teknik.',AUTH_REQUIRED:'Sesioni ka skaduar. Kyçu në Admin eBook.',MFA_REQUIRED:'Kërkohet identifikimi 2FA.',EDITORIAL_EMPTY_REPORT:'Plotëso gabimin, korrigjimin ose shënimin.'};
Object.assign(msg,{EDITORIAL_ADMIN_REQUIRED:'Nuk ke leje për këtë veprim editorial.',EDITORIAL_BATCH_STALE:'Draftet duhet të jenë të të njëjtit libër dhe version aktual. Rifresko dhe përgatiti sërish.',EDITORIAL_BATCH_PREVIEW_REQUIRED:'Shqyrto të gjitha faqet para publikimit.',EDITORIAL_BATCH_OVERLAP:'Zonat e dy korrigjimeve mbivendosen. Rishiko zonat.',EDITORIAL_BATCH_SIZE:'Përzgjidh 2 deri në 4 drafte.',EDITORIAL_ROLE_TARGET_INVALID:'Zgjidh një anëtar aktiv të stafit që nuk është pronar ose administrator.',EDITORIAL_ROLE_INVALID:'Kontrollo ID-në dhe rolin.',EDITORIAL_AREA_INVALID:'Përzgjidh një zonë të vlefshme.',EDITORIAL_REASON_REQUIRED:'Shkruaj arsyen.'});
Object.assign(msg,{EDITORIAL_AI_NOT_CONFIGURED:'AI nuk është konfiguruar. Pronari duhet ta aktivizojë me çelës API.',EDITORIAL_AI_CONSENT_REQUIRED:'Mirato dërgimin e fragmentit te OpenAI.',EDITORIAL_AI_KEY_INVALID:'Çelësi API nuk është i vlefshëm.',EDITORIAL_AI_KEY_REJECTED:'OpenAI nuk e pranoi çelësin ose qasjen në model.',EDITORIAL_AI_PROVIDER_LIMIT:'OpenAI e kufizoi kërkesën; kontrollo kreditë dhe limitet.',EDITORIAL_AI_LOCAL_LIMIT:'Është arritur kufiri ditor ose kërkesa e mëparshme është bërë shumë afër.',EDITORIAL_AI_UNREACHABLE:'Nuk u arrit lidhja me OpenAI. Redaktimi manual vazhdon.',EDITORIAL_AI_PROVIDER_ERROR:'Shërbimi AI nuk e përfundoi kërkesën.',EDITORIAL_AI_INVALID_OUTPUT:'AI nuk ktheu një përgjigje të vlefshme.',EDITORIAL_AI_REFUSED:'Modeli nuk mund ta analizojë këtë fragment.',EDITORIAL_AI_SETTINGS_INVALID:'Kontrollo modelin dhe kufirin ditor.',EDITORIAL_AI_CONFIG_INVALID:'Konfigurimi privat AI kërkon kontroll teknik.'});
let aiState={ready:false},reports=[],picked=null,features={editing:false,publishing:false,permissions:{}},session=null,busy=false,offset=0,total=0,statistics=null,requestSeq=0,searchTimer=null,lastTotal=null,selectedBatch=new Map();
const filters=()=>({state:q('#filter').value,category:q('#categoryFilter').value,ebook_id:q('#bookFilter').value,search:q('#search').value,duplicates:q('#dupeFilter').checked,offset});
const fmtDate=s=>s?new Date(s).toLocaleString('sq-AL'):'';
function updateBatch(){q('#batchCount').textContent=selectedBatch.size;q('#batchPrepare').disabled=!features.publishing||selectedBatch.size<2||selectedBatch.size>4||busy}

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
function renderList(){
 const root=q('#reports');root.replaceChildren();
 for(const r of reports){
  const row=el('div',undefined,'ed-report-row'),b=el('button',undefined,'ed-report');b.type='button';b.setAttribute('aria-current',String(picked===r.id));b.append(el('span',r.title,'ed-title'),el('small','Faqja '+r.page+' · '+(cats[r.category]||r.category)),el('span',labels[r.state]||r.state,'ed-pill '+r.state));
  if(r.duplicates)b.append(el('span','+'+r.duplicates+' të ngjashme','ed-dupe'));
  if(r.reviewed_hash&&r.reviewed_hash===r.draft_hash)b.append(el('span','Shqyrtuar','ed-dupe'));
  b.onclick=()=>{if(busy)return;picked=r.id;renderList();renderDetail(r)};row.append(b);
  if(features.publishing&&r.state==='draft'&&!r.batch_id){
   const label=el('label','Për grup','ed-batch-check'),c=el('input');c.type='checkbox';c.checked=selectedBatch.has(r.id);c.setAttribute('aria-label','Përzgjidh draftin e faqes '+r.page+' për grup');label.prepend(c);
   c.onchange=()=>{if(c.checked){const first=[...selectedBatch.values()][0];if(selectedBatch.size>=4||(first&&first.ebook_id!==r.ebook_id)){c.checked=false;globalStatus('Përzgjidh deri në katër drafte të të njëjtit libër.');return}selectedBatch.set(r.id,r)}else selectedBatch.delete(r.id);updateBatch()};row.append(label)
  }root.append(row);
 }
 if(!root.children.length)root.append(el('div','Nuk ka raportime për filtrat e zgjedhur.','ed-empty'));
 q('#prevPage').disabled=offset===0;q('#nextPage').disabled=offset+reports.length>=total;q('#pageInfo').textContent=total?(offset+1)+'–'+(offset+reports.length)+' / '+total:'0';updateBatch();
}
function updateAi(state){
 aiState=state||{ready:false};const node=q('#aiInfo');node.hidden=!features.permissions.stage;
 node.textContent=aiState.ready?'AI · '+aiState.model+' · '+aiState.remaining+' kërkesa sot':aiState.configured?'AI · joaktiv':'AI · kërkon konfigurim';
 node.classList.toggle('ready',!!aiState.ready)
}
function fillAiDialog(state){
 const f=q('#aiForm');f.elements.key.value='';f.elements.model.value=state.model||'gpt-6-luna';f.elements.daily_limit.value=state.daily_limit||100;f.elements.enabled.checked=!!state.enabled;f.elements.confirm_external.checked=false;f.elements.remove_key.checked=false;
 q('#aiConfigSummary').textContent=state.ready?'Konfiguruar · '+state.remaining+' kërkesa të mbetura sot':state.configured?'Çelësi është ruajtur, asistenti nuk është aktiv.':'Nuk është vendosur çelës API.';
 q('#aiTest').disabled=!state.configured;
}
q('#aiManage').onclick=async()=>{
 const dlg=q('#aiDialog');q('#aiConfigStatus').textContent='Duke kontrolluar konfigurimin…';dlg.showModal();try{const d=await post({op:'ai_status'});updateAi(d.ai);fillAiDialog(d.ai);q('#aiConfigStatus').textContent=''}catch(e){q('#aiConfigStatus').textContent=message(e)}
};
q('#aiClose').onclick=()=>{q('#aiForm').elements.key.value='';q('#aiDialog').close()};
q('#aiDialog').addEventListener('close',()=>{q('#aiForm').elements.key.value=''});
q('#aiForm').onsubmit=async e=>{
 e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type=submit]'),out=q('#aiConfigStatus');if(f.elements.enabled.checked&&!f.elements.confirm_external.checked){out.textContent=msg.EDITORIAL_AI_CONSENT_REQUIRED;return}
 b.disabled=true;out.textContent='Duke ruajtur konfigurimin…';
 try{const d=await post({op:'ai_configure',enabled:f.elements.enabled.checked,model:f.elements.model.value,daily_limit:Number(f.elements.daily_limit.value),key:f.elements.key.value.trim(),confirm_external:f.elements.confirm_external.checked,remove_key:f.elements.remove_key.checked});updateAi(d.ai);fillAiDialog(d.ai);out.textContent='Konfigurimi u ruajt. Testo lidhjen për verifikim.'}catch(e){out.textContent=message(e)}finally{f.elements.key.value='';b.disabled=false}
};
q('#aiTest').onclick=async()=>{
 if(!confirm('Dërgo një fjali sintetike te OpenAI për test? Përdoret një kërkesë API; nuk dërgohet asnjë libër.'))return;
 const b=q('#aiTest'),out=q('#aiConfigStatus');b.disabled=true;out.textContent='Duke testuar lidhjen…';try{const d=await post({op:'ai_test',confirm_external:true});updateAi(d.ai);out.textContent='Lidhja u verifikua me '+d.model+'. Përgjigjja: '+(d.result.suggested_text||d.result.explanation)}catch(e){out.textContent=message(e)}finally{b.disabled=false}
};
function renderStats(d){
 statistics=d.stats||null;const st=statistics?.states||{};
 for(const [key,val] of [['Total',statistics?.total??d.total??reports.length],['Pending',st.pending??d.pending??0],['Draft',st.draft||0],['Published',st.published||0],['Rejected',st.rejected||0]])q('#stat'+key).textContent=val;
 const b=q('#bookFilter'),selected=b.value;b.replaceChildren(new Option('Të gjithë librat',''));
 for(const x of statistics?.books||[])b.append(new Option(x.title+' ('+x.pending+' presin)',x.id));if([...b.options].some(x=>x.value===selected))b.value=selected;
 const book=statistics?.books?.find(x=>x.id===b.value);q('#bookStats').textContent=book?'Gjithsej '+book.total+' · '+book.published+' publikuar · '+book.pending+' presin':(statistics?.duplicates||0)+' raportime të ngjashme';
 q('#roleInfo').textContent='Roli: '+(roles[d.role]||'Administrator');q('#roleManage').hidden=!features.permissions.roles;q('#aiManage').hidden=!features.permissions.roles;updateAi(d.ai);
 const n=statistics?.total;if(typeof n==='number')lastTotal=n;q('#liveNotice').textContent='';
}
async function load({select=picked,keepDetail=false}={}){
 const seq=++requestSeq;
 try{const d=await post({op:'list',...filters()});if(seq!==requestSeq)return;reports=d.reports||[];offset=d.offset??0;total=d.total??reports.length;features={editing:d.editing,publishing:d.publishing,permissions:d.permissions||{stage:true,review:true,publish:d.publishing,roles:false}};
 q('#app').hidden=false;q('#refresh').disabled=false;q('#newReport').disabled=!features.permissions.stage;q('#pending').textContent='('+d.pending+' presin)';globalStatus(features.publishing?'Publikimi përdor versionim të sigurt.':features.editing?'Moduli editorial është aktiv.':'Raportimi aktiv; redaktori PDF nuk është aktivizuar ende.');renderStats(d);
 picked=select;renderList();if(!keepDetail){const r=reports.find(x=>x.id===picked);if(r)renderDetail(r);else{picked=null;q('#detail').replaceChildren(el('div','Përzgjidh një raportim për ta shqyrtuar.','ed-empty'))}}
 }catch(e){if(seq!==requestSeq)return;globalStatus(message(e));q('#refresh').disabled=false;if(e.message==='AUTH_REQUIRED'||e.message==='EDITORIAL_ADMIN_REQUIRED')q('#app').hidden=true}
}
const button=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b};
function textBox(title,value,cls){const d=el('div',undefined,'ed-text '+cls);d.append(el('h3',title),el('div',value||'—'));d.lastChild.dir='auto';return d}
function renderDetail(r){
 const root=q('#detail');root.replaceChildren();const title=el('h2',r.title);root.append(title,el('p','Faqja '+r.page+' · Versioni '+r.file_version+' · '+(r.origin==='admin'?'Administrator':'Lexues')+' · '+(labels[r.state]||r.state),'ed-meta'));
 const boxes=el('div',undefined,'ed-summary');boxes.append(textBox('Teksti origjinal',r.original,'bad'),textBox('Korrigjimi i propozuar',r.proposed,'good'));root.append(boxes);if(r.duplicates)root.append(el('p','Ka '+r.duplicates+' raportime të ngjashme për të njëjtin version, faqe dhe tekst. Kontrolloji para se të publikosh.','ed-warn'));if(r.note)root.append(el('p',r.note,'ed-text-note'));if(r.decision_note)root.append(el('p','Arsyeja e refuzimit: '+r.decision_note,'ed-text-note'));if(r.approved_text!==undefined&&r.state!=='pending')root.append(textBox('Teksti editorial',r.approved_text,'good'));
 if(r.reviewed_at&&r.reviewed_hash===r.draft_hash)root.append(el('p','Shqyrtuar: '+fmtDate(r.reviewed_at)+(r.review_note?' — '+r.review_note:''),'ed-meta'));
 if(r.history?.length){const h=el('details',undefined,'ed-history');h.append(el('summary','Historiku i veprimeve ('+r.history.length+')'));const l=el('ol');for(const x of [...r.history].reverse()){l.append(el('li',(events[x.event]||x.event)+' · '+fmtDate(x.date)+(x.version?' · v'+x.version:'')+(x.actor?' · '+x.actor.slice(0,8)+'…':'')))}h.append(l);root.append(h)}
 const status=el('p','','ed-msg');status.setAttribute('role','status');root.append(status);
 async function action(b,work){if(busy)return;busy=true;b.disabled=true;status.textContent='Duke përpunuar…';try{await work()}catch(e){status.textContent=message(e)}finally{busy=false;b.disabled=false;updateBatch()}}
 if(['publishing','rolling_back','publish_uncertain','rollback_uncertain'].includes(r.state)){
  if(!features.permissions.publish)return;const verify=button('Verifiko rezultatin',()=>action(verify,async()=>{await post(r.batch_id?{op:'batch_reconcile',id:r.batch_id}:{op:'reconcile',id:r.id});await load()}),'ed-primary');root.append(verify);return
 }
 if(r.state==='published'){
  root.append(el('p','Versioni i publikuar: '+r.published_version,'ed-meta'));
  if(features.publishing){const rb=button(r.batch_id?'Rikthe të gjithë grupin':'Rikthe versionin e mëparshëm',()=>{if(confirm('A dëshiron ta publikosh origjinalin si version të ri? Versionet e mëparshme ruhen.'))action(rb,async()=>{await post(r.batch_id?{op:'batch_rollback',id:r.batch_id}:{op:'rollback',id:r.id});await load()})},'ed-danger');root.append(rb)}return
 }
 if(!['pending','draft'].includes(r.state)||!features.permissions.stage)return;
 const actions=el('div',undefined,'ed-actions');root.append(actions);
 const edit=button('Hap faqen në PDF',()=>action(edit,async()=>{const d=await post({op:'inspect',id:r.id});status.textContent='';mountEditor(root,r,d,status,action)}),'ed-primary');edit.disabled=!features.editing;actions.append(edit);
 if(r.state==='draft'&&features.editing){const draft=button('Shiko draftin e ruajtur',()=>action(draft,async()=>{const d=await post({op:'draft',id:r.id});showDraft(root,r,d,status,action)}));actions.append(draft)}
 if(!features.permissions.review)return;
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
 const previous=r.rect||(!d.stale?r.selection_rect:null);
 if(previous){draw(previous.slice(0,2),previous.slice(2));tools.append(el('p',r.rect?'Zona e draftit të ruajtur.':'Zona e sugjeruar nga përzgjedhja e lexuesit. Verifiko kufijtë.','ed-meta'))}

 const label=el('label','Korrigjimi që do të vendoset'),replacement=el('textarea');replacement.rows=4;replacement.maxLength=2000;replacement.dir='auto';replacement.value=r.approved_text??r.proposed??'';label.append(replacement);tools.append(label);
 const helper=el('div',undefined,'ed-helper'),localResults=el('div'),aiResults=el('div'),controls=el('div',undefined,'ed-actions');
 const suggest=button('Kontrollo tipografinë',()=>action(suggest,async()=>{const x=await post({op:'suggest',id:r.id,text:replacement.value});localResults.replaceChildren();if(x.manual){localResults.append(el('p','Kjo kategori kërkon verifikim njerëzor; nuk sugjerohet ndryshim automatik.','ed-meta'));return}if(!x.suggestions?.length){localResults.append(el('p','Nuk u gjetën probleme tipografike të thjeshta.','ed-meta'));return}for(const item of x.suggestions){const card=el('div',undefined,'ed-text good');card.append(el('p',item.message),el('p',item.text),button('Përdor sugjerimin',()=>{replacement.value=item.text}));localResults.append(card)}}));
 const ai=button('Sugjero me AI',()=>{
  if(!aiState.ready){aiResults.replaceChildren(el('p','AI nuk është aktivizuar ende. '+(features.permissions.roles?'Hap Konfigurimi AI.':'Kontakto pronarin.'),'ed-warn'));return}
  const before=replacement.value;const text=before.trim()||r.original||'';
  if(!text){aiResults.replaceChildren(el('p','Shkruaj fragmentin për analizë.','ed-warn'));return}
  if(!confirm('Dërgo tekstin origjinal dhe korrigjimin e propozuar (vetëm këto fragmente) te OpenAI? Kërkesa mund të ketë kosto API.'))return;
  action(ai,async()=>{aiResults.replaceChildren(el('p','AI po analizon fragmentin…','ed-meta'));try{
   const x=await post({op:'ai_suggest',id:r.id,text,confirm_external:true});updateAi(x.ai);const z=x.result,card=el('section',undefined,'ed-ai-card');card.append(el('h3','Asistenti AI · '+x.model),el('p',z.explanation||'Kontrollo rezultatin.','ed-meta'));
   if(z.status==='manual_review')card.append(el('p','Kërkohet shqyrtim njerëzor. Nuk ofrohet zëvendësim automatik.','ed-warn'));
   else if(z.status==='no_change')card.append(el('p','Nuk u propozua ndryshim.','ed-meta'));
   if(z.changes?.length){const l=el('ul');for(const c of z.changes)l.append(el('li',c));card.append(l)}
   if(z.can_apply){const cmp=el('div',undefined,'ed-summary');cmp.append(textBox('Teksti për analizë',text,'bad'),textBox('Propozimi AI',z.suggested_text,'good'));card.append(cmp);
    card.append(button('Vendos në draft',()=>{if(replacement.value!==before&&!confirm('Teksti editorial ka ndryshuar ndërkohë. Ta zëvendësosh me propozimin AI?'))return;replacement.value=z.suggested_text;card.append(el('p','Sugjerimi u vendos në fushën e korrigjimit. Përgatit parapamjen dhe kontrolloje.','ed-meta'))},'ed-primary'))
   }aiResults.replaceChildren(card)
  }catch(e){aiResults.replaceChildren(el('p',message(e),'ed-warn'));throw e}})
 },'ed-ai-button');
 controls.append(suggest,ai);helper.append(controls,el('p','AI vetëm sugjeron. Redaktori kontrollon tekstin dhe administratorit i mbetet publikimi.','ed-meta'),localResults,aiResults);tools.append(helper);
 const sizes=el('div',undefined,'ed-controls'),sizeLabel=el('label','Madhësia (pt)'),size=el('input');size.type='number';size.min='5';size.max='48';size.step='0.5';size.value=r.font_size||12;sizeLabel.append(size);
 const dirLabel=el('label','Drejtimi'),dir=el('select');for(const [v,t] of [['auto','Automatik'],['ltr','Shqip / LTR'],['rtl','Arabisht / RTL']]){const o=el('option',t);o.value=v;dir.append(o)}dir.value=r.direction||'auto';dirLabel.append(dir);sizes.append(sizeLabel,dirLabel);tools.append(sizes);
 let review=null;if(d.stale){const warning=el('p','Raportimi është nga një version i vjetër. Verifiko tekstin në versionin aktual.','ed-warn');tools.append(warning);const l=el('label','E kontrollova versionin aktual.','ed-checkbox');review=el('input');review.type='checkbox';l.prepend(review);tools.append(l)}
 if(d.meta.mode==='rebuild_page')tools.append(el('p','Faqja e redaktuar rindërtohet në rezolucion të lartë; pjesa tjetër e librit mbetet e pandryshuar. Kontrollo pamjen dhe tekstin para publikimit. Lidhjet e brendshme në këtë faqe mund të humbasin.','ed-warn'));
 if(d.meta.rotation)tools.append(el('p','Faqja e rrotulluar nuk mbështetet nga ky redaktor.','ed-warn'));
 const stage=button('Përgatit parapamjen',()=>action(stage,async()=>{if(!rect||rect[2]-rect[0]<.002||rect[3]-rect[1]<.002)throw new Error('EDITORIAL_AREA_INVALID');const x=await post({op:'stage',id:r.id,sha256:d.meta.sha256,rect,replacement:replacement.value,font_size:Number(size.value),direction:dir.value,reviewed_latest:review?.checked===true});status.textContent='Parapamja u krijua. Krahaso faqen para publikimit.';showDraft(root,r,{...x,before:d.image},status,action)}),'ed-primary');stage.disabled=!!d.meta.rotation;tools.append(stage);
 grid.append(preview,tools);root.append(grid);
}
function compareImages(before,after){
 const pair=el('div',undefined,'ed-compare');
 for(const [label,src] of [['Para',before],['Pas',after]])if(src){const panel=el('figure');panel.append(el('figcaption',label));const img=el('img');img.alt=label+' korrigjimit';img.src=src;panel.append(img);pair.append(panel)}
 return pair
}
function showDraft(root,r,d,status,action){
 root.querySelector('.ed-draft')?.remove();const box=el('section',undefined,'ed-draft ed-preview');box.append(el('h3','Parapamja e versionit të korrigjuar'),compareImages(d.before,d.image));
 if(!d.before){const compare=button('Krahaso me origjinalin',()=>action(compare,async()=>{const z=await post({op:'inspect',id:r.id});if(z.meta.sha256!==r.source_hash)throw new Error('EDITORIAL_VERSION_CHANGED');box.querySelector('.ed-compare').replaceWith(compareImages(z.image,d.image));compare.remove()}));box.append(compare)}
 const line=el('div',undefined,'ed-actions ed-btn-line');
 if(features.permissions.review){const review=button('Shëno si të shqyrtuar',()=>action(review,async()=>{await post({op:'review',id:r.id,draft_hash:d.draft_hash});await load()}));line.append(review)}
 if(features.publishing){const approve=button('Aprovo dhe publiko',()=>{if(!confirm('A e kontrollove parapamjen? Do të publikohet një PDF i ri, ndërsa versioni paraprak ruhet.'))return;action(approve,async()=>{await post({op:'publish',id:r.id,draft_hash:d.draft_hash});selectedBatch.delete(r.id);await load()})},'ed-primary');line.append(approve)}
 line.append(el('span','Publikimi ruan versionin e mëparshëm.','ed-meta'));box.append(line);root.append(box);box.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function filterChange(){offset=0;picked=null;load()}
q('#batchPrepare').onclick=async()=>{
 if(busy||selectedBatch.size<2)return;busy=true;updateBatch();const root=q('#detail');root.replaceChildren(el('h2','Publikim i përbashkët'),el('p','Duke përgatitur versionin…','ed-meta'));
 try{
  const g=await post({op:'batch_stage',ids:[...selectedBatch.keys()]});const seen=new Set(),body=el('section'),status=el('p','Kontrollo çdo faqe të korrigjuar.','ed-msg');root.replaceChildren(el('h2',g.count+' korrigjime në një version'),status,body);
  const choices=el('div',undefined,'ed-actions');root.insertBefore(choices,body);
  const approve=button('Aprovo dhe publiko grupin',async()=>{if(busy||seen.size!==g.pages.length||!confirm('Publiko të gjitha korrigjimet si një version të ri?'))return;busy=true;approve.disabled=true;try{await post({op:'batch_publish',id:g.id,draft_hash:g.draft_hash});selectedBatch.clear();await load({select:null});globalStatus('Korrigjimet u publikuan në një version të ri.')}catch(e){status.textContent=message(e)}finally{busy=false;updateBatch();approve.disabled=seen.size!==g.pages.length}},'ed-primary');approve.disabled=true;
  root.append(approve);
  for(const page of g.pages){const b=button('Faqja '+page,async()=>{if(busy)return;busy=true;b.disabled=true;status.textContent='Duke përgatitur parapamjen…';try{const v=await post({op:'batch_preview',id:g.id,page});body.replaceChildren(compareImages(v.before,v.after));seen.add(page);b.textContent='✓ Faqja '+page;status.textContent='Shqyrtuar '+seen.size+' / '+g.pages.length+' faqe.';approve.disabled=seen.size!==g.pages.length}catch(e){status.textContent=message(e)}finally{b.disabled=false;busy=false}});choices.append(b)}
 }catch(e){root.append(el('p',message(e),'ed-warn'))}finally{busy=false;updateBatch()}
};
function displayRoles(rows){const r=q('#roleRows');r.replaceChildren();for(const [id,role] of Object.entries(rows||{}))r.append(el('p',id+' · '+(roles[role]||role),'ed-meta'));if(!r.children.length)r.append(el('p','Ende nuk ka role editoriale të caktuara.','ed-meta'))}
q('#roleManage').onclick=async()=>{const dlg=q('#roleDialog');q('#roleStatus').textContent='';dlg.showModal();try{displayRoles((await post({op:'roles'})).roles)}catch(e){q('#roleStatus').textContent=message(e)}};
q('#closeRoles').onclick=()=>q('#roleDialog').close();
q('#roleForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type=submit]');b.disabled=true;try{const d=await post({op:'set_role',...Object.fromEntries(new FormData(f))});displayRoles(d.roles);q('#roleStatus').textContent='Roli u ruajt.';f.reset()}catch(x){q('#roleStatus').textContent=message(x)}finally{b.disabled=false}};
document.querySelectorAll('.ed-metric').forEach(b=>b.onclick=()=>{q('#filter').value=b.dataset.state;filterChange()});
for(const id of ['filter','bookFilter','categoryFilter','dupeFilter'])q('#'+id).onchange=filterChange;
q('#search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(filterChange,300)};
q('#prevPage').onclick=()=>{offset=Math.max(0,offset-100);load()};q('#nextPage').onclick=()=>{offset+=100;load()};
q('#refresh').onclick=()=>load();
setInterval(async()=>{if(document.hidden||busy||q('#app').hidden||lastTotal===null)return;try{const d=await post({op:'list',...filters(),offset:0});const n=d.stats?.total;if(typeof n==='number'&&n>lastTotal)q('#liveNotice').textContent='🔔 '+(n-lastTotal)+' raportime të reja — kliko Rifresko.'}catch{}},60000);
q('#newReport').onclick=async()=>{const dlg=q('#createDialog'),s=q('#createStatus'),b=q('#books');s.textContent='Duke ngarkuar librat…';b.replaceChildren();dlg.showModal();try{for(const x of await books()){const o=el('option',x.title);o.value=x.id;b.append(o)}s.textContent=b.children.length?'':'Nuk u gjetën libra.'}catch(e){s.textContent=message(e)}};
q('#closeCreate').onclick=()=>q('#createDialog').close();
q('#createForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,data=Object.fromEntries(new FormData(form)),submit=form.querySelector('[type=submit]');submit.disabled=true;try{const d=await post({op:'create',...data,page:Number(data.page)});q('#createDialog').close();form.reset();await load({select:d.id})}catch(e){q('#createStatus').textContent=message(e)}finally{submit.disabled=false}};
load();
