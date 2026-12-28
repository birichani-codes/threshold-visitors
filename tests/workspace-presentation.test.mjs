import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {context,call} from './helpers.mjs';
const src=readFileSync('ui/features/workspace-ui.js','utf8');
const app=readFileSync('ui/app.js','utf8');
const routes=vm.runInNewContext(app.match(/const routes=(\[.*?\]);/)[1]);
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const c=vm.createContext({routes,esc,icon:id=>'<svg data-icon="'+id+'"></svg>'});
vm.runInContext(src,c);
const gates=[{id:'main-gate',name:'GATE A',locationId:'main'},{id:'gate-b',name:'GATE B',locationId:'main'},{id:'gate-c',name:'GATE C',locationId:'main'},{id:'loading-gate',name:'Loading gate',locationId:'annex'}];
const officer={id:'officer',role:'security'},chief={id:'chief',role:'admin'},now=Date.now();
const shift=(gateId,overrides={})=>({userId:officer.id,role:'security',gateId,station:gates.find(x=>x.id===gateId).name,available:true,startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString(),attendance:{inAt:new Date(now-60000).toISOString()},...overrides});
test('default facility is not identified as reception and all original gate identifiers remain',async()=>{
 const env=context(),reply=await call(env,'/api/security/operations');
 assert.equal(reply.status,200);
 assert.deepEqual(reply.body.data.locations,[{id:'main',name:'Facility',active:true}]);
 assert.deepEqual(reply.body.data.gates.map(g=>[g.id,g.name]),gates.slice(0,3).map(g=>[g.id,g.name]));
});
test('SQLite upgrade changes only the generated location label, retains gate and duty references, and is idempotent',()=>{
 const env=context(),old={locations:[{id:'main',name:'Main reception',active:true},{id:'custom',name:'Delivery annex',active:true}],gates:[...gates],shifts:[{gateId:'gate-b',locationId:'main'}],audit:[{text:'Historical record: Main reception'}],duty:{reports:[{locationId:'main',location:'Main reception',id:'r1'}]}};
 env.db.prepare('INSERT INTO security_operations(id,revision,data) VALUES(1,4,?)').run(JSON.stringify(old));
 const sql=readFileSync('drizzle/0012_facility_name.sql','utf8');env.db.exec(sql);
 const row=env.db.prepare('SELECT * FROM security_operations WHERE id=1').get(),expected=structuredClone(old);expected.locations[0].name='Facility';
 assert.deepEqual(JSON.parse(row.data),expected);assert.equal(row.revision,5);
 env.db.exec(sql);assert.deepEqual(env.db.prepare('SELECT * FROM security_operations WHERE id=1').get(),row);
 expected.locations[0].name='Custom facility';env.db.prepare('UPDATE security_operations SET data=?').run(JSON.stringify(expected));env.db.exec(sql);assert.deepEqual(JSON.parse(env.db.prepare('SELECT data FROM security_operations').get().data),expected);
});
test('Gate A, B and C officers default to their checked-in gate and see it in the station header',()=>{
 for(const gate of gates.slice(0,3)){
  const snapshot={entries:[shift(gate.id)]};
  assert.equal(c.workspaceGateDefault(gates,officer,snapshot,'main-gate',now),gate.id);
  assert.equal(c.workspaceStationTitle(officer,snapshot),gate.name);
  const options=c.workspaceGateOptions(gates,'main-gate',()=> 'Facility',officer,snapshot);
  assert.match(options,new RegExp('value="'+gate.id+'" selected>'+gate.name));
  assert.doesNotMatch(options,/GATE [ABC] · Facility/);
 }
 assert.equal(c.workspaceGateDefault(gates,chief,{entries:[]},'gate-c'), 'gate-c');
 assert.equal(c.workspaceGateLabel(gates[3],'Annex'),'Loading gate · Annex');
});
test('no gate is guessed for a security officer without current duty or with a duty at another location',()=>{
 for(const entries of [[],[shift('main-gate',{userId:'someone-else'})],[shift('gate-b',{attendance:{inAt:new Date(now-60000).toISOString(),outAt:new Date(now).toISOString()}})],[shift('gate-c',{available:false})],[shift('main-gate',{startsAt:new Date(now+60000).toISOString()})]]){
  assert.equal(c.workspaceGateDefault(gates,officer,{entries},'main-gate',now),'');
 }
 assert.equal(c.workspaceGateDefault(gates.slice(0,1),officer,{entries:[shift('gate-b')]},'main-gate',now),'');
 assert.equal(c.workspaceStationTitle(officer,{entries:[]}), 'Gate security');
 assert.equal(c.workspaceStationTitle(chief,null),'Chief Security');
 assert.equal(c.workspaceStationTitle({role:'reception'},null),'Reception');
 assert.equal(c.workspaceStationTitle({role:'weighbridge'},null),'Weighbridge');
});
test('grouped navigation shows exactly the allowed routes, one active page and no empty sections',()=>{
 for(const [allowed,active] of [
  [routes.map(r=>r[0]),'dashboard'],
  [['duty','dashboard','visitors','directory','rides','weighbridge','retained','recurring','fleet','security','goods','watchlist'],'dashboard'],
  [['duty','reception','visitors','directory','rides','recurring'],'reception'],
  [['duty','weighbridge'],'duty']
 ]){
  const html=c.workspaceNavigation(allowed,active,true);
  assert.deepEqual([...html.matchAll(/href="#([^"]+)"/g)].map(m=>m[1]).sort(),[...allowed].sort());
  assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
  assert.doesNotMatch(html,/Main reception|Administration|Staff access/);
  if(allowed.length===2)assert.doesNotMatch(html,/<h2>Reports<\/h2>|<h2>Configuration<\/h2>/);
 }
});
test('built interface ships the responsive theme, station control, and syntactically valid client bundle',async()=>{
 const response=await (await import('./helpers.mjs')).worker.fetch(new Request('https://threshold.test/'),context());
 const html=await response.text();
 assert.match(html,/id="station-title">Security operations/);
 assert.match(html,/aria-controls="sidebar" aria-expanded="false"/);
 assert.match(html,/id="nav-backdrop"/);
 assert.match(html,/Threshold workspace design system/);
 assert.match(html,/@media screen and \(max-width:700px\)/);
 assert.doesNotMatch(html,/>Main reception</);
 const script=html.match(/<script>([\s\S]+)<\/script>/)[1];assert.doesNotThrow(()=>new vm.Script(script));
});

test('duty tabs, template labels and attendance export render role-specific results from the same authorized snapshot',()=>{
 const source=readFileSync('ui/features/duty.js','utf8'),today=new Date();
 const mock=vm.createContext({console,Date,Intl,Map,Set,tz:'Africa/Nairobi',currentStaff:{id:'chief',role:'admin'},setInterval:()=>{},esc,day:d=>new Date(d).toISOString().slice(0,10),now:()=>today,roleLabels:{security:'Security Officer',reception:'Reception Officer',weighbridge:'Weighbridge Supervisor'},heading:(title,sub,actions)=>'<h1>'+title+'</h1>'+actions,opsRows:(headers,rows)=>JSON.stringify({headers,rows}),badge:label=>label});
 vm.runInContext(source,mock);
 const sample={entries:[{id:'1',userId:'gate',name:'David',role:'security',station:'GATE A',location:'Facility',type:'Day',templateName:'Standard day',startsAt:'2026-12-28T03:00:00.000Z',endsAt:'2026-12-28T15:00:00.000Z',attendance:{inAt:'2026-12-28T03:30:00.000Z',outAt:'2026-12-28T15:30:00.000Z',late:true},status:'Completed',available:true,seen:true},{id:'2',userId:'gate',name:'David',role:'security',station:'GATE A',location:'Facility',type:'Day',startsAt:'2026-12-29T03:00:00.000Z',endsAt:'2026-12-29T15:00:00.000Z',attendance:null,status:'Missed shift',available:true,seen:true}],staff:[{id:'gate',name:'David',role:'security'}],guards:[],restDays:[],templates:[{id:'tpl',name:'Night',role:'security',type:'Night',start:'18:00',end:'06:00',active:true}],reports:[],handovers:[],incidents:[],enforcement:{reception:false,weighbridge:false},pending:{incidents:0,emergencies:0,reception:0,trucks:0,suspended:0,retained:0}};
 mock.sample=sample;
 vm.runInContext('dutySnapshot=sample',mock);
 const roster=vm.runInContext('dutyPage()',mock);assert.match(roster,/Plan roster/);assert.match(roster,/Shift templates/);assert.match(roster,/needs a current provider and guard profile/);
 const templates=vm.runInContext('dutyTemplatePage()',mock);assert.match(templates,/18:00 – 06:00 \(\+1 day\)/);
 const attendance=JSON.parse(vm.runInContext('JSON.stringify(dutyAttendanceRows())',mock));
 assert.deepEqual(attendance[1],['David','Security Officer',2,1,1,1,1,0,0,'12.0']);
 vm.runInContext("currentStaff={id:'gate',role:'security'};dutyTab='rest'",mock);
 const officer=vm.runInContext('dutyPage()',mock);assert.match(officer,/Recorded rest days/);assert.doesNotMatch(officer,/Create template|Plan roster|Add rest day|Roster setup/);
});
