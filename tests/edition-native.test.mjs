import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,copyFile,writeFile,readFile,rm,mkdir,stat} from 'node:fs/promises';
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
 const book=randomUUID(),reader=randomUUID(),stranger=randomUUID(),admin=randomUUID(),eid=randomUUID(),oid=randomUUID(),fid=randomUUID();
 const rel='migration_v1/'+oid+'.asset', source=join(paper,rel);
 const executable=process.env.EDITORIAL_TEST_PYTHON || execFileSync('which',['python'],{encoding:'utf8'}).trim();
 execFileSync(executable,['-c',"import fitz,sys; d=fitz.open();p=d.new_page(width=400,height=500);p.insert_text((40,55),'GABIMI',fontsize=12);p.insert_text((40,130),'KEEP');d.new_page();d.save(sys.argv[1])",source]);
 const sha=createHash('sha256').update(await readFile(source)).digest('hex');
 let files=[{id:fid,version:1,is_active:true,storage_path:'local/'+oid+'.asset',private_file:rel,sha256:sha,byte_count:(await stat(source)).size,objectId:oid}];
 const result=rows=>({rows});
 let pending;
 const query=async(sql,args=[])=>{
 if(sql.includes('pg_advisory_xact_lock')||sql.includes('FOR UPDATE')||sql.includes('audit_log_entries'))return result([]);
 if(sql.includes('admin_users'))return result(args[0]===admin?[{role:'owner'}]:[]);
 if(sql.includes('ebook_entitlements'))return result(args[0]===eid&&args[1]===book&&args[2]===reader?[{title:'Libër testues'}]:[]);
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
 const run=makeEditorial({pool,privateRoot:paper,auth,growthAdmin:async req=>{if(req.id!==admin)throw fail('ADMIN_REQUIRED');return auth(req)},resolveAsset:async(root,relative)=>{const path=join(root,relative);return {path,bytes:(await stat(path)).size}},tx:async(p,cb)=>{const before=structuredClone(files);try{return await cb(p)}catch(e){files=before;throw e}},cleanName:(n,ext)=>n+'.'+ext});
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
 }finally{await rm(root,{recursive:true,force:true})}
});
