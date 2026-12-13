import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {context,call,registration} from './helpers.mjs';
const base='/api/fleet';
async function snapshot(env){return (await call(env,base)).body;}
async function command(env,path,body,method='POST'){return call(env,base+path,method,{revision:(await snapshot(env)).revision,...body});}
async function setup(position='Inside'){
 const env=context();
 let r=await command(env,'/drivers',{name:'Fictional Driver',staffRef:'QA-1',phone:'',active:true});assert.equal(r.status,200);const driver=r.body.data.drivers[0];
 r=await command(env,'/vehicles',{plate:'KZZ 001Z',makeModel:'Test Pickup',colour:'White',type:'Pickup',department:'QA',authorizedDriverIds:[driver.id],condition:'Available',odometer:100,gatePosition:position});assert.equal(r.status,200);return {env,driver,vehicle:r.body.data.vehicles[0]};
}
function departure(driver,changes={}){return {requestId:crypto.randomUUID(),driverId:driver.id,destination:'Fictional delivery point',purpose:'QA workflow',authorizedBy:'QA supervisor',authorizationConfirmed:true,expectedReturn:new Date(Date.now()+3600000).toISOString(),odometer:110,...changes};}
async function depart(s,changes={}){const input=departure(s.driver,changes);const result=await command(s.env,'/vehicles/'+s.vehicle.id+'/depart',input);return {input,result,id:result.body.tripId};}
test('fleet plates normalize uniquely, stale writes fail and visitor plates cannot duplicate company vehicles',async()=>{
 const s=await setup();const data={...s.vehicle,plate:'KZZ-001Z'};
 assert.equal((await command(s.env,'/vehicles',data)).status,409);
 assert.equal((await call(s.env,base+'/drivers','POST',{revision:0,name:'Stale',active:true})).status,409);
 assert.equal((await registration(s.env,{transport:'Car',plate:'KZZ001Z'})).status,409);
 assert.equal((await snapshot(s.env)).data.vehicles.length,1);
});
test('departure and return preserve trip snapshots, enforce odometers and are safe to repeat',async()=>{
 const s=await setup(),{result,input,id}=await depart(s);assert.equal(result.status,200);assert.equal(result.body.data.vehicles[0].gatePosition,'Outside');
 const retry=await call(s.env,base+'/vehicles/'+s.vehicle.id+'/depart','POST',{...input,revision:0});assert.equal(retry.status,200);assert.equal(retry.body.alreadyRecorded,true);assert.equal(retry.body.data.trips.length,1);
 assert.equal((await command(s.env,'/vehicles/'+s.vehicle.id+'/depart',departure(s.driver))).status,409);
 assert.equal((await command(s.env,'/trips/'+id+'/return',{driverId:s.driver.id,odometer:109})).status,400);
 const before=Date.now();const r=await command(s.env,'/trips/'+id+'/return',{driverId:s.driver.id,odometer:150,note:'Returned normally'});assert.equal(r.status,200);assert.equal(r.body.data.vehicles[0].gatePosition,'Inside');assert.equal(r.body.data.vehicles[0].odometer,150);assert.ok(Date.parse(r.body.data.trips[0].returnedAt)>=before);
 assert.equal(r.body.data.trips[0].driverName,'Fictional Driver');
 const repeated=await call(s.env,base+'/trips/'+id+'/return','POST',{revision:0});assert.equal(repeated.body.alreadyRecorded,true);assert.equal(repeated.body.revision,r.body.revision);
});
test('authorization, vehicle availability and initial position control departure',async()=>{
 const s=await setup('Unknown');assert.equal((await depart(s)).result.status,409);
 const arrived=await command(s.env,'/vehicles/'+s.vehicle.id+'/arrival',{driverId:s.driver.id,odometer:105});assert.equal(arrived.status,200);assert.equal(arrived.body.data.trips.length,0);
 assert.equal((await depart(s,{driverId:'missing'})).result.status,400);
 assert.equal((await depart(s,{authorizationConfirmed:false})).result.status,400);
 assert.equal((await depart(s,{expectedReturn:new Date(Date.now()-10000).toISOString()})).result.status,400);
 assert.equal((await depart(s,{odometer:99})).result.status,400);
 let current=await snapshot(s.env);await command(s.env,'/vehicles/'+s.vehicle.id,{...current.data.vehicles[0],condition:'Maintenance'},'PATCH');assert.equal((await depart(s)).result.status,409);
});
test('a driver cannot depart in two vehicles; exceptional return drivers need a note',async()=>{
 const s=await setup();const current=await snapshot(s.env);
 let r=await command(s.env,'/vehicles',{...current.data.vehicles[0],plate:'KZZ 002Z'});const second=r.body.data.vehicles[1];
 const {id}=await depart(s);
 assert.equal((await command(s.env,'/vehicles/'+second.id+'/depart',departure(s.driver))).status,409);
 r=await command(s.env,'/drivers',{name:'Replacement QA driver',staffRef:'QA-2',phone:'',active:false});const replacement=r.body.data.drivers[1];
 assert.equal((await command(s.env,'/trips/'+id+'/return',{driverId:replacement.id,odometer:130})).status,400);
 r=await command(s.env,'/trips/'+id+'/return',{driverId:replacement.id,odometer:130,note:'Supervisor approved replacement at gate'});assert.equal(r.status,200);assert.equal(r.body.data.trips[0].returnDriverName,replacement.name);
});
test('location reports encrypt coordinates, retain provenance and cannot change gate state',async()=>{
 const s=await setup(),{id}=await depart(s),previous=await snapshot(s.env);
 const report={source:'Manual report',latitude:-1.23456,longitude:36.78901,capturedAt:new Date().toISOString(),note:'Fictional QA coordinate'};
 let r=await call(s.env,base+'/trips/'+id+'/locations','POST',report);assert.equal(r.status,200);
 const raw=s.env.db.prepare('SELECT * FROM fleet_locations').get();assert.ok(!raw.payload_enc.includes('36.78901'));assert.ok(!raw.payload_enc.includes('Fictional'));assert.equal(raw.actor,'admin@minib.example');
 const next=await snapshot(s.env);assert.equal(next.revision,previous.revision);assert.equal(next.data.vehicles[0].gatePosition,'Outside');assert.equal(next.locations[0].source,'Manual report');assert.equal(next.locations[0].latitude,report.latitude);assert.ok(next.locations[0].receivedAt);assert.equal(next.provider.connected,false);
 const trail=await call(s.env,base+'/trips/'+id+'/locations');assert.equal(trail.body.points.length,1);assert.equal(trail.body.points[0].note,report.note);
 assert.equal((await call(s.env,base+'/trips/'+id+'/locations','POST',report)).status,429);
 await command(s.env,'/trips/'+id+'/return',{driverId:s.driver.id,odometer:130});assert.equal((await call(s.env,base+'/trips/'+id+'/locations','POST',report)).status,409);
});
test('phone reports require consent; device provider claims and invalid coordinates are rejected',async()=>{
 const s=await setup(),{id}=await depart(s),path=base+'/trips/'+id+'/locations';
 const report={source:'Phone location',latitude:-1,longitude:36,accuracy:20,capturedAt:new Date().toISOString()};
 assert.equal((await call(s.env,path,'POST',report)).status,400);
 assert.equal((await call(s.env,path,'POST',{...report,source:'Hardware GPS',consentConfirmed:true})).status,400);
 assert.equal((await call(s.env,path,'POST',{...report,consentConfirmed:true,latitude:91})).status,400);
 assert.equal((await call(s.env,path,'POST',{...report,source:'Manual report'})).status,400);
 assert.equal((await call(s.env,path,'POST',{...report,consentConfirmed:true,capturedAt:'2000-01-01'})).status,400);
 assert.equal((await call(s.env,path,'POST',{...report,consentConfirmed:true})).status,200);
});
test('overdue status uses open trips and recent phone status expires without implying a gate return',()=>{
 const sandbox={Date,location:{hash:'#fleet'},setInterval(){},document:{addEventListener(){}},window:{addEventListener(){}},console};vm.createContext(sandbox);vm.runInContext(readFileSync('ui/features/fleet.js','utf8')+'\n'+readFileSync('ui/features/fleet-tracking.js','utf8'),sandbox);
 vm.runInContext("fleet.data.vehicles=[{id:'v',gatePosition:'Outside'}];fleet.data.trips=[{id:'t',vehicleId:'v',expectedReturn:new Date(Date.now()-1000).toISOString(),returnedAt:null}]",sandbox);
 assert.equal(vm.runInContext("companyStatus(fleet.data.vehicles[0])",sandbox),'Overdue');
 assert.equal(vm.runInContext("locationLabel({tripId:'t',source:'Phone location',capturedAt:new Date().toISOString(),receivedAt:new Date().toISOString()})",sandbox),'Recent phone update');
 assert.equal(vm.runInContext("locationLabel({tripId:'t',source:'Phone location',capturedAt:new Date(Date.now()-180000).toISOString(),receivedAt:new Date().toISOString()})",sandbox),'Last reported phone location');
 vm.runInContext("fleet.data.trips[0].returnedAt=new Date().toISOString();fleet.data.vehicles[0].gatePosition='Inside'",sandbox);assert.equal(vm.runInContext("companyStatus(fleet.data.vehicles[0])",sandbox),'Inside');
});
test('clearing an optional vehicle reading cannot erase its established odometer baseline',async()=>{
 const s=await setup();const r=await command(s.env,'/vehicles/'+s.vehicle.id,{...s.vehicle,odometer:null},'PATCH');assert.equal(r.status,200);assert.equal(r.body.data.vehicles[0].odometer,100);assert.equal((await depart(s,{odometer:90})).result.status,400);
});
test('phone sharing never starts before consent and stops collection when the page is hidden',async()=>{
 let watched=0,cleared=0,posted=0,success,hiddenListener;
 const consent={checked:false,disabled:false},start={},stop={},box={textContent:''};
 const sandbox={Date,Error,Promise,setInterval(){return 1;},clearInterval(){},companyTrip:()=>({id:'t',returnedAt:null}),toast(){},time:x=>x,
 $:s=>s==='#fleet-share-consent'?consent:s.includes('fleet-start-sharing')?start:s.includes('fleet-stop-sharing')?stop:box,
 window:{isSecureContext:true,addEventListener(){}},document:{hidden:false,addEventListener(name,fn){if(name==='visibilitychange')hiddenListener=fn;}},navigator:{geolocation:{watchPosition(fn){watched++;success=fn;return 9;},clearWatch(id){assert.equal(id,9);cleared++;}}},api:async()=>{posted++;},location:{hash:'#fleet/share/t'}};
 vm.createContext(sandbox);vm.runInContext(readFileSync('ui/features/fleet-tracking.js','utf8'),sandbox);
 sandbox.startFleetSharing('t');assert.equal(watched,0);consent.checked=true;sandbox.startFleetSharing('t');assert.equal(watched,1);assert.equal(posted,0);
 await success({coords:{latitude:1,longitude:2,accuracy:10},timestamp:Date.now()});assert.equal(posted,1);
 sandbox.document.hidden=true;hiddenListener();assert.equal(cleared,1);await success({coords:{latitude:1,longitude:2,accuracy:10},timestamp:Date.now()});assert.equal(posted,1);assert.equal(start.disabled,false);
});
