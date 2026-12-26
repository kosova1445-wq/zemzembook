import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';

globalThis.Deno={env:{get:k=>k==='SUPABASE_URL'?'https://ysvtrhizgcioyycwlkrk.supabase.co':'fake-test-service-role'},serve:()=>{}};
const {handler}=await import('../supabase/functions/customer-auth-mail/index.ts');
const base='https://ysvtrhizgcioyycwlkrk.supabase.co', relay='https://www.zemzem.al/auth-mail-relay.php', key='sb_publishable_HosI5ns0isB0FyQHrGbXwA_9LKzaFMD', origin='https://www.zemzem.al', link=base+'/auth/v1/verify?token=synthetic-test&type=signup&redirect_to='+encodeURIComponent(origin+'/account.html');
const valid={kind:'signup',email:'qa@example.test',password:'test-password-123',first_name:'Test',last_name:'Local',phone:''};
let calls=[],ticket=null,mode='ok';
const json=(b,status=200)=>new Response(JSON.stringify(b),{status,headers:{'Content-Type':'application/json'}});
const sha=async v=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))).toString('hex');
globalThis.fetch=async (url,opt={})=>{
calls.push([url,opt.method||'GET']);
if(url.endsWith('/rpc/claim_customer_auth_mail_slot'))return json(mode!=='quota');
if(url===relay&&!opt.method)return json({ready:mode!=='hostdown'});
if(url.includes('/auth/v1/admin/generate_link')){if(mode==='duplicate')return json({error_code:'email_exists'},422);if(mode==='badlink')return json({action_link:'https://attacker.invalid/'});return json({action_link:link});}
if(url.endsWith('/rest/v1/customer_auth_mail_tickets')){ticket=JSON.parse(opt.body);return json({});}
if(url.endsWith('/rpc/claim_customer_auth_mail_ticket')){const data=JSON.parse(opt.body),valid=ticket&&data.p_ticket_hash===ticket.ticket_hash&&data.p_payload_hash===ticket.payload_hash;if(valid)ticket=null;return json(!!valid);}
if(url===relay&&opt.method==='POST'){if(mode==='sendfail')return json({ok:false},503);const claim={kind:'claim',ticket:opt.headers['X-Zemzem-Mail-Ticket'],digest:await sha(opt.body)};assert.equal(JSON.parse(opt.body).email,'qa@example.test');assert.equal(JSON.parse(opt.body).link,link);const first=await req(claim,{origin:null}), replay=await req(claim,{origin:null});assert.equal(first.status,200);assert.equal(replay.status,403);return json({ok:true});}
throw new Error('unexpected URL');
};
async function req(body,{origin:o=origin,apiKey=key,method='POST'}={}){const h={'Content-Type':'application/json',apikey:apiKey};if(o)h.Origin=o;const r=await handler(new Request(base+'/functions/v1/customer-auth-mail',{method,headers:h,...(method==='POST'?{body:JSON.stringify(body)}:{})}));return {status:r.status,body:await r.json()};}
let passed=0;
for(const [name,b,opts,m,code] of [['valid',valid,{},'ok',200],['invalid email',{...valid,email:'bad'}, {},'ok',400],['short password',{...valid,password:'123'}, {},'ok',400],['origin',valid,{origin:'https://x.test'},'ok',403],['no key',valid,{apiKey:'not'},'ok',403],['quota',valid,{},'quota',429],['host outage',valid,{},'hostdown',503],['duplicate',valid,{},'duplicate',200],['invalid link',valid,{},'badlink',503],['send failure',valid,{},'sendfail',503],['claim origin',{kind:'claim',ticket:'a'.repeat(64),digest:'b'.repeat(64)}, {},'ok',403],['claim wrong ticket',{kind:'claim',ticket:'a'.repeat(64),digest:'b'.repeat(64)}, {origin:null},'ok',403],['health',null,{method:'GET'},'ok',200],['health down',null,{method:'GET'},'hostdown',503]]){mode=m;calls=[];const r=await req(b,opts);assert.equal(r.status,code,name);assert(!JSON.stringify(r.body).includes('fake-test-service-role'));assert(!JSON.stringify(r.body).includes('synthetic-test'));if(name==='host outage')assert(!calls.some(x=>x[0].includes('generate_link')));if(name==='duplicate')assert(!calls.some(x=>x[0]===relay&&x[1]==='POST'));passed++;console.log('PASS',name);}
console.log(passed+'/14 PASS');