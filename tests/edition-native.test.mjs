import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,copyFile,writeFile,readFile,rm,mkdir,stat,cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
test('editorial workflow: entitlement, reporting, admin authorization, stale version, draft, publication, rollback',async()=>{
 const root=await mkdtemp(join(tmpdir(),'zz-editorial-'));
 try{
 const paper=join(root,'private');await mkdir(paper);await mkdir(join(paper,'migration_v1'));
 for(const file of ['editorial-native.mjs','pdf_editor.py'])await copyFile(new URL('../editorial/'+file,import.meta.url),join(root,file));
 try{await cp(new URL('../editorial/zz_editorial_fonts',import.meta.url),join(root,'zz_editorial_fonts'),{recursive:true})}catch(e){if(e.code!=='ENOENT')throw e}
 const book=randomUUID(),reader=randomUUID(),stranger=randomUUID(),admin=randomUUID(),staff=randomUUID(),editor=randomUUID(),reader2=randomUUID(),eid2=randomUUID(),eid=randomUUID(),oid=randomUUID(),fid=randomUUID();
 const rel='migration_v1/'+oid+'.asset', source=join(paper,rel);
 const executable=process.env.EDITORIAL_TEST_PYTHON || execFileSync('which',['python'],{encoding:'utf8'}).trim();
 execFileSync(executable,['-c',"import fitz,sys; d=fitz.open();p=d.new_page(width=400,height=500);p.insert_text((40,55),'GABIMI',fontsize=12);p.insert_text((40,130),'KEEP');d.new_page();d.save(sys.argv[1])",source]);
 const sha=createHash('sha256').update(await readFile(source)).digest('hex');
 let files=[{id:fid,version:1,is_active:true,storage_path:'local/'+oid+'.asset',private_file:rel,sha256:sha,byte_count:(await stat(source)).size,objectId:oid}];
 const result=rows=>({rows});
 let pending;
 const query=async(sql,args=[])=>{
 if(sql.includes('pg_advisory_xact_lock')||sql.includes('FOR UPDATE')||sql.includes('audit_log_entries'))return result([]);
 if(sql.includes('admin_users'))return result(args[0]===admin?[{role:'owner'}]:[staff,editor].includes(args[0])?[{role:'staff'}]:[]);
 if(sql.includes('ebook_entitlements'))return result(args[1]===book&&((args[0]===eid&&args[2]===reader)||(args[0]===eid2&&args[2]===reader2))?[{title:'Libër testues'}]:[]);
 if(sql.includes('coalesce(max(version)'))return result([{version:Math.max(...files.map(x=>x.version))+1}]);
 if(sql.startsWith('UPDATE migration_stage.ebook_files')){for(const f of files)f.is_active=false;return result([])}
 if(sql.startsWith('INSERT INTO migration_stage.ebook_files')){pending={id:randomUUID(),version:args[4],is_active:true,storage_path:args[1]};files.push(pending);return result([pending])}
 if(sql.startsWith('INSERT INTO migration_snapshot.storage_objects')){Object.assign(pending,{objectId:args[0],byte_count:args[2],sha256:args[3],private_file:args[4]});return result([])}
 if(sql.includes('AND f.id=$2'))return result(files.filter(f=>f.id===args[1]));
 if(sql.includes('AND s.id=$2'))return result(files.filter(f=>f.objectId===args[1]));
 if(sql.includes('AND f.is_active'))return result(files.filter(f=>f.is_active));
 if(sql.includes('SELECT title FROM'))return result([{title:'Libër testues'}]);
 throw Error('Unmatched SQL '+sql)
 };
 const pool={query};const {makeEditorial}=await import(pathToFileURL(join(root,'editorial-native.mjs')));
 const fail=(code)=>Object.assign(new Error(code),{code});
 const auth=async req=>{if(!req.id)throw fail('UNAUTHORIZED');return {user:{id:req.id}}};
 const run=makeEditorial({pool,privateRoot:paper,auth,growthAdmin:async req=>{if(![admin,staff,editor].includes(req.id))throw fail('ADMIN_REQUIRED');return auth(req)},resolveAsset:async(root,relative)=>{const path=join(root,relative);return {path,bytes:(await stat(path)).size}},tx:async(p,cb)=>{const before=structuredClone(files);try{return await cb(p)}catch(e){files=before;throw e}},cleanName:(n,ext)=>n+'.'+ext});
 const config=join(root,'editorial-config.json');
 const call=(id,body)=>run({id},body);
 const submit={op:'submit',ebook_id:book,entitlement_id:eid,file_version:1,page:1,original:'GABIMI',proposed:'Korrigjim',category:'drejtshkrim'};
 const rejects=(p,code)=>assert.rejects(p,e=>e.code===code);
 await rejects(call(reader,submit),'EDITORIAL_DISABLED');
 await writeFile(config,JSON.stringify({enabled:true,editing:true,publishing:true,python:executable}));
 await rejects(call(null,submit),'UNAUTHORIZED');
 await rejects(call(stranger,submit),'EDITORIAL_NO_ENTITLEMENT');
 await rejects(call(reader,{...submit,file_version:5}),'EDITORIAL_VERSION_CHANGED');
 const first=await call(reader,submit);assert(first.ok);
 assert.equal((await call(reader,submit)).id,first.id);
 assert.equal((await call(stranger,{op:'mine'})).reports.length,0);
 assert.equal((await call(reader,{op:'mine'})).reports.length,1);
 await rejects(call(reader,{op:'list'}),'ADMIN_REQUIRED');
 const listing=await call(admin,{op:'list'});assert.equal(listing.pending,1);assert.equal(listing.reports[0].id,first.id);
 const inspect=await call(admin,{op:'inspect',id:first.id});assert.equal(inspect.meta.sha256,sha);assert(inspect.image.startsWith('data:image/png;base64,'));
 const draft=await call(admin,{op:'stage',id:first.id,sha256:sha,rect:[.09,.07,.7,.14],replacement:'Përmirësim',font_size:12,direction:'ltr'});assert(draft.draft_hash!==sha);
 const pub=await call(admin,{op:'publish',id:first.id,draft_hash:draft.draft_hash});assert.equal(pub.version,2);assert.equal(files.length,2);assert.equal(files[0].is_active,false);assert.equal(files[1].is_active,true);assert.equal(createHash('sha256').update(await readFile(source)).digest('hex'),sha);
 const rb=await call(admin,{op:'rollback',id:first.id});assert.equal(rb.version,3);assert.equal(files.length,3);assert.equal(files[2].sha256,sha);
 assert.equal((await call(reader,{op:'mine'})).reports[0].state,'rolled_back');
 const newReport=await call(admin,{op:'create',ebook_id:book,page:1,original:'test',category:'tjeter'});await call(admin,{op:'reject',id:newReport.id,decision_note:'Test'});assert.equal((await call(admin,{op:'list',state:'rejected'})).reports.length,1);
 // Editorial 2: role separation, suggestions, duplicate recognition and notifications.
 await rejects(call(staff,{op:'create',ebook_id:book,page:1,original:'x',category:'tjeter'}),'EDITORIAL_ADMIN_REQUIRED');
 await rejects(call(staff,{op:'set_role',user_id:staff,role:'editor'}),'EDITORIAL_ADMIN_REQUIRED');
 await rejects(call(admin,{op:'set_role',user_id:admin,role:'corrector'}),'EDITORIAL_ROLE_TARGET_INVALID');
 await call(admin,{op:'set_role',user_id:staff,role:'corrector'});
 await call(admin,{op:'set_role',user_id:editor,role:'editor'});
 assert.equal((await call(staff,{op:'list'})).role,'corrector');
 const c1=await call(reader,{...submit,file_version:3,selection_rect:[.09,.07,.70,.14]});
 const c2=await call(reader2,{...submit,file_version:3,entitlement_id:eid2});
 const tally=await call(admin,{op:'list',duplicates:true});
 assert.equal(tally.total,2);assert.equal(tally.stats.duplicates,2);
 assert.equal(tally.reports.find(x=>x.id===c1.id).duplicates,1);
 assert.deepEqual(tally.reports.find(x=>x.id===c1.id).selection_rect,[.09,.07,.70,.14]);
 assert(!('history' in (await call(reader,{op:'mine'})).reports[0]));
 assert.equal((await call(staff,{op:'suggest',id:c1.id,text:'Një  fjalë , tjetër'})).suggestions[0].text,'Një fjalë, tjetër');
 const c3=await call(staff,{op:'create',ebook_id:book,page:1,original:'KEEP',proposed:'RUAJ',category:'gramatike'});
 const sensitive=await call(staff,{op:'create',ebook_id:book,page:1,original:'Tekst',proposed:'Tekst  arab',category:'ajet_hadith'});
 assert.equal((await call(staff,{op:'suggest',id:sensitive.id,text:'Tekst  arab'})).manual,true);
 await rejects(call(staff,{op:'reject',id:sensitive.id,decision_note:'test'}),'EDITORIAL_ADMIN_REQUIRED');
 await call(editor,{op:'reject',id:sensitive.id,decision_note:'Kërkon verifikim të burimit'});
 const d1=await call(staff,{op:'stage',id:c1.id,sha256:sha,rect:[.09,.07,.70,.14],replacement:'Përmirësim',font_size:12,direction:'ltr'});
 const d2=await call(staff,{op:'stage',id:c3.id,sha256:sha,rect:[.09,.22,.70,.30],replacement:'RUAJ',font_size:12,direction:'ltr'});
 await rejects(call(staff,{op:'review',id:c1.id,draft_hash:d1.draft_hash}),'EDITORIAL_ADMIN_REQUIRED');
 await call(editor,{op:'review',id:c1.id,draft_hash:d1.draft_hash});
 await rejects(call(editor,{op:'publish',id:c1.id,draft_hash:d1.draft_hash}),'EDITORIAL_ADMIN_REQUIRED');
 await rejects(call(staff,{op:'batch_stage',ids:[c1.id,c3.id]}),'EDITORIAL_ADMIN_REQUIRED');
 const duplicateDraft=await call(admin,{op:'stage',id:c2.id,sha256:sha,rect:[.09,.07,.70,.14],replacement:'Përmirësim',font_size:12,direction:'ltr'});
 await rejects(call(admin,{op:'batch_stage',ids:[c1.id,c2.id]}),'EDITORIAL_BATCH_OVERLAP');
 const g=await call(admin,{op:'batch_stage',ids:[c1.id,c3.id]});assert.equal(g.count,2);assert.deepEqual(g.pages,[1]);
 await rejects(call(admin,{op:'batch_publish',id:g.id,draft_hash:g.draft_hash}),'EDITORIAL_BATCH_PREVIEW_REQUIRED');
 const compare=await call(admin,{op:'batch_preview',id:g.id,page:1});assert(compare.before.startsWith('data:image/png;base64,'));assert(compare.after.startsWith('data:image/png;base64,'));
 await rejects(call(admin,{op:'batch_publish',id:g.id,draft_hash:'a'.repeat(64)}),'EDITORIAL_BATCH_STALE');
 const bp=await call(admin,{op:'batch_publish',id:g.id,draft_hash:g.draft_hash});assert.equal(bp.version,4);assert.equal(files.length,4);
 const edited=join(paper,files[3].private_file);
 const extracted=execFileSync(executable,['-c',"import fitz,sys;d=fitz.open(sys.argv[1]);print(d[0].get_text())",edited],{encoding:'utf8'});
 assert(extracted.includes('Përmirësim')&&extracted.includes('RUAJ')&&!extracted.includes('GABIMI')&&!extracted.includes('KEEP'));
 const listAfter=await call(admin,{op:'list',state:'published'});assert.equal(listAfter.total,2);
 assert.equal(listAfter.reports.find(x=>x.id===c1.id).batch_id,g.id);
 assert.equal((await call(reader,{op:'notifications',ebook_id:book})).unread,2);
 await rejects(call(stranger,{op:'ack',ids:[c1.id]}),'EDITORIAL_NO_ENTITLEMENT');
 await call(reader,{op:'ack',ids:(await call(reader,{op:'notifications'})).reports.map(r=>r.id)});
 assert.equal((await call(reader,{op:'notifications'})).unread,0);
 await rejects(call(admin,{op:'rollback',id:c1.id}),'EDITORIAL_BATCH_USE_GROUP');
 assert.equal((await call(admin,{op:'batch_rollback',id:g.id})).version,5);assert.equal(files[4].sha256,sha);
 assert.equal((await call(admin,{op:'list',state:'rolled_back'})).total,3);
 assert.equal((await call(reader,{op:'notifications'})).unread,1);
 assert.equal((await call(admin,{op:'batch_reconcile',id:g.id})).state,'rolled_back');
 assert.equal((await call(admin,{op:'list',search:'RUAJ',category:'gramatike'})).total,1);
 assert.equal((await call(admin,{op:'list',state:'pending'})).reports.length,0);

 }finally{await rm(root,{recursive:true,force:true})}
});

