import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {context,call,registration} from './helpers.mjs';

test('registers group totals and canonical purposes without trusting free-text purpose',async()=>{
 for(const purposeCategory of ['Official','Personal','Other']){
  const env=context();const result=await registration(env,{visitorCount:3,purposeCategory,purposeOther:'  Equipment delivery  ',purpose:'Forged purpose'});
  assert.equal(result.status,201);const v=result.body.data.visits[0];assert.equal(v.visitorCount,3);assert.equal(v.purposeCategory,purposeCategory);
  assert.equal(v.purposeOther,purposeCategory==='Other'?'Equipment delivery':'');assert.equal(v.purpose,purposeCategory==='Other'?'Equipment delivery':purposeCategory);
  const message=(await call(env,'/api/sms')).body.messages[0];assert.match(message.body,/2 accompanying visitor/);
 }
});
test('rejects invalid counts, unknown purposes and missing Other details without writing data or SMS',async()=>{
 for(const changes of [{visitorCount:0},{visitorCount:-1},{visitorCount:1.5},{visitorCount:'3'},{visitorCount:1001},{visitorCount:null},{visitorCount:undefined},{purposeCategory:'Others'},{purposeCategory:''},{purposeCategory:'Other',purposeOther:'   '},{purposeCategory:'Other',purposeOther:'x'.repeat(501)}]){
  const env=context();const r=await registration(env,changes);assert.equal(r.status,400,JSON.stringify(changes));assert.equal((await call(env)).body.revision,0);assert.equal((await call(env,'/api/sms')).body.messages.length,0);
 }
});
test('original headcounts and purposes cannot be altered through workspace updates and survive checkout',async()=>{
 const env=context();const created=await registration(env,{visitorCount:4,purposeCategory:'Official'}),id=created.body.visitId;
 for(const changes of [{visitorCount:2},{purposeCategory:'Personal'},{purpose:'Changed'},{purposeOther:'Changed'}]){const b=(await call(env)).body;Object.assign(b.data.visits.find(v=>v.id===id),changes);assert.equal((await call(env,'/api/workspace','PUT',b)).status,400);}
 let b=(await call(env)).body;const v=b.data.visits.find(v=>v.id===id);v.response='Approved';v.status='Inside';b=(await call(env,'/api/workspace','PUT',b)).body;
 const pass=(await call(env,'/api/visits/'+id+'/pass')).body;assert.equal(pass.visitorCount,4);
 const checked=await call(env,'/api/visits/'+id+'/checkout','POST',{revision:b.revision});assert.equal(checked.status,200);assert.equal(checked.body.data.visits[0].visitorCount,4);assert.equal(checked.body.data.visits[0].purposeCategory,'Official');
 const older=checked.body.data.visits.find(v=>v.sample);assert.equal(older.visitorCount,undefined);assert.equal(older.purposeCategory,undefined);assert.ok(older.purpose);
});
test('dashboard and occupancy calculations count people and preserve legacy purpose text',()=>{
 const source=readFileSync('ui/app.js','utf8');const helpers=source.slice(source.indexOf('function visitorCount('),source.indexOf('function stats('));const scope={};vm.createContext(scope);vm.runInContext(helpers,scope);
 assert.equal(scope.totalVisitors([{visitorCount:3},{visitorCount:2},{}]),6);
 assert.equal(scope.visitPurpose({purpose:'Historic meeting'}),'Historic meeting');
 assert.equal(scope.visitPurpose({purposeCategory:'Other',purposeOther:'Delivery'}),'Other: Delivery');
});

test('visitor document expiry follows the selected identification type, independent of pass validity',async()=>{
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const future=new Date(Date.now()+10*86400000).toISOString().slice(0,10);
 const past=new Date(Date.now()-10*86400000).toISOString().slice(0,10);
 for(const [type,expiry,status] of [
  ['National ID','',201],['National ID',today,201],['National ID',past,400],
  ['Birth certificate','',201],['Birth certificate',future,400],
  ['Passport','',400],['Passport',future,201],['Passport',past,400],
  ['Driving licence','',400],['Driving licence',future,201],['Driving licence','2099-02-31',400],
  ['Other document','',201],['Other document',future,201],['Other document','invalid',400],
  ['Approved exception',future,400],
 ]){
  const env=context(),r=await registration(env,{documentType:type,documentNumber:type==='National ID'?'00012345':'QA-123456',documentExpiry:expiry,exceptionReason:'Test authorization'});
  assert.equal(r.status,status,JSON.stringify({type,expiry,body:r.body}));
  if(status===201){const visit=r.body.data.visits[0];assert.equal(visit.documentType,type);assert.equal(visit.documentExpiry,expiry);assert.ok(Date.parse(visit.expiresAt)>Date.now());}
  else{assert.equal((await call(env)).body.revision,0);assert.equal((await call(env,'/api/sms')).body.messages.length,0);}
  env.db.close();
 }
});

test('document expiry control clears hidden dates and dynamically shows required or optional labels',()=>{
 const source=readFileSync('ui/features/visitor-roster.js','utf8');
 const scope={day:()=> '2099-01-01',now:()=>new Date()};vm.createContext(scope);vm.runInContext(source,scope);
 const label={firstChild:{textContent:''}},input={closest:()=>label,value:'2099-05-23'};
 for(const [type,disabled,required] of [['National ID',false,false],['Passport',false,true],['Birth certificate',true,false],['Driving licence',false,true],['Other document',false,false],['Approved exception',true,false]]){
  input.value='2099-05-23';scope.configureDocumentExpiry(type,input);
  assert.equal(label.hidden,disabled);assert.equal(input.disabled,disabled);assert.equal(input.required,required);assert.equal(input.value,disabled?'':'2099-05-23');assert.equal(input.min,'2099-01-01');assert.match(label.firstChild.textContent,required?/\*/:/if printed/);
 }
 scope.configureDocumentExpiry('Passport',input,true);assert.equal(input.disabled,true);assert.equal(input.required,false);
});

test('new document types remain screened against older generic watchlist entries, and vice versa',async()=>{
 for(const [stored,submitted] of [['Other document','Birth certificate'],['Other document','Driving licence'],['Birth certificate','Other document'],['Driving licence','Other document']]){
  const env=context(),ops=(await call(env,'/api/security/operations')).body;
  const block=await call(env,'/api/security/operations','POST',{revision:ops.revision,operation:'restriction',locationId:'main',kind:'Person',name:'Test watchlist person',documentType:stored,documentNumber:'QA12345',level:'Blocked',startsAt:new Date(Date.now()-1000).toISOString(),endsAt:new Date(Date.now()+86400000).toISOString(),instructions:'Verify with supervisor',evidence:'Test restriction'});
  assert.equal(block.status,200);
  const r=await registration(env,{documentType:submitted,documentNumber:'QA12345',documentExpiry:submitted==='Driving licence'?new Date(Date.now()+86400000).toISOString().slice(0,10):''});assert.equal(r.status,403,JSON.stringify(r.body));
  env.db.close();
 }
});
