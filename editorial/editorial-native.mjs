/* ZemZem Editorial — private native backend module. No secrets in this module. */
import {mkdir,readFile,writeFile,readdir,rename,unlink,stat,realpath,copyFile,open,statfs} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
const FAIL=(status,code)=>Object.assign(new Error(code),{status,code});
const check=(cond,status,code)=>{if(!cond)throw FAIL(status,code)};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const bounded=(v,max)=>{check(typeof v==='string'&&[...v].length<=max,400,'EDITORIAL_TEXT_INVALID');return v.trim()};
const pageNum=v=>{check(Number.isSafeInteger(v)&&v>0&&v<=100000,400,'EDITORIAL_PAGE_INVALID');return v};
const category=v=>{check(['drejtshkrim','perkthim','arabisht','reference','faqosje','tjeter'].includes(v),400,'EDITORIAL_CATEGORY_INVALID');return v};
const first=r=>r.rows[0];
const digest=async path=>{const hash=createHash('sha256');for await(const buf of createReadStream(path))hash.update(buf);return hash.digest('hex')};
const safeReport=r=>{const {draftPath,backupPath,originalAsset,operation,...view}=r;return view};
const HERE=dirname(fileURLToPath(import.meta.url));
const DATA=resolve(HERE,'editorial-data');
const CONFIG=resolve(HERE,'editorial-config.json');
const ENGINE=resolve(HERE,'pdf_editor.py');
const MAX=200*1024*1024;
async function settings(){try{const s=JSON.parse(await readFile(CONFIG,'utf8'));return {enabled:s.enabled===true,editing:s.editing===true,publishing:s.publishing===true,python:typeof s.python==='string'&&s.python.startsWith('/')?s.python:''}}catch{return {enabled:false,editing:false,publishing:false,python:''}}}
async function engine(config,action,source,page,path,output,data){
 check(config.editing&&config.python,503,'EDITORIAL_ENGINE_DISABLED');
 const args=[ENGINE,action,source,String(page),path,...(output?['--output',output]:[])];
 const result=await new Promise((res,rej)=>{
  const child=spawn(config.python,args,{stdio:['pipe','pipe','pipe'],cwd:HERE,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',PYTHONNOUSERSITE:'1'}});
  let out='',err='',timed=false;const timer=setTimeout(()=>{timed=true;child.kill('SIGKILL')},90000);
  child.stdout.on('data',b=>{out+=b;if(out.length>32768)child.kill('SIGKILL')});
  child.stderr.on('data',b=>{if(err.length<4096)err+=b});
  child.on('error',()=>{clearTimeout(timer);rej(FAIL(503,'EDITORIAL_ENGINE_UNAVAILABLE'))});
  child.stdin.on('error',()=>{});
  child.on('close',code=>{clearTimeout(timer);if(timed)return rej(FAIL(504,'EDITORIAL_ENGINE_TIMEOUT'));try{const r=JSON.parse(out);if(code!==0||!sha(r.sha256))return rej(FAIL(422,'EDITORIAL_ENGINE_REJECTED'));res(r)}catch{return rej(FAIL(422,'EDITORIAL_ENGINE_REJECTED'))}});
  child.stdin.end(data?JSON.stringify(data):'');
 });return result;
}
async function initData(){
 await mkdir(DATA,{recursive:true,mode:0o700});
 check(await realpath(DATA)===DATA,503,'EDITORIAL_PRIVATE_ROOT_INVALID');
}
async function readReport(id){check(uuid(id),400,'EDITORIAL_ID_INVALID');try{return JSON.parse(await readFile(resolve(DATA,id+'.json'),'utf8'))}catch{throw FAIL(404,'EDITORIAL_REPORT_NOT_FOUND')}}
async function saveReport(r){const dest=resolve(DATA,r.id+'.json'),tmp=dest+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,JSON.stringify(r),{mode:0o600,flag:'wx'});await rename(tmp,dest)}finally{await unlink(tmp).catch(()=>{})}}
async function allReports(){const names=(await readdir(DATA)).filter(n=>n.endsWith('.json')&&uuid(n.slice(0,-5)));check(names.length<=25000,503,'EDITORIAL_RETENTION_REQUIRED');const rows=[];for(const n of names){try{rows.push(JSON.parse(await readFile(resolve(DATA,n),'utf8')))}catch{}}return rows.sort((a,b)=>b.created_at.localeCompare(a.created_at))}
const image=async p=>{const s=await stat(p);check(s.size<=12*1024*1024,422,'EDITORIAL_PREVIEW_LIMIT');return 'data:image/png;base64,'+(await readFile(p)).toString('base64')};
const validateRect=r=>{check(Array.isArray(r)&&r.length===4&&r.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&r[2]-r[0]>=.002&&r[3]-r[1]>=.002&&(r[2]-r[0])*(r[3]-r[1])<=.5,400,'EDITORIAL_AREA_INVALID');return r};
export function makeEditorial({pool,privateRoot,auth,growthAdmin,resolveAsset,tx,cleanName,clock=()=>Date.now()}){
 const now=()=>new Date(clock()).toISOString();
 async function admin(req,write=false){
  const actor=await growthAdmin(req,'ebooks');
  if(write){const a=first(await pool.query("SELECT role FROM migration_private.admin_users WHERE user_id=$1 AND active=true AND role IN ('owner','admin')",[actor.user.id]));check(a,403,'EDITORIAL_ADMIN_REQUIRED')}
  return actor.user;
 }
 async function active(c,id){
  const rows=(await c.query("SELECT f.id,f.version,f.storage_path,s.private_file,s.sha256,s.byte_count FROM migration_stage.ebook_files f JOIN migration_snapshot.storage_objects s ON s.bucket_id='ebook-files' AND s.object_name=f.storage_path WHERE f.ebook_id=$1 AND f.format='pdf' AND f.is_active ORDER BY f.version DESC LIMIT 2",[id])).rows;
  check(rows.length===1,409,'EDITORIAL_ACTIVE_PDF_NOT_UNIQUE');return rows[0]
 }
 async function source(c,id){
  const a=await active(c,id),f=await resolveAsset(privateRoot,a.private_file);
  check(f.bytes>0&&f.bytes<=MAX,413,'EDITORIAL_PDF_SIZE_LIMIT');
  const actual=await digest(f.path);check(sha(a.sha256)&&actual===a.sha256,409,'EDITORIAL_SOURCE_HASH_MISMATCH');
  return {...a,path:f.path,hash:actual,bytes:f.bytes}
 }
 async function locked(key,fn){return tx(pool,async c=>{await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['zemzem-editorial:'+key]);return fn(c)})}
 async function existingVersion(c,book,id){return first(await c.query("SELECT f.id,f.version,f.is_active,s.sha256,s.private_file FROM migration_stage.ebook_files f JOIN migration_snapshot.storage_objects s ON s.bucket_id='ebook-files' AND s.object_name=f.storage_path WHERE f.ebook_id=$1 AND f.id=$2 AND f.format='pdf'",[book,id]))}
 // Same row lock as the existing uploader; stale active version is checked inside the transaction.
 async function newVersion(c,book,current,filepath,expectedHash,objectId,user,filename){
  await c.query('SELECT id FROM migration_stage.ebooks WHERE id=$1 FOR UPDATE',[book]);
  const old=await active(c,book);
  check(old.id===current.id&&old.sha256===current.hash,409,'EDITORIAL_VERSION_CHANGED');
  const root=await realpath(privateRoot),dir=resolve(root,'migration_v1');
  await mkdir(dir,{recursive:true,mode:0o700});check(await realpath(dir)===dir,503,'EDITORIAL_PRIVATE_ROOT_INVALID');
  const len=(await stat(filepath)).size;check(len>=8&&len<=MAX,413,'EDITORIAL_PDF_SIZE_LIMIT');
  const disk=await statfs(dir);check(Number(disk.bavail)*Number(disk.bsize)>len*2,507,'EDITORIAL_DISK_SPACE');
  const relative='migration_v1/'+objectId+'.asset',dest=resolve(root,relative),temporary=dest+'.part';
  // Write a new immutable object; the old PDF and database version are untouched.
  const f=await open(temporary,'wx',0o600);let complete=false;
  try{
   for await(const chunk of createReadStream(filepath)){let off=0;while(off<chunk.length){const w=await f.write(chunk,off,chunk.length-off,null);check(w.bytesWritten>0,500,'EDITORIAL_WRITE_FAILED');off+=w.bytesWritten}}
   await f.sync();await f.close();check(await digest(temporary)===expectedHash,409,'EDITORIAL_DRAFT_HASH_MISMATCH');
   await rename(temporary,dest);
   const version=first(await c.query("SELECT coalesce(max(version),0)+1 AS version FROM migration_stage.ebook_files WHERE ebook_id=$1 AND format='pdf'",[book])).version;
   const objectName='local/'+objectId+'.asset';
   await c.query("UPDATE migration_stage.ebook_files SET is_active=false,updated_at=now() WHERE ebook_id=$1 AND format='pdf' AND is_active",[book]);
   const row=first(await c.query("INSERT INTO migration_stage.ebook_files(ebook_id,format,storage_path,original_filename,mime_type,file_size_bytes,version,is_active) VALUES($1,'pdf',$2,$3,'application/pdf',$4,$5,true) RETURNING id,version",[book,objectName,cleanName(filename,'pdf'),len,version]));
   await c.query("INSERT INTO migration_snapshot.storage_objects(id,bucket_id,object_name,mime_type,byte_count,sha256,private_file) VALUES($1,'ebook-files',$2,'application/pdf',$3,$4,$5)",[objectId,objectName,len,expectedHash,relative]);
   await c.query("INSERT INTO migration_auth.audit_log_entries(user_id,event_type) VALUES($1,$2)",[user.id,'ebook_editorial_publish']);
   complete=true;return {...row,objectId,hash:expectedHash};
  }finally{await f.close().catch(()=>{});await unlink(temporary).catch(()=>{});if(!complete)await unlink(dest).catch(()=>{})}
 }
 async function run(req,b){
  const cfg=await settings();check(cfg.enabled,503,'EDITORIAL_DISABLED');
  check(b&&typeof b==='object'&&!Array.isArray(b),400,'EDITORIAL_REQUEST_INVALID');
  const op=b.op;
  if(op==='health'){await auth(req);return {ok:true,editing:cfg.editing,publishing:cfg.editing&&cfg.publishing}}
  const reader=['submit','mine'].includes(op);
  const user=reader?(await auth(req)).user:await admin(req,!['list'].includes(op));
  await initData();
  if(op==='mine'){const all=await allReports();return {ok:true,reports:all.filter(r=>r.user_id===user.id&&(!b.ebook_id||r.ebook_id===b.ebook_id)).slice(0,100).map(safeReport)}}
  if(op==='list'){
   const all=await allReports(),rows=all.filter(r=>!b.state||b.state===r.state);
   return {ok:true,reports:rows.slice(0,300).map(safeReport),pending:all.filter(r=>['pending','draft'].includes(r.state)).length,editing:cfg.editing,publishing:cfg.editing&&cfg.publishing}
  }
  if(op==='submit'||op==='create'){
   check(uuid(b.ebook_id),400,'EDITORIAL_BOOK_INVALID');
   const page=pageNum(b.page),original=bounded(b.original??'',2000),proposed=bounded(b.proposed??'',2000),note=bounded(b.note??'',1500),kind=category(b.category);
   check(original||proposed||note,400,'EDITORIAL_EMPTY_REPORT');
   return locked(user.id,async c=>{
    let title;
    if(op==='submit'){
     check(uuid(b.entitlement_id),400,'EDITORIAL_ENTITLEMENT_INVALID');
     const e=first(await c.query("SELECT b.title FROM migration_stage.ebook_entitlements e JOIN migration_stage.ebooks b ON b.id=e.ebook_id WHERE e.id=$1 AND e.ebook_id=$2 AND e.user_id=$3 AND e.is_active AND e.revoked_at IS NULL AND (e.access_expires_at IS NULL OR e.access_expires_at>now())",[b.entitlement_id,b.ebook_id,user.id]));
     check(e,403,'EDITORIAL_NO_ENTITLEMENT');
     title=e.title;
    }else{
     const book=first(await c.query('SELECT title FROM migration_stage.ebooks WHERE id=$1',[b.ebook_id]));check(book,404,'EDITORIAL_BOOK_NOT_FOUND');title=book.title;
    }
    const file=await active(c,b.ebook_id);if(op==='submit')check(Number.isSafeInteger(Number(b.file_version))&&Number(b.file_version)===Number(file.version),409,'EDITORIAL_VERSION_CHANGED');
    const all=await allReports();
    check(all.filter(r=>r.user_id===user.id&&Date.parse(r.created_at)>clock()-3600000).length<15,429,'EDITORIAL_REPORT_LIMIT');
    const existing=all.find(r=>r.user_id===user.id&&r.ebook_id===b.ebook_id&&r.page===page&&r.original===original&&r.proposed===proposed&&r.note===note&&r.file_version===Number(file.version)&&Date.parse(r.created_at)>clock()-600000);
    if(existing)return {ok:true,id:existing.id,duplicate:true};
    const r={id:randomUUID(),ebook_id:b.ebook_id,title:String(title).slice(0,300),user_id:user.id,page,original,proposed,note,category:kind,file_version:Number(file.version),state:'pending',created_at:now(),updated_at:now(),origin:op==='create'?'admin':'reader'};
    await saveReport(r);return {ok:true,id:r.id};
   })
  }
  check(['inspect','stage','reject','publish','rollback','draft','reconcile'].includes(op),400,'EDITORIAL_UNKNOWN_OP');
  const initial=await readReport(b.id);
  if(op==='inspect'||op==='draft'||op==='stage')check(cfg.editing,503,'EDITORIAL_ENGINE_DISABLED');
  if(op==='publish'||op==='rollback')check(cfg.editing&&cfg.publishing,503,'EDITORIAL_PUBLISH_DISABLED');
  let publication;
  try{
  const response=await locked(initial.ebook_id,async c=>{
   const r=await readReport(b.id);const page=r.page,book=r.ebook_id;
   if(op==='reject'){
    check(['pending','draft'].includes(r.state),409,'EDITORIAL_STATE_CHANGED');
    r.decision_note=bounded(b.decision_note??'',1000);check(r.decision_note,400,'EDITORIAL_REASON_REQUIRED');
    r.state='rejected';r.editor=user.id;r.updated_at=now();await saveReport(r);return {ok:true};
   }
   if(op==='reconcile'){
    check(['publishing','rolling_back','publish_uncertain','rollback_uncertain'].includes(r.state),409,'EDITORIAL_STATE_CHANGED');
    const obj=r.operation?.objectId;check(uuid(obj),409,'EDITORIAL_OPERATION_MISSING');
    const found=first(await c.query("SELECT f.id,f.version,s.sha256 FROM migration_stage.ebook_files f JOIN migration_snapshot.storage_objects s ON s.bucket_id='ebook-files' AND s.object_name=f.storage_path WHERE f.ebook_id=$1 AND s.id=$2",[book,obj]));
    if(found&&found.sha256===r.operation.hash){
     r.state=r.operation.kind==='publish'?'published':'rolled_back';if(r.operation.kind==='publish'){r.published_version=Number(found.version);r.published_id=found.id}r.updated_at=now();await saveReport(r);return {ok:true,state:r.state,version:found.version}
    }
    // Do not guess after uncertain outcomes; admin must review before another publication.
    throw FAIL(409,'EDITORIAL_RECONCILIATION_REQUIRED')
   }
   const a=await source(c,book),nonce=randomUUID(),png=resolve(DATA,nonce+'.png');
   if(op==='inspect'){
    check(['pending','draft'].includes(r.state),409,'EDITORIAL_STATE_CHANGED');
    try{const meta=await engine(cfg,'inspect',a.path,page,png);check(meta.sha256===a.hash,409,'EDITORIAL_SOURCE_HASH_MISMATCH');return {ok:true,meta,image:await image(png),version:Number(a.version),stale:Number(a.version)!==r.file_version}}finally{await unlink(png).catch(()=>{})}
   }
   if(op==='draft'){
    check(r.state==='draft'&&a.id===r.source_id&&a.hash===r.source_hash,409,'EDITORIAL_VERSION_CHANGED');
    check(await digest(r.draftPath)===r.draft_hash,409,'EDITORIAL_DRAFT_HASH_MISMATCH');
    try{await engine(cfg,'inspect',r.draftPath,page,png);return {ok:true,image:await image(png),draft_hash:r.draft_hash}}finally{await unlink(png).catch(()=>{})}
   }
   if(op==='stage'){
    check(['pending','draft'].includes(r.state)&&a.hash===b.sha256&&sha(b.sha256),409,'EDITORIAL_VERSION_CHANGED');
    // A reader's older report may be examined, but must be explicitly reassessed on the current PDF.
    check(Number(a.version)===r.file_version||b.reviewed_latest===true,409,'EDITORIAL_REPORT_STALE');
    const rect=validateRect(b.rect),replacement=bounded(b.replacement??'',2000);
    check(Number.isFinite(b.font_size)&&b.font_size>=5&&b.font_size<=48,400,'EDITORIAL_FONT_INVALID');check(['ltr','rtl','auto'].includes(b.direction),400,'EDITORIAL_DIRECTION_INVALID');
    const draft=resolve(DATA,nonce+'.pdf'),oldDraft=r.draftPath;let saved=false;
    try{
     const result=await engine(cfg,'correct',a.path,page,png,draft,{sha256:a.hash,rect,replacement,font_size:b.font_size,direction:b.direction});
     check(await digest(draft)===result.sha256,409,'EDITORIAL_DRAFT_HASH_MISMATCH');
     const view=await image(png);
     Object.assign(r,{state:'draft',source_id:a.id,source_hash:a.hash,source_version:Number(a.version),draft_hash:result.sha256,draftPath:draft,approved_text:replacement,rect,font_size:b.font_size,direction:b.direction,editor:user.id,updated_at:now()});
     await saveReport(r);saved=true;if(oldDraft&&oldDraft!==draft)await unlink(oldDraft).catch(()=>{});
     return {ok:true,image:view,draft_hash:result.sha256,pages:result.pages}
    }finally{await unlink(png).catch(()=>{});if(!saved)await unlink(draft).catch(()=>{})}
   }
   if(op==='publish'||op==='rollback'){
    const rollback=op==='rollback';
    if(rollback)check(r.state==='published'&&a.id===r.published_id&&a.hash===r.draft_hash,409,'EDITORIAL_VERSION_CHANGED');
    else check(r.state==='draft'&&a.id===r.source_id&&a.hash===r.source_hash&&r.draft_hash===b.draft_hash,409,'EDITORIAL_VERSION_CHANGED');
    let file,hash;
    if(rollback){
     const old=await existingVersion(c,book,r.source_id);check(old&&old.sha256===r.source_hash,409,'EDITORIAL_ORIGINAL_MISSING');
     const oldFile=await resolveAsset(privateRoot,old.private_file);file=oldFile.path;hash=r.source_hash
    }else{file=r.draftPath;hash=r.draft_hash}
    check(file&&await digest(file)===hash,409,'EDITORIAL_DRAFT_HASH_MISMATCH');
    const objectId=randomUUID();
    r.operation={kind:op,objectId,hash};r.state=rollback?'rolling_back':'publishing';r.editor=user.id;r.updated_at=now();await saveReport(r);
    // The advisory lock and native ebook row lock share ONE transaction.
    publication={r,rollback,result:null};
    publication.result=await newVersion(c,book,a,file,hash,objectId,user,(rollback?'Rikthim':'Korrigjim')+' '+r.title);
    return {ok:true,version:Number(publication.result.version)}
   }
  });
  if(publication){
   const {r,rollback,result}=publication;
   r.state=rollback?'rolled_back':'published';if(!rollback){r.published_id=result.id;r.published_version=Number(result.version)}r.updated_at=now();await saveReport(r)
  }
  return response
  }catch(e){
   if(!publication)throw e;
   const {r,rollback}=publication;
   // A stale version detected before publication is safe to retry after reassessment.
   if(e.code==='EDITORIAL_VERSION_CHANGED'&&!publication.result){r.state=rollback?'published':'draft';await saveReport(r).catch(()=>{});throw e}
   r.state=rollback?'rollback_uncertain':'publish_uncertain';r.updated_at=now();await saveReport(r).catch(()=>{});
   throw FAIL(502,'EDITORIAL_PUBLICATION_UNCERTAIN')
  }
 }
 return run
}
