import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

test('standalone demo starts, serves the interface and enforces the complete four-role gate-to-reception workflow over HTTP',async t=>{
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
 const accounts=await (await fetch(origin+'/api/auth/demo-accounts')).json();assert.equal(accounts.isolated,true);assert.equal(accounts.accounts.length,4);
 assert.deepEqual(accounts.accounts.map(a=>a.role).sort(),['admin','reception','security','weighbridge']);
 assert.equal((await fetch(origin+'/api/workspace')).status,401);
 async function call(path,method='GET',body,cookie=''){
  const response=await fetch(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json(),cookie:response.headers.get('Set-Cookie')?.split(';')[0]};
 }
 const login=async(email,password=accounts.password)=>call('/api/auth/login','POST',{email,password});
 const sessions={};
 for(const a of accounts.accounts){
  const result=await login(a.email);assert.equal(result.status,200,a.role);
  sessions[a.role]=result.cookie;assert.equal(result.body.user.name,a.name);
 }
 const {admin:chief,security:gate,reception}=sessions;
 for(const role of ['admin','supervisor','host','fleet','management'])assert.equal((await login(role+'@minib.example')).status,401,role);
 assert.equal((await call('/api/auth/register','POST',{})).status,403);
 assert.equal((await call('/api/staff','GET',null,gate)).status,403);
 assert.equal((await call('/api/staff','POST',{name:'Test',email:'test@minib.example',role:'admin',password:'DemoOfficer@123'},chief)).status,400);
 const created=await call('/api/staff','POST',{name:'Test Gate Officer',email:'test@minib.example',role:'security',password:'DemoOfficer@123'},chief);
 assert.equal(created.status,201,JSON.stringify(created.body));
 const newOfficer=await login('test@minib.example','DemoOfficer@123');assert.equal(newOfficer.status,200);
 const staff=await call('/api/staff','GET',null,chief);assert.equal(staff.body.users.length,5);
 assert.equal((await call('/api/staff/'+created.body.user.id,'POST',{role:'management',status:'active'},chief)).status,400);
 const chiefId=staff.body.users.find(x=>x.role==='admin').id;
 assert.equal((await call('/api/staff/'+chiefId,'POST',{role:'security',status:'active'},chief)).status,400);
 const summary=await call('/api/security/summary','GET',null,chief);assert.equal(summary.status,200);assert.equal(summary.body.current.guardsOnDuty,2);
 const operations=await call('/api/security/operations','GET',null,chief);
 const profile=await call('/api/security/operations','POST',{revision:operations.body.revision,operation:'guard',userId:created.body.user.id,locationId:'main',companyId:'demo-company',staffNumber:'DEMO-QA'},chief);
 assert.equal(profile.status,200,JSON.stringify(profile.body));
 assert.ok(profile.body.data.guards.some(x=>x.userId===created.body.user.id));
 const initial=await call('/api/workspace','GET',null,gate);
 const arrival={revision:initial.body.revision,name:'Demo Handover QA',host:'p1',gateId:'main-gate',transport:'On foot',visitorCount:2,companions:[{id:'qa-child',name:'Test child',category:'Child',age:8,guardianId:'lead'}],purposeCategory:'Official',documentType:'National ID',documentNumber:'00012345',identityChecked:true,noticeGiven:true,expiresAt:new Date(Date.now()+3600000).toISOString()};
 assert.equal((await call('/api/visits','POST',arrival,reception)).status,403);
 assert.equal((await call('/api/visits','POST',arrival,newOfficer.cookie)).status,403,'unassigned officer cannot register');
 const secondGate=profile.body.data.gates.find(g=>g.name==='GATE B'),newGuard=profile.body.data.guards.find(g=>g.userId===created.body.user.id);
 const shift=await call('/api/security/operations','POST',{revision:profile.body.revision,operation:'shift',locationId:'main',gateId:secondGate.id,type:'Custom',startsAt:new Date(Date.now()-60000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString(),guardIds:[newGuard.id],supervisorId:newGuard.id},chief);
 assert.equal(shift.status,200,JSON.stringify(shift.body));
 const newShift=shift.body.data.shifts.find(s=>s.gateId===secondGate.id);
 const attendance=await call('/api/security/operations','POST',{revision:shift.body.revision,operation:'attendance',id:newShift.id,locationId:'main',guardId:newGuard.id,action:'in'},newOfficer.cookie);
 assert.equal(attendance.status,200,JSON.stringify(attendance.body));

 const registered=await call('/api/visits','POST',arrival,gate);assert.equal(registered.status,201,JSON.stringify(registered.body));
 const id=registered.body.visitId,path='/api/visits/'+id;
 const visit=s=>s.data.visits.find(v=>v.id===id);
 assert.equal(visit(registered.body).receptionHandover.status,'Awaiting reception');
 assert.equal(visit(registered.body).registeredDuty.guardName,'David Otieno');
 let snap=(await call('/api/workspace','GET',null,reception)).body;
 assert.equal(visit(snap).receptionHandover.sentBy,'security@minib.example');
 const change=await call(path+'/response','POST',{revision:snap.revision,response:'Approved'},reception);assert.equal(change.status,409);
 assert.equal((await call(path+'/handover','POST',{revision:snap.revision},gate)).status,403);
 // Attempt to bypass reception using a hand-edited workspace snapshot.
 const early=structuredClone(snap);visit(early).status='Inside';visit(early).admitted=new Date().toISOString();
 assert.equal((await call('/api/workspace','PUT',early,reception)).status,409);
 const forge=structuredClone(snap);visit(forge).receptionHandover.status='Approved';visit(forge).response='Approved';
 assert.equal((await call('/api/workspace','PUT',forge,reception)).status,400);
 const received=await call(path+'/handover','POST',{revision:snap.revision},reception);
 assert.equal(received.status,200,JSON.stringify(received.body));assert.equal(visit(received.body).receptionHandover.receivedBy,'reception@minib.example');
 assert.equal((await call(path+'/handover','POST',{revision:received.body.revision},reception)).status,409);
 assert.equal((await call(path+'/response','POST',{revision:received.body.revision,response:'Approved'},gate)).status,403);
 const waiting=await call(path+'/response','POST',{revision:received.body.revision,response:'Please wait',note:'Destination is busy.'},reception);
 assert.equal(waiting.status,200);assert.equal(visit(waiting.body).receptionHandover.status,'Please wait');
 const premature=structuredClone(waiting.body);visit(premature).status='Inside';visit(premature).admitted=new Date().toISOString();
 assert.equal((await call('/api/workspace','PUT',premature,reception)).status,409);
 const approved=await call(path+'/response','POST',{revision:waiting.body.revision,response:'Approved',note:'Destination confirmed.'},reception);
 assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal(visit(approved.body).receptionHandover.status,'Approved');
 assert.equal(visit(approved.body).receptionHandover.confirmedBy,'reception@minib.example');
 snap=structuredClone(approved.body);visit(snap).status='Inside';visit(snap).admitted=new Date().toISOString();
 assert.equal((await call('/api/workspace','PUT',snap,gate)).status,403);
 const admitted=await call('/api/workspace','PUT',snap,reception);assert.equal(admitted.status,200,JSON.stringify(admitted.body));
 assert.equal(visit(admitted.body).status,'Inside');assert.equal(visit(admitted.body).receptionHandover.status,'Admitted');
 const pass=await call(path+'/pass','GET',null,reception);assert.equal(pass.status,200);assert.equal(pass.body.valid,true);assert.equal(pass.body.visitorCount,2);
 assert.equal((await call(path+'/checkout','POST',{revision:admitted.body.revision,gateId:'main-gate'},reception)).status,403);
 assert.equal((await call(path+'/checkout','POST',{revision:admitted.body.revision,gateId:secondGate.id},newOfficer.cookie)).status,409);
 assert.equal((await call(path+'/departure-clearance','POST',{revision:admitted.body.revision},gate)).status,403);
 assert.equal((await call(path+'/departure-clearance','POST',{revision:admitted.body.revision,gateId:secondGate.id},reception)).status,409);
 const cleared=await call(path+'/departure-clearance','POST',{revision:admitted.body.revision},reception);assert.equal(cleared.status,200,JSON.stringify(cleared.body));assert.equal(visit(cleared.body).status,'Inside');assert.equal(visit(cleared.body).departureClearances[0].by,'reception@minib.example');
 assert.equal((await call(path+'/pass','GET',null,reception)).body.status,'Cleared for departure');
 assert.equal(visit(cleared.body).departureClearances[0].returnGateId,'main-gate');
 assert.equal((await call(path+'/pass','GET',null,reception)).body.returnGateId,'main-gate');
 assert.equal((await call(path+'/checkout','POST',{revision:cleared.body.revision,gateId:secondGate.id},newOfficer.cookie)).status,409);
 assert.equal((await call(path+'/checkout','POST',{revision:cleared.body.revision,gateId:'gate-c'},chief)).status,409);
 assert.equal((await call(path+'/checkout','POST',{revision:cleared.body.revision,gateId:'main-gate'},newOfficer.cookie)).status,403);
 assert.equal(visit((await call('/api/workspace','GET',null,chief)).body).status,'Inside');
 const checkedOut=await call(path+'/checkout','POST',{revision:cleared.body.revision,gateId:'main-gate'},gate);
 assert.equal(checkedOut.status,200,JSON.stringify(checkedOut.body));assert.equal(visit(checkedOut.body).status,'Departed');
 assert.equal(visit(checkedOut.body).departureDuty.guardName,'David Otieno');
 assert.equal(visit(checkedOut.body).departureDuty.gateId,'main-gate');
 assert.equal((await call(path+'/pass','GET',null,reception)).body.valid,false);
 const chiefRegister=await call('/api/workspace','GET',null,chief);
 assert.equal(visit(chiefRegister.body).status,'Departed');
 assert.ok(chiefRegister.body.data.audit.some(a=>a.text.includes('Reception received handover for Demo Handover QA')));
 assert.ok(chiefRegister.body.data.audit.some(a=>a.text.includes('Reception admitted Demo Handover QA')));
 assert.ok(chiefRegister.body.data.audit.some(a=>a.text.includes('Recorded departure for Demo Handover QA')));
});
