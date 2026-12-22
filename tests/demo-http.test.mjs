import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

test('standalone demo starts, serves the interface and authorizes all seven named roles over HTTP',async t=>{
 const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');
 const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 const origin='http://127.0.0.1:'+port;
 const env={...process.env,DEPLOYMENT_PROFILE:'demo',HOST:'127.0.0.1',PORT:String(port),APP_ORIGIN:origin,NODE_ENV:'development'};
 for(const key of ['RENDER','DATABASE_URL','DATABASE_PATH','PERSISTENT_SQLITE','RESEND_API_KEY','AUTH_EMAIL_FROM','DATA_ENCRYPTION_KEY'])delete env[key];
 const child=spawn(process.execPath,['scripts/serve.mjs'],{env,stdio:['ignore','pipe','pipe']});
 let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{output+=d;});
 t.after(async()=>{if(child.exitCode===null){const exit=once(child,'exit');child.kill('SIGTERM');await exit;}});
 let ready=false;
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)break;
  try{ready=(await fetch(origin+'/healthz')).ok;if(ready)break;}catch{}
  await sleep(100);
 }
 assert.ok(ready,output);
 const landing=await fetch(origin);assert.equal(landing.status,200);assert.match(await landing.text(),/Demo workspace — sample data only/);
 const accounts=await (await fetch(origin+'/api/auth/demo-accounts')).json();assert.equal(accounts.isolated,true);assert.equal(accounts.accounts.length,7);
 assert.equal((await fetch(origin+'/api/workspace')).status,401);
 for(const a of accounts.accounts){
  const response=await fetch(origin+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:a.email,password:accounts.password})});
  assert.equal(response.status,200,a.role);
  const cookie=response.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await response.json()).user.role,a.role);
  const me=await fetch(origin+'/api/auth/me',{headers:{Cookie:cookie}});assert.equal((await me.json()).user.name,a.name);
  const s=await fetch(origin+'/api/security/summary',{headers:{Cookie:cookie}});assert.equal(s.status,['host','fleet'].includes(a.role)?403:200);
  if(a.role==='admin'){const summary=await s.json();assert.equal(summary.current.guardsOnDuty,2);assert.ok(summary.briefing.actions.length);}
 }
});
