// ZemZem custom signup mail; all privileged Auth operations are server-side.
// The host receives only a short-lived, single-use ticket plus the exact mail payload.
const ALLOWED=new Set(["https://zemzem.al","https://www.zemzem.al"]);
const PUBLIC_KEY="sb_publishable_HosI5ns0isB0FyQHrGbXwA_9LKzaFMD";
const REDIRECT="https://www.zemzem.al/account.html";
const RELAY="https://www.zemzem.al/auth-mail-relay.php";
const textEncoder=new TextEncoder();
const goodEmail=e=>e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const hex=buf=>[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
const sha=async val=>hex(await crypto.subtle.digest("SHA-256",textEncoder.encode(val)));
async function keyOf(secret,val) {
 const k=await crypto.subtle.importKey("raw",textEncoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return hex(await crypto.subtle.sign("HMAC",k,textEncoder.encode(val)));
}
function reply(r,b,s=200) {
 const o=r.headers.get("origin")||"";
 return new Response(JSON.stringify(b),{status:s,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Access-Control-Allow-Origin":ALLOWED.has(o)?o:"https://www.zemzem.al","Access-Control-Allow-Headers":"apikey, authorization, content-type","Access-Control-Allow-Methods":"POST,GET,OPTIONS","Vary":"Origin","X-Content-Type-Options":"nosniff"}});
}
const fail=r=>reply(r,{error:"Emaili i verifikimit nuk mund të dërgohet për momentin. Provo përsëri më vonë."},503);
const accepted=r=>reply(r,{ok:true});
function failDuplicate(g) { const c=String(g?.error_code||g?.code||"");const m=String(g?.msg||g?.message||"").toLowerCase();return ["email_exists","user_already_exists"].includes(c)||m.includes("already registered")||m.includes("already been registered")||m.includes("already exists"); }
export async function handler(r) {
 const base=(Deno.env.get("SUPABASE_URL")||"").replace(/\/$/,""), admin=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(r.method==="OPTIONS") return new Response(null,{status:204,headers:reply(r,{}).headers});
 if(r.method==="GET") {
   if(!base||!admin)return reply(r,{ready:false},503);
   try {const h=await fetch(RELAY,{signal:AbortSignal.timeout(6000)});const ready=h.ok&&(await h.json()).ready===true;return reply(r,{ready},ready?200:503);}
   catch{return reply(r,{ready:false},503);}
 }
 if(r.method!=="POST")return reply(r,{error:"Metodë e palejuar."},405);
 if(r.headers.get("apikey")!==PUBLIC_KEY)return reply(r,{error:"Kërkesë e palejuar."},403);
 if(!base||!admin)return fail(r);
 if(!r.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return reply(r,{error:"Kërkesë e pavlefshme."},415);
 if(Number(r.headers.get("content-length")||0)>8192)return reply(r,{error:"Kërkesë shumë e madhe."},413);
 const serviceHeaders={apikey:admin,Authorization:"Bearer "+admin,"Content-Type":"application/json"};
 try {
   const raw=await r.text();if(raw.length>8192)return reply(r,{error:"Kërkesë shumë e madhe."},413);
   let data;try{data=JSON.parse(raw)}catch{return reply(r,{error:"Kërkesë e pavlefshme."},400);}
   if(!data||Array.isArray(data)||typeof data!=="object")return reply(r,{error:"Kërkesë e pavlefshme."},400);
   if(data.kind==="claim") {
      // Browser origins cannot claim tickets. Tickets are random, bound to payload and consumed atomically.
      if(r.headers.get("origin")||typeof data.ticket!=="string"||!(/^[a-f0-9]{64}$/.test(data.ticket))||typeof data.digest!=="string"||!(/^[a-f0-9]{64}$/.test(data.digest)))return reply(r,{ok:false},403);
      const x=await fetch(base+"/rest/v1/rpc/claim_customer_auth_mail_ticket",{method:"POST",headers:serviceHeaders,body:JSON.stringify({p_ticket_hash:await sha(data.ticket),p_payload_hash:data.digest}),signal:AbortSignal.timeout(8000)});
      if(!x.ok||await x.json()!==true)return reply(r,{ok:false},403);
      return accepted(r);
   }
   if(data.kind!=="signup"||!ALLOWED.has(r.headers.get("origin")||""))return reply(r,{error:"Kërkesë e palejuar."},403);
   const email=typeof data.email==="string"?data.email.trim().toLowerCase():"";
   const password=typeof data.password==="string"?data.password:"",first=typeof data.first_name==="string"?data.first_name.trim():"",last=typeof data.last_name==="string"?data.last_name.trim():"",phone=typeof data.phone==="string"?data.phone.trim():"";
   if(!goodEmail(email)||password.length<8||password.length>128||!first||first.length>80||!last||last.length>80||phone.length>40)return reply(r,{error:"Kontrollo emrin, mbiemrin, emailin dhe fjalëkalimin (8–128 karaktere)."},400);
   const ip=(r.headers.get("cf-connecting-ip")||r.headers.get("x-real-ip")||r.headers.get("x-forwarded-for")?.split(",")[0]||"").trim();
   const emailKey=await keyOf(admin,"mail:email:"+email);
   const ipKey=ip&&ip.length<=64&&/^[a-fA-F0-9:.]+$/.test(ip)?await keyOf(admin,"mail:ip:"+ip):null;
   const quota=await fetch(base+"/rest/v1/rpc/claim_customer_auth_mail_slot",{method:"POST",headers:serviceHeaders,body:JSON.stringify({p_email_key:emailKey,p_ip_key:ipKey}),signal:AbortSignal.timeout(8000)});
   if(!quota.ok)return fail(r);
   if(await quota.json()!==true)return reply(r,{error:"Janë bërë shumë kërkesa. Prit pak dhe provo përsëri."},429);
   // Check the host before generating an account to avoid orphaning unconfirmed signups on outage.
   const hr=await fetch(RELAY,{signal:AbortSignal.timeout(6000)});
   if(!hr.ok||!(await hr.json()).ready)return fail(r);
   const gRes=await fetch(base+"/auth/v1/admin/generate_link?redirect_to="+encodeURIComponent(REDIRECT),{method:"POST",headers:serviceHeaders,body:JSON.stringify({type:"signup",email,password,redirect_to:REDIRECT,data:{first_name:first,last_name:last,phone,app:"zemzem-customer"}}),signal:AbortSignal.timeout(12000)});
   const g=await gRes.json().catch(()=>({}));
   if(!gRes.ok){if(failDuplicate(g))return accepted(r);return fail(r);}
   const link=g.action_link||g.properties?.action_link;if(typeof link!=="string")return fail(r);
   const u=new URL(link),expected=new URL(base);
   if(u.protocol!=="https:"||u.host!==expected.host||u.pathname!=="/auth/v1/verify"||u.username||u.password||u.searchParams.get("type")!=="signup"||!u.searchParams.get("token")||u.searchParams.get("redirect_to")!==REDIRECT)return fail(r);
   const payload=JSON.stringify({kind:"signup",email,link});
   const ticket=hex(crypto.getRandomValues(new Uint8Array(32)));
   const ticketHash=await sha(ticket),payloadHash=await sha(payload);
   // Only the two hashes and expiry are stored. No email, password, or link persists in this table.
   const put=await fetch(base+"/rest/v1/customer_auth_mail_tickets",{method:"POST",headers:{...serviceHeaders,Prefer:"return=minimal"},body:JSON.stringify({ticket_hash:ticketHash,payload_hash:payloadHash,expires_at:new Date(Date.now()+120000).toISOString()}),signal:AbortSignal.timeout(8000)});
   if(!put.ok)return fail(r);
   const sent=await fetch(RELAY,{method:"POST",headers:{"Content-Type":"application/json","X-Zemzem-Mail-Ticket":ticket},body:payload,signal:AbortSignal.timeout(18000),redirect:"error"});
   const status=await sent.json().catch(()=>({}));
   if(!sent.ok||status.ok!==true){console.warn("customer_auth_host_mail_failed",sent.status);return fail(r);}
   console.info("customer_auth_host_mail_sent");
   return accepted(r);
 }catch{console.warn("customer_auth_host_mail_failed");return fail(r);}
}
Deno.serve(handler);
