import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deploymentProfile,openStorage} from '../scripts/storage.mjs';
import {worker,request,context,call,registration} from './helpers.mjs';

test('hosted demo is explicit, memory-only and refuses real database or mail settings',async()=>{
 assert.equal(deploymentProfile({RENDER:'true',AUTH_MODE:'demo',DEMO_MODE:'true'}).profile,'real');
 assert.equal(deploymentProfile({AUTH_MODE:'demo',DEMO_MODE:'true'}).profile,'demo');
 assert.throws(()=>deploymentProfile({DEPLOYMENT_PROFILE:'invalid'}),/must be demo or real/);
 for(const settings of [{DATABASE_URL:'postgres://unused'},{DATABASE_PATH:'/tmp/unused.sqlite'},{PERSISTENT_SQLITE:'true'},{RESEND_API_KEY:'unused'},{AUTH_EMAIL_FROM:'unused'}]){
  await assert.rejects(()=>openStorage({RENDER:'true',DEPLOYMENT_PROFILE:'demo',...settings}),/Isolated demo/);
 }
 const options={RENDER:'true',DEPLOYMENT_PROFILE:'demo'};
 let storage=await openStorage(options);
 assert.equal(storage.kind,'demo-memory');
 await storage.DB.prepare('INSERT INTO workspace(id,revision,data) VALUES (1,1,?)').bind('{}').run();
 await storage.close();
 storage=await openStorage(options);
 try{assert.equal(await storage.DB.prepare('SELECT * FROM workspace').first(),null);}
 finally{await storage.close();}
});

test('named demo staff start checked in once, can work at gate A and cannot override permissions',async()=>{
 const env=context();env.DEMO_ISOLATED='true';env.DEMO_SEED_DUTY='true';
 const chiefLogin=await worker.fetch(request('/api/auth/login','POST',{email:'chief@minib.example',password:'Threshold@Demo2026!'},{Cookie:''}),env);assert.equal(chiefLogin.status,200);
 const chiefCookie=chiefLogin.headers.get('Set-Cookie').split(';')[0];
 const call=async(env,path='/api/workspace',method='GET',body)=>{const r=await worker.fetch(request(path,method,body,{Cookie:chiefCookie}),env);return {status:r.status,body:await r.json()};};
 try{
  const config=await call(env,'/api/auth/demo-accounts');
  assert.equal(config.body.isolated,true);
  assert.equal(config.body.accounts.find(x=>x.role==='security').name,'David Otieno');
  assert.equal(config.body.accounts.find(x=>x.role==='admin').name,'James Mwangi');
  const first=await call(env,'/api/security/operations');
  assert.equal(first.body.data.guards.length,2);
  assert.equal(first.body.data.shifts.length,1);
  assert.deepEqual(first.body.data.shifts[0].attendance.map(x=>x.guardName).sort(),['David Otieno','James Mwangi']);
  assert.equal((await call(env,'/api/security/operations')).body.revision,first.body.revision);
  const login=await worker.fetch(request('/api/auth/login','POST',{email:'security@minib.example',password:config.body.password},{Cookie:''}),env);
  assert.equal(login.status,200);
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const securityOp=await worker.fetch(request('/api/security/operations','POST',{revision:first.body.revision,operation:'company',name:'Unauthorized'},{Cookie:cookie}),env);
  assert.equal(securityOp.status,403);
  const snapshot=await call(env);
  const visit=await worker.fetch(request('/api/visits','POST',{revision:snapshot.body.revision,name:'Demo QA visitor',host:'p1',gateId:'main-gate',transport:'On foot',visitorCount:1,purposeCategory:'Official',documentType:'National ID',documentNumber:'00012345',identityChecked:true,noticeGiven:true,expiresAt:new Date(Date.now()+3600000).toISOString()},{Cookie:cookie}),env);
  assert.equal(visit.status,201);
  const saved=await visit.json();
  assert.equal(saved.data.visits.find(v=>v.id===saved.visitId).registeredDuty.guardName,'David Otieno');
  const summary=await call(env,'/api/security/summary');
  assert.equal(summary.body.current.guardsOnDuty,2);
  assert.match(summary.body.briefing.source,/not AI/);
  assert.ok(!JSON.stringify(summary.body.briefing).includes('Demo QA visitor'));
  assert.equal((await call(env,'/api/sms/settings')).body.demoPreview,true);
  assert.equal((await call(env,'/api/sms/settings','POST',{mode:'live',username:'unused',apiKey:'unused'})).status,403);
  const sms=await call(env,'/api/sms');
  assert.equal(sms.body.messages.find(x=>x.visit_id===saved.visitId).status,'Preview only');
  assert.equal((await call(env,'/api/sms/'+saved.visitId+'/send','POST',{})).status,403);
 }finally{env.db.close();}
});

test('ordinary test/real operational stores are not populated by presentation-only duty fixtures',async()=>{
 const env=context();
 try{const r=await call(env,'/api/security/operations');assert.equal(r.body.data.guards.length,0);assert.equal(r.body.data.shifts.length,0);}
 finally{env.db.close();}
});

test('monthly date shortcuts handle January and leap years; built browser script parses',async()=>{
 const {readFileSync}=await import('node:fs');
 const {Script,runInNewContext}=await import('node:vm');
 const html=await (await worker.fetch(new Request('https://threshold.test/'),context())).text();
 const script=html.match(/<script>([\s\S]+)<\/script>/)[1];
 assert.doesNotThrow(()=>new Script(script));
 assert.match(html,/Demo workspace — sample data only/);
 assert.match(html,/This month to date/);
 const summary=readFileSync('ui/features/summary.js','utf8');
 const range=runInNewContext('('+summary.match(/function summaryMonthRange\([^\n]+/)[0]+')');
 assert.deepEqual({...range(true,'2026-01-15')},{from:'2025-12-01',to:'2025-12-31'});
 assert.deepEqual({...range(true,'2024-03-01')},{from:'2024-02-01',to:'2024-02-29'});
 assert.deepEqual({...range(false,'2026-12-22')},{from:'2026-12-01',to:'2026-12-22'});
});

test('demo role switching does not dispatch a competing hashchange during workspace initialization',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync('ui/features/auth.js','utf8');
 const login=source.match(/currentStaff=result\.user;const destination=.*?await openStaffWorkspace\(\);/)[0];
 for(const [role,route] of [['security','dashboard'],['weighbridge','weighbridge'],['reception','reception'],['admin','dashboard']]){
  const calls=[];
  const location={pathname:'/',set hash(value){calls.push('hashchange:'+value);}};
  const ctx={result:{user:{role}},currentStaff:null,demoIsolated:true,location,history:{replaceState(a,b,url){calls.push(url);}},openStaffWorkspace:async()=>calls.push('open')};
  await runInNewContext('(async()=>{'+login+'})()',ctx);
  assert.deepEqual(calls,['/#'+route,'open']);
  assert.equal(ctx.currentStaff.role,role);
 }
 const moves=readFileSync('ui/features/movements.js','utf8');
 const handler=moves.match(/window\.addEventListener\('hashchange',([^\n]+)\);/)[1];
 let refresh=0;
 const ctx={demoIsolated:true,securityWorkflows:true,currentStaff:{role:'security'},state:null,movementFilter:'',movementSearch:'',movementPages:['weighbridge'],location:{hash:'#weighbridge'},movementRefresh(){refresh++;}};
 const fn=runInNewContext(handler,ctx);
 fn();assert.equal(refresh,0);
 ctx.state={};fn();assert.equal(refresh,1);
});
