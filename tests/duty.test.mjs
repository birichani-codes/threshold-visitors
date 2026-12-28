import {test} from 'node:test';
import assert from 'node:assert/strict';
import {context,request,worker} from './helpers.mjs';
const password='Threshold@Demo2026!';
const iso=offset=>new Date(Date.now()+offset).toISOString();
async function setup(t){
 const env=context();env.DEMO_ISOLATED='true';env.DEMO_SEED_DUTY='true';t.after(()=>env.db.close());
 const cookies={};
 async function login(key,email,passwordValue=password){const r=await worker.fetch(request('/api/auth/login','POST',{email,password:passwordValue},{Cookie:''}),env);assert.equal(r.status,200);cookies[key]=r.headers.get('set-cookie').split(';')[0];return (await r.json()).user;}
 async function call(key,path,method='GET',body,expect=200){const r=await worker.fetch(request(path,method,body,{Cookie:cookies[key]||''}),env),data=await r.json();assert.equal(r.status,expect,JSON.stringify(data));return data;}
 for(const [key,email] of Object.entries({chief:'chief',gate:'security',rec:'reception',weigh:'weighbridge'}))await login(key,email+'@minib.example');
 const get=key=>call(key,'/api/duty'),cmd=async(key,action,body={},expect=200,revision)=>call(key,'/api/duty','POST',{...body,action,revision:revision??(await get(key)).revision},expect);
 const schedule=async(userId,extra={},expect=200)=>cmd('chief','schedule',{userId,locationId:'main',type:'Day',startsAt:iso(-60000),endsAt:iso(3600000),...extra},expect);
 const move=async(key,type,action,body={},id,expect=200)=>{const s=await call(key,'/api/movements');return call(key,'/api/movements','POST',{...body,revision:s.revision,type,action,...(id?{id}:{})},expect);};
 const visit=async()=>{const w=await call('gate','/api/workspace');return call('gate','/api/visits','POST',{revision:w.revision,name:'QA Guest',visitorCount:1,companions:[],purposeCategory:'Official',transport:'On foot',host:'p1',documentType:'National ID',documentNumber:'00012345',identityChecked:true,noticeGiven:true,expiresAt:iso(3600000),gateId:'main-gate'},201);};
 return {env,login,call,get,cmd,schedule,move,visit};
}
test('unified roster projects legacy gate attendance, schedules reception/weighbridge, protects other officers and notifies the assignee',async t=>{
 const h=await setup(t),chief=await h.get('chief');assert.equal(chief.chief,true);assert.equal(chief.entries.filter(a=>a.role==='security').length,1);assert.equal(chief.entries[0].status,'On duty');
 assert.equal((await h.get('rec')).entries.length,0);assert.equal((await h.get('weigh')).entries.length,0);
 await h.schedule('demo-reception');await h.schedule('demo-weighbridge');
 const rec=await h.get('rec'),weigh=await h.get('weigh'),r=rec.entries[0],w=weigh.entries[0];assert.equal(r.station,'Reception');assert.equal(w.station,'Weighbridge');assert.equal(rec.entries.length,1);assert.equal(weigh.entries.length,1);assert.equal(rec.unread,1);assert.deepEqual(rec.staff,[]);assert.deepEqual(weigh.guards,[]);assert.equal(rec.pending,null);
 assert.equal((await h.get('chief')).entries.length,3);
 await h.cmd('rec','schedule',{userId:'demo-weighbridge'},403);await h.cmd('weigh','in',{id:r.id},404);await h.cmd('rec','review',{id:'forged',note:'no'},403);
 await h.schedule('demo-reception',{},409);await h.schedule('demo-reception',{locationId:'missing'},400);
 const stale=rec.revision;await h.cmd('rec','seen',{id:r.id});assert.equal((await h.get('rec')).unread,0);await h.cmd('weigh','seen',{id:w.id},409,stale);
 await h.cmd('rec','in',{id:r.id});await h.cmd('weigh','in',{id:w.id});assert.equal((await h.get('chief')).entries.filter(a=>a.status==='On duty').length,3);
 assert.equal((await h.call('gate','/api/security/operations')).data.duty,undefined);
 await h.call('weigh','/api/workspace','GET',undefined,403);
});
test('station enforcement blocks reception and weighbridge mutations until attendance, preserves Chief bypass and existing gate workflow',async t=>{
 const h=await setup(t);
 await h.cmd('chief','enforcement',{role:'reception',enabled:true},400);
 await h.schedule('demo-reception');await h.schedule('demo-weighbridge');
 await h.cmd('chief','enforcement',{role:'reception',enabled:true});await h.cmd('chief','enforcement',{role:'weighbridge',enabled:true});
 const rec=(await h.get('rec')).entries[0],weigh=(await h.get('weigh')).entries[0],v=await h.visit(),path='/api/visits/'+v.visitId;
 await h.call('rec',path+'/handover','POST',{revision:v.revision},403);
 const truck=await h.move('gate','trucks','register',{locationId:'main',gateId:'main-gate',name:'QA Driver',documentType:'National ID',documentNumber:'00045678',identityChecked:true,noticeGiven:true,visitorCount:1,companions:[],plate:'QA 123 T',purpose:'Test delivery',company:'QA Transport',movement:'Delivery',cargo:'Test sacks',declaredQuantity:5,quantityUnit:'sacks',documentRef:'QA-DN',recipient:'Stores',loadIn:'Loaded'});
 await h.move('weigh','trucks','receive',{note:'Awaiting check in'},truck.recordId,403);
 await h.cmd('rec','in',{id:rec.id});await h.cmd('weigh','in',{id:weigh.id});
 const received=await h.call('rec',path+'/handover','POST',{revision:v.revision});assert.equal(received.data.visits.find(x=>x.id===v.visitId).receptionHandover.receivedStationShiftId,rec.id);
 const approved=await h.call('rec',path+'/response','POST',{revision:received.revision,response:'Approved',note:'Confirmed'});
 approved.data.visits.find(x=>x.id===v.visitId).status='Inside';
 const admitted=await h.call('rec','/api/workspace','PUT',approved);
 await h.call('gate',path+'/checkout','POST',{revision:admitted.revision,gateId:'main-gate'});
 const handled=await h.move('weigh','trucks','receive',{note:'Received truck'},truck.recordId);assert.equal(handled.data.trucks.find(x=>x.id===truck.recordId).history.at(-1).stationShiftId,weigh.id);
 await h.cmd('rec','report',{id:rec.id,summary:'Early',issues:'None',pending:'None'},409);
 await h.cmd('rec','out',{id:rec.id});await h.cmd('weigh','out',{id:weigh.id});
 await h.move('weigh','trucks','weigh_in',{kg:10000},truck.recordId,403);
 await h.cmd('rec','report',{id:rec.id,summary:'Reception handled visitor',issues:'None',pending:'None'});
 await h.cmd('weigh','report',{id:weigh.id,summary:'Received cargo',issues:'None',pending:'Weigh in'});
 const gate=(await h.get('gate')).entries[0];await h.cmd('gate','out',{id:gate.id});await h.cmd('gate','report',{id:gate.id,summary:'Gate operations completed',issues:'None',pending:'None'});
 const chief=await h.get('chief');assert.equal(chief.reports.length,3);
 const recReport=chief.reports.find(r=>r.role==='reception');assert.equal(recReport.metrics.handoversReceived,1);assert.equal(recReport.metrics.visitsAdmitted,1);
 assert.equal(chief.reports.find(r=>r.role==='weighbridge').metrics.truckRecords,1);
 const gateReport=chief.reports.find(r=>r.role==='security');assert.equal(gateReport.metrics.visitorArrivals,1);assert.equal(gateReport.metrics.peopleDeparted,1);
 assert.equal((await h.get('rec')).reports.length,1);await h.cmd('rec','report',{id:rec.id,summary:'Duplicate',issues:'None',pending:'None'},409);
 await h.cmd('chief','review',{id:recReport.id,note:'Reviewed and accepted'});assert.ok((await h.get('rec')).reports[0].reviewedAt);
 await h.cmd('chief','review',{id:recReport.id,note:'Duplicate'},409);
});
test('incoming officers acknowledge only their assigned station handovers; emergency reporting and Chief incident review works from every duty role',async t=>{
 const h=await setup(t);
 const second=await h.call('chief','/api/staff','POST',{name:'QA Incoming Reception',email:'incoming@example.test',role:'reception',password},201);
 await h.login('incoming','incoming@example.test');
 const incoming=(await h.get('chief')).staff.find(x=>x.email==='incoming@example.test');
 await h.schedule('demo-reception');await h.schedule('demo-weighbridge');await h.schedule(incoming.id,{startsAt:iso(-30000),endsAt:iso(7200000)});
 const a=(await h.get('rec')).entries[0],next=(await h.get('incoming')).entries[0],w=(await h.get('weigh')).entries[0];await h.cmd('rec','in',{id:a.id});
 await h.cmd('rec','handover',{id:a.id,toId:w.id,note:'Wrong station'},400);
 await h.cmd('rec','handover',{id:a.id,toId:next.id,note:'Keys and pending approvals'});
 const handover=(await h.get('incoming')).handovers[0];assert.equal(handover.note,'Keys and pending approvals');assert.equal((await h.get('weigh')).handovers.length,0);
 await h.cmd('incoming','ack',{id:handover.id,note:'Not checked in'},409);await h.cmd('weigh','ack',{id:handover.id,note:'Unauthorized'},404);
 await h.cmd('incoming','in',{id:next.id});await h.cmd('incoming','ack',{id:handover.id,note:'Handover received'});assert.ok((await h.get('rec')).handovers[0].ackAt);
 await h.cmd('weigh','incident',{locationId:'main',title:'Cargo safety incident',description:'QA emergency report',severity:'Emergency'});
 const chief=await h.get('chief'),i=chief.incidents.find(i=>i.title==='Cargo safety incident');assert.equal(i.station,'Weighbridge');assert.equal(chief.pending.emergencies,1);assert.equal((await h.get('rec')).incidents.some(x=>x.id===i.id),false);
 await h.cmd('weigh','incident-update',{id:i.id,status:'Closed',note:'Unauthorized'},403);
 await h.cmd('chief','incident-update',{id:i.id,status:'Closed',note:'Resolved'});assert.equal((await h.get('weigh')).incidents[0].status,'Closed');
 await h.cmd('chief','end',{id:a.id,reason:'Approved relief'});assert.equal((await h.get('rec')).entries[0].attendance.chiefCheckoutReason,'Approved relief');
});
test('future duty cancellations, wrong location, attendance window, missed/late status and gate contract checks',async t=>{
 const h=await setup(t),now=(await h.get('gate')).entries[0];const upcoming=await h.schedule('demo-security',{gateId:'gate-b',startsAt:iso(10*3600000),endsAt:iso(20*3600000),type:'Night'});
 const future=upcoming.entries.find(a=>a.role==='security'&&a.id!==now.id);assert.equal(future.station,'GATE B');await h.cmd('gate','in',{id:future.id},409);
 await h.cmd('chief','cancel',{id:future.id,reason:'Shift moved'});const seen=(await h.get('gate')).entries.find(a=>a.id===future.id);assert.equal(seen.status,'Cancelled');assert.equal(seen.cancelReason,'Shift moved');assert.equal(seen.seen,false);
 await h.schedule('demo-reception',{startsAt:iso(-30*60000),endsAt:iso(3600000)});const a=(await h.get('rec')).entries[0];await h.cmd('rec','in',{id:a.id});assert.equal((await h.get('rec')).entries[0].attendance.late,true);
 await h.cmd('chief','end',{id:a.id,reason:'Relieved'});assert.equal((await h.get('rec')).entries[0].status,'Completed');
 const unknown=await h.call('chief','/api/staff','POST',{name:'No profile',email:'new-gate@example.test',role:'security',password},201);
 const officer=(await h.get('chief')).staff.find(u=>u.email==='new-gate@example.test');
 await h.schedule(officer.id,{gateId:'main-gate'},400);
});
