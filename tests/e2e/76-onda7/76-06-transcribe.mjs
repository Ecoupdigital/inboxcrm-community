import { createClient } from '@supabase/supabase-js';
const URL='https://YOUR_PROJECT_REF.supabase.co';
const ANON=process.env.ANON_KEY, SR=process.env.SR_KEY;
const ORG=process.env.E2E_ORG_ID||'';
const sr=createClient(URL,SR,{auth:{persistSession:false}});
const uc=createClient(URL,ANON,{auth:{persistSession:false}});
const {data:auth}=await uc.auth.signInWithPassword({email:'e2e@example.com',password: process.env.E2E_PASSWORD || ''});
const jwt=auth.session.access_token;
const inv=(b)=>fetch(`${URL}/functions/v1/transcribe-audio`,{method:'POST',headers:{Authorization:`Bearer ${jwt}`,'Content-Type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
let pass=true; const ck=(n,ok,e='')=>{console.log(`${ok?'PASS':'FAIL'} ${n}${e?' :: '+e:''}`);if(!ok)pass=false;};
// 1) sem orgId -> 400
const r1=await inv({audioUrl:'https://example.com/a.mp3'});
ck('sem orgId rejeitado', r1.success===false && /orgId/.test(r1.error||''), JSON.stringify(r1).slice(0,100));
// 2) SSRF: localhost bloqueado
const r2=await inv({audioUrl:'http://127.0.0.1/a.mp3', orgId:ORG});
ck('SSRF localhost bloqueado', r2.success===false && /SSRF/i.test(r2.error||''), JSON.stringify(r2).slice(0,120));
// 3) audio real (sample wav publico com fala)
const r3=await inv({audioUrl:'https://github.com/openai/whisper/raw/main/tests/jfk.flac', orgId:ORG, summarize:true});
ck('transcricao real: success + transcript', r3.success===true && typeof r3.transcript==='string' && r3.transcript.length>0, JSON.stringify(r3).slice(0,200));
console.log(pass?'\n=== RESULT: PASS ===':'\n=== RESULT: FAIL ===');
