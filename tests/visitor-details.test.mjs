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