test('editorial AI: explicit consent, private key, validated response, protected text, quota and authorization',async()=>{
 const root=await mkdtemp(join(tmpdir(),'zz-edi-ai-'));
 try{
  await copyFile(new URL('../editorial/editorial-native.mjs',import.meta.url),join(root,'editorial-native.mjs'));
  await writeFile(join(root,'editorial-config.json'),JSON.stringify({enabled:true,editing:false,publishing:false}));
  const admin=randomUUID(),staff=randomUUID(),reader=randomUUID(),book=randomUUID(),report=randomUUID(),protectedReport=randomUUID(),numeric=randomUUID();
  const day=Date.parse('2026-12-30T08:00:00Z');let now=day,calls=0,reply='good';
  const {makeEditorial}=await import(pathToFileURL(join(root,'editorial-native.mjs')));
  const mockKey='sk-synthetic-00000000000000000000';
  const pool={query:async(sql,args)=>({rows:sql.includes('admin_users')?(args[0]===admin?[{role:'owner'}]:args[0]===staff?[{role:'staff'}]:[]):[]})};
  const fail=code=>Object.assign(new Error(code),{code});
  const rows=()=>({status:reply==='invalid'?'incomplete':'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({status:'correction',suggested_text:reply==='numeric'?'Janë 11 libra.':'Ky është një tekst provues.',explanation:'U korrigjuan shkronjat ë.',changes:['eshte → është','nje → një']})}]}]});
  const run=makeEditorial({pool,privateRoot:root,auth:async req=>{if(!req.id)throw fail('UNAUTHORIZED');return {user:{id:req.id}}},growthAdmin:async req=>{if(![admin,staff].includes(req.id))throw fail('ADMIN_REQUIRED');return {user:{id:req.id}}},tx:async(p,cb)=>cb(p),resolveAsset:()=>{throw Error('AI must not read PDFs')},cleanName:n=>n,clock:()=>now,aiEnvKey:()=>'',aiFetch:async(url,opt)=>{
    calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,'Bearer '+mockKey);
    const req=JSON.parse(opt.body),p=JSON.parse(req.input[0].content);
    assert.equal(req.store,false);assert.equal(req.model,'gpt-6-luna');assert.equal(req.text.format.strict,true);assert.deepEqual(Object.keys(p).sort(),['category','current_text','manual_review_only','original_text']);assert(!opt.body.includes(admin));assert(!opt.body.includes(reader));assert(!opt.body.includes(book));
    if(reply==='protected')assert.equal(p.manual_review_only,true);
    if(reply==='unauthorized')return {ok:false,status:401,body:Buffer.from('provider key rejection')};
    return {ok:true,status:200,body:Buffer.from(JSON.stringify(rows()))}
  }});
  const call=(id,b)=>run({id},b),rejects=(p,code)=>assert.rejects(p,e=>e.code===code),tick=()=>{now+=5000};
  const config={op:'ai_configure',model:'gpt-6-luna',enabled:true,daily_limit:5,key:mockKey,confirm_external:true};
  const list=await call(admin,{op:'list'});assert.equal(list.ai.ready,false);
  await rejects(call(staff,config),'EDITORIAL_ADMIN_REQUIRED');
  await rejects(call(admin,{...config,confirm_external:false}),'EDITORIAL_AI_CONSENT_REQUIRED');
  await rejects(call(admin,{...config,key:'invalid'}),'EDITORIAL_AI_KEY_INVALID');
  const setup=await call(admin,config);assert.equal(setup.ai.ready,true);assert(!JSON.stringify(setup).includes(mockKey));assert.equal(calls,0);
  const keyFile=join(root,'editorial-data','ai-config.json');assert.equal((await stat(keyFile)).mode&0o777,0o600);
  await rejects(call(reader,{op:'ai_status'}),'ADMIN_REQUIRED');
  await call(admin,{op:'set_role',user_id:staff,role:'corrector'});
  const makeReport=async(id,category,original,proposed=original)=>writeFile(join(root,'editorial-data',id+'.json'),JSON.stringify({id,user_id:reader,ebook_id:book,title:'Libër sintetik',category,original,proposed,page:1,file_version:1,state:'pending',created_at:new Date(now).toISOString(),updated_at:new Date(now).toISOString()}),{mode:0o600});
  await makeReport(report,'drejtshkrim','Ky eshte nje tekst provues.');
  await makeReport(protectedReport,'ajet_hadith','Tekst fetar sintetik');
  await makeReport(numeric,'drejtshkrim','Jane 10 libra.');
  await rejects(call(staff,{op:'ai_suggest',id:report,confirm_external:false}),'EDITORIAL_AI_CONSENT_REQUIRED');assert.equal(calls,0);
  const before=await readFile(join(root,'editorial-data',report+'.json'),'utf8');
  const suggestion=await call(staff,{op:'ai_suggest',id:report,text:'Ky eshte nje tekst provues.',confirm_external:true});
  assert.equal(suggestion.result.can_apply,true);assert.equal(suggestion.result.suggested_text,'Ky është një tekst provues.');assert(!JSON.stringify(suggestion).includes(mockKey));assert.equal(await readFile(join(root,'editorial-data',report+'.json'),'utf8'),before);
  await rejects(call(staff,{op:'ai_suggest',id:report,confirm_external:true}),'EDITORIAL_AI_LOCAL_LIMIT');
  tick();reply='protected';
  const protectedResult=await call(staff,{op:'ai_suggest',id:protectedReport,confirm_external:true});assert.equal(protectedResult.result.can_apply,false);assert.equal(protectedResult.result.suggested_text,'');
  tick();reply='numeric';
  const numberResult=await call(staff,{op:'ai_suggest',id:numeric,confirm_external:true});assert.equal(numberResult.result.status,'manual_review');
  tick();reply='invalid';await rejects(call(admin,{op:'ai_test',confirm_external:true}),'EDITORIAL_AI_INVALID_OUTPUT');
  tick();reply='unauthorized';await rejects(call(admin,{op:'ai_test',confirm_external:true}),'EDITORIAL_AI_KEY_REJECTED');
  tick();reply='good';await rejects(call(admin,{op:'ai_test',confirm_external:true}),'EDITORIAL_AI_LOCAL_LIMIT');assert.equal(calls,5);
  now+=86400000;const ok=await call(admin,{op:'ai_test',confirm_external:true});assert.equal(ok.result.can_apply,true);assert.equal(ok.ai.remaining,4);
  const disable=await call(admin,{op:'ai_configure',model:'gpt-6-luna',enabled:false,daily_limit:5,remove_key:true,confirm_external:false});assert.equal(disable.ai.configured,false);
  tick();await rejects(call(staff,{op:'ai_suggest',id:report,confirm_external:true}),'EDITORIAL_AI_NOT_CONFIGURED');assert.equal(calls,6)
 }finally{await rm(root,{recursive:true,force:true})}
});
