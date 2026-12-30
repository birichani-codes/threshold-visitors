const HTML=__HTML__;
/* SERVER_HELPERS */
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Content-Type':'application/json'}});
const str=(v,max=200)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
function initialState(env){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const at=(time)=>new Date(date+'T'+time+':00+03:00').toISOString();
 const state={rooms:[{id:'r204',name:'204',department:'Administration',floor:'Second floor'},{id:'r108',name:'108',department:'Finance',floor:'First floor'},{id:'r301',name:'301',department:'Human resources',floor:'Third floor'},{id:'r112',name:'112',department:'Operations',floor:'First floor'}],people:[{id:'p1',name:'Jane Mwangi',title:'Administrator',room:'r204',phone:'',active:true,sample:true},{id:'p2',name:'David Kimani',title:'Finance officer',room:'r108',phone:'',active:true,sample:true},{id:'p3',name:'Alice Njeri',title:'HR officer',room:'r301',phone:'',active:true,sample:true},{id:'p4',name:'James Kamau',title:'Operations manager',room:'r112',phone:'',active:true,sample:true}],visits:[{id:'sample-1',name:'Mary Wanjiku',phone:'',plate:'',host:'p1',hostName:'Jane Mwangi',roomName:'204',purpose:'Meeting',arrival:at('09:42'),status:'Waiting',sample:true},{id:'sample-2',name:'Peter Otieno',phone:'',plate:'KDA 482B',host:'p2',hostName:'David Kimani',roomName:'108',purpose:'Document delivery',arrival:at('09:30'),admitted:at('09:32'),status:'Inside',sample:true},{id:'sample-3',name:'Grace Achieng',phone:'',plate:'',host:'p3',hostName:'Alice Njeri',roomName:'301',purpose:'Meeting',arrival:at('09:18'),admitted:at('09:20'),status:'Inside',sample:true},{id:'sample-4',name:'Brian Mutua',phone:'',plate:'',host:'p4',hostName:'James Kamau',roomName:'112',purpose:'Enquiry',arrival:at('08:50'),admitted:at('08:55'),departure:at('09:25'),status:'Departed',sample:true}],messages:[],audit:[]};
 if(isolatedSecurityDemo(env)){const v=state.visits[0];Object.assign(v,{gateId:'main-gate',response:'Pending',receptionHandover:{status:'Awaiting reception',sentAt:v.arrival,sentBy:'security@minib.example',gateId:'main-gate'}});}
 return state;
}
async function load(env){const r=await env.DB.prepare('SELECT revision, data FROM workspace WHERE id = 1').first();return r?{revision:r.revision,data:JSON.parse(r.data)}:{revision:0,data:demoEnabled(env)?initialState(env):{rooms:[],people:[],visits:[],messages:[],audit:[]}};}
function validate(s){
 if(!s||!['rooms','people','visits','messages','audit'].every(k=>Array.isArray(s[k])))return false;
 if(s.rooms.length>1000||s.people.length>5000||s.visits.length>10000||s.messages.length>10000||s.audit.length>20000)return false;
 for(const k of ['rooms','people','visits','messages'])if(new Set(s[k].map(x=>x.id)).size!==s[k].length||s[k].some(x=>!str(x.id,100)))return false;
 if(s.rooms.some(r=>!str(r.name,80)||typeof r.floor!=='string'||typeof r.department!=='string'))return false;
 if(new Set(s.rooms.map(r=>opsLoc(r)+':'+r.name.trim().toLowerCase())).size!==s.rooms.length)return false;
 if(s.people.some(p=>!str(p.name,100)||!s.rooms.some(r=>r.id===p.room)||typeof p.active!=='boolean'||typeof p.phone!=='string'||(p.phone&&!/^\+?[0-9 ()-]{7,20}$/.test(p.phone))))return false;
 if(s.visits.some(v=>!str(v.name,100)||!str(v.hostName,100)||!str(v.roomName,80)||!str(v.purpose,500)||!(v.destinationMode==='manual'?v.host===null:s.people.some(p=>p.id===v.host))||!['Waiting','Inside','Departed','Cancelled'].includes(v.status)||!Number.isFinite(Date.parse(v.arrival))||typeof v.plate!=='string'||v.plate.length>30))return false;
 if(s.messages.some(m=>m.status!=='Preview only'||!str(m.body,2000)||!s.visits.some(v=>v.id===m.visit)))return false;
 return true;
}
function publicSnapshot(snapshot){const safe=structuredClone(snapshot);for(const v of safe.data.visits){delete v.identityEnc;if(v.companions)v.companions=rosterPublic(v.companions);}return safe;}
async function persist(env,previous,next,message=null,attachments=[]){
 const revision=previous.revision+1,data=JSON.stringify(next);const statement=previous.revision===0?env.DB.prepare('INSERT OR IGNORE INTO workspace (id, revision, data) VALUES (1, 1, ?)').bind(data):env.DB.prepare('UPDATE workspace SET data = ?, revision = revision + 1 WHERE id = 1 AND revision = ?').bind(data,previous.revision);
 let result;
 if(message){const insert=env.DB.prepare('INSERT INTO sms_outbox (id, visit_id, host_id, to_number, body, status, mode, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT id FROM workspace WHERE id = 1 AND revision = ? AND json_extract(data, \'$.visits[0].id\') = ?)').bind(message.id,message.visit_id,message.host_id,message.to_number,message.body,message.status,message.mode,message.created_at,message.created_at,revision,message.visit_id);result=(await env.DB.batch([statement,insert,...attachments]))[0];}
 else if(attachments.length)result=(await env.DB.batch([statement,...attachments]))[0];
 else result=await statement.run();
 if(result.meta.changes!==1)throw new ApiError(409,'Another device updated the records. Reload and retry.');return publicSnapshot({revision,data:next});
}
async function inputJson(request,max=4000000){if(!request.headers.get('Content-Type')?.includes('application/json'))throw new ApiError(415,'JSON required.');const raw=await request.text();if(raw.length>max)throw new ApiError(413,'Request too large.');try{const b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b;}catch{throw new ApiError(400,'Invalid JSON.');}}
function checkedRevision(previous,input){if(!Number.isSafeInteger(input.revision)||input.revision!==previous.revision)throw new ApiError(409,'Records changed. Reload and try again.');}
async function registerArrival(env,input,actor,ctx,user){
 const previous=await load(env);const requestId=input.requestId||'';if(requestId&&!/^[a-f0-9-]{36}$/i.test(requestId))throw new ApiError(400,'Invalid registration reference.');if(requestId){const existing=previous.data.visits.find(v=>v.requestId===requestId);if(existing){opsSite(user,opsLoc(existing));return {...opsScopeWorkspace(previous,user),visitId:existing.id,alreadyRegistered:true};}}checkedRevision(previous,input);const next=structuredClone(previous.data);
 const visitorCount=input.visitorCount;if(!Number.isSafeInteger(visitorCount)||visitorCount<1||visitorCount>1000)throw new ApiError(400,'Number of visitors must be a whole number from 1 to 1000, including the named visitor.');
 const purposeCategory=input.purposeCategory;if(!['Official','Personal','Other'].includes(purposeCategory))throw new ApiError(400,'Select Official, Personal or Other as the purpose of visit.');
 const purposeOther=purposeCategory==='Other'?required(input.purposeOther,'Other purpose — specify',500):'',purpose=purposeOther||purposeCategory;
 const name=required(input.name,'Visitor name'),phone=optional(input.phone,'Visitor phone',25);if(phone&&!normalizedPhone(phone))throw new ApiError(400,'Use a valid visitor phone number. Kenyan 07/01 numbers are accepted.');
 const manual=input.destinationMode==='manual';
 if(manual&&(!securityWorkflowsEnabled(env)||input.recurringId))throw new ApiError(400,'Select the authorized directory destination for this visit.');
 if(input.destinationMode&&!['manual','directory'].includes(input.destinationMode))throw new ApiError(400,'Choose a valid destination type.');
 let host=null,room=null,locationId,hostName,roomName;
 if(manual){
  if(input.host||input.room)throw new ApiError(400,'Choose either a directory destination or a manual destination.');
  const gate=(await opsLoad(env)).data.gates.find(g=>g.id===input.gateId&&g.active);
  if(!gate)throw new ApiError(400,'Select an active gate.');
  locationId=gate.locationId;hostName=optional(input.manualHost,'Person being visited',100)||'Not specified';roomName=required(input.manualDestination,'Destination / department',80);
 }else{
  host=next.people.find(p=>p.id===input.host&&p.active);if(!host)throw new ApiError(400,'Select an active host.');
  room=next.rooms.find(r=>r.id===host.room);if(!room)throw new ApiError(400,'The host has no assigned room.');
  if(input.room&&input.room!==room.id)throw new ApiError(409,'The host’s room changed. Review the destination and select the host again.');
  locationId=opsLoc(room);hostName=host.name;roomName=room.name;
 }
 const duty=await opsDuty(env,user,locationId,input.gateId);
 const transport=input.transport==='Motorcycle'?'Motorbike':input.transport;if(!['On foot','Car','Motorbike','Bicycle','Other vehicle'].includes(transport))throw new ApiError(400,'Select a transport option.');const plate=['On foot','Bicycle'].includes(transport)?'':required(input.plate,'Number plate',30).toUpperCase();if(plate&&next.visits.some(v=>v.plate?.replace(/\s/g,'')===plate.replace(/\s/g,'')&&['Waiting','Inside'].includes(v.status)))throw new ApiError(409,'This vehicle already has an open visit.');
 if(plate&&securityWorkflowsEnabled(env))await mvPlateAvailable(env,plate);
 if(plate&&(await fleetLoad(env)).data.vehicles.some(v=>v.plateKey===plateKey(plate)))throw new ApiError(409,'This is a company vehicle. Record its movement under Company vehicles.');
 const documentType=input.documentType;if(![...identityDocumentTypes,'Approved exception'].includes(documentType))throw new ApiError(400,'Choose an identification type.');let documentNumber='',exceptionReason='';
 if(documentType==='Approved exception')exceptionReason=required(input.exceptionReason,'Identification exception reason',300);
 else {documentNumber=required(input.documentNumber,'Document number',30).toUpperCase();if(documentType==='National ID'&&!/^\d{5,16}$/.test(documentNumber))throw new ApiError(400,'National ID must contain 5–16 digits. This checks format only.');if(documentType!=='National ID'&&!/^[A-Z0-9-]{4,30}$/.test(documentNumber))throw new ApiError(400,'Document number must contain letters, digits or hyphens.');if(input.identityChecked!==true)throw new ApiError(400,'Confirm that the registration officer inspected the identification document.');}
 if(input.noticeGiven!==true)throw new ApiError(400,'Confirm the visitor was informed about the identification record.');
 const docExpiry=validateDocumentExpiry(documentType,input.documentExpiry);
 if(next.visits.length>=10000)throw new ApiError(413,'Visit limit reached. Export older records before adding more.');
 await mvCheckRecurringVisit(env,user,input,name,documentType,documentNumber,locationId,purpose,host?.id||null,next.visits);
 const companions=await prepareRoster(env,input,user);
 const restrictionAlerts=await opsDecision(env,user,{name,plate,documentType,documentNumber,locationId:locationId},'Registration attempt',input);
 const at=new Date().toISOString(),id=crypto.randomUUID();const visit={id,...(requestId?{requestId}:{}),reference:'V-'+id.slice(0,8).toUpperCase(),locationId:locationId,gateId:duty.gateId,registeredDuty:duty,restrictionAlerts,name,visitorCount,purpose,purposeCategory,purposeOther,phone:phone?normalizedPhone(phone):'',plate,transport,host:host?.id||null,hostName,roomName,...(manual?{destinationMode:'manual'}:{}),arrival:at,status:'Waiting',response:'Pending',documentType,identityMasked:documentNumber?masked(documentNumber):'Exception recorded',documentExpiry:docExpiry,identityChecked:documentType!=='Approved exception',identityCheckedBy:actor,identityCheckedAt:at,exceptionReason,noticeGiven:true};
 if(input.recurringId)visit.recurringId=input.recurringId;
 if(securityWorkflowsEnabled(env))visit.receptionHandover={status:'Awaiting reception',sentAt:at,sentBy:actor,gateId:duty.gateId};
 visit.rosterVersion=1;visit.companions=companions;visit.restrictionAlerts.push(...await rosterDecisions(env,user,visit,'Companion registration attempt',input));
 if(documentNumber)visit.identityEnc=await seal(env,documentNumber);
 next.visits.unshift(visit);next.audit.unshift({id:crypto.randomUUID(),text:'Registered '+name+' · '+visitorCount+' visitor(s) · '+roomName+(securityWorkflowsEnabled(env)?' · Handed over to reception':''),at,actor});
 const settings=await smsSettings(env),to=normalizedPhone(host?.phone);const message=host?{id,visit_id:id,host_id:host.id,to_number:to,body:`Hello ${host.name.split(' ')[0]}, ${name}${visitorCount>1?' and '+(visitorCount-1)+' accompanying visitor(s) are':' is'} waiting at reception to see you in Room ${room.name}. Ref: ${visit.reference}. Please contact reception.`,status:env.DEMO_ISOLATED==='true'?'Preview only':!settings.apiKeyEnc?'Not configured':!to?'Missing number':'Queued',mode:settings.mode,created_at:at}:null;
 const attachments=[];if(input.arrivalPhoto){if(input.photoNotice!==true)throw new ApiError(400,'Confirm the visitor was informed about the arrival photo.');const photo=await opsPrepareArrivalPhoto(env,input.arrivalPhoto);visit.arrivalPhotoId=id+'-arrival';attachments.push(env.DB.prepare("INSERT INTO security_photos (id,entity_type,entity_id,location_id,caption,payload_enc,actor,created_at) SELECT ?,'visit',?,?,?,?,?,? WHERE EXISTS (SELECT id FROM workspace WHERE id=1 AND revision=? AND json_extract(data,'$.visits[0].id')=?)").bind(visit.arrivalPhotoId,id,locationId,photo.caption,photo.payloadEnc,actor,at,previous.revision+1,id));}
 const snapshot=await persist(env,previous,next,message,attachments);
 if(message?.status==='Queued'&&settings.autoSend){const task=sendSms(env,id).catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(task);else await task;}
 return {...opsScopeWorkspace(snapshot,user),visitId:id};
}
async function updateWorkspace(env,input,user){
 const previous=await load(env);checkedRevision(previous,input);if(!opsAdmin(user)&&input.data){const scoped=opsScopeWorkspace(previous,user).data;if(JSON.stringify(input.data.people)!==JSON.stringify(scoped.people)||JSON.stringify(input.data.rooms)!==JSON.stringify(scoped.rooms))throw new ApiError(403,'Only administrators can edit personnel and rooms.');if(input.data.visits?.some(v=>!scoped.visits.some(x=>x.id===v.id))||input.data.visits?.length!==scoped.visits.length)throw new ApiError(403,'Visit records are outside your assignment.');input.data={...input.data,rooms:previous.data.rooms,people:previous.data.people,messages:previous.data.messages,visits:previous.data.visits.map(v=>input.data.visits.find(x=>x.id===v.id)||v)};}if(!validate(input.data))throw new ApiError(400,'Some records contain invalid or missing details.');const next=input.data;for(const r of next.rooms){const original=previous.data.rooms.find(x=>x.id===r.id);const l=(await opsLoad(env)).data.locations.find(l=>l.id===opsLoc(r)&&(l.active||original&&opsLoc(original)===opsLoc(r)));if(!l)throw new ApiError(400,'Assign rooms to an active location.');}
 if(user.role!=='admin'&&(JSON.stringify(next.people)!==JSON.stringify(previous.data.people)||JSON.stringify(next.rooms)!==JSON.stringify(previous.data.rooms)))throw new ApiError(403,'Only administrators can edit personnel and rooms.');
 if(previous.data.people.some(p=>!next.people.some(x=>x.id===p.id))||previous.data.rooms.some(r=>!next.rooms.some(x=>x.id===r.id)))throw new ApiError(400,'Existing personnel and rooms cannot be removed.');
 if(JSON.stringify(next.messages)!==JSON.stringify(previous.data.messages))throw new ApiError(400,'Notification history cannot be edited.');
 next.audit=[{id:crypto.randomUUID(),text:'Reception records updated',at:new Date().toISOString(),actor:user.email},...previous.data.audit];
 const allowed={Waiting:['Waiting','Inside','Cancelled'],Inside:['Inside','Departed'],Departed:['Departed'],Cancelled:['Cancelled']};
 if(next.visits.length!==previous.data.visits.length)throw new ApiError(400,'Use the registration form to add visitors. Existing visits cannot be removed.');
 for(const old of previous.data.visits){const v=next.visits.find(x=>x.id===old.id);if(v&&Object.keys(v).some(k=>!Object.keys(old).includes(k)&&!['response','responseNote','responseAt','admitted','departure','cancelledAt'].includes(k)))throw new ApiError(400,'Unexpected visit fields.');if(v&&['documentNumber','nationalId','nationalID','idNumber'].some(k=>k in v))throw new ApiError(400,'Full identification must only be entered in the secure registration form.');if(!v||!allowed[old.status].includes(v.status))throw new ApiError(400,'Invalid visit status transition.');for(const key of ['arrival','hostName','roomName','host','destinationMode','name','phone','plate','transport','expiresAt','documentType','identityMasked','documentExpiry','identityChecked','identityCheckedBy','identityCheckedAt','exceptionReason','noticeGiven','reference','requestId','visitorCount','purpose','purposeCategory','purposeOther','locationId','gateId','registeredDuty','restrictionAlerts','admissionDuty','departureDuty','cancellationDuty','responseDuty','arrivalPhotoId','recurringId','rosterVersion','leadDeparture','leadDepartureDuty','departureClearances'])if(JSON.stringify(v[key])!==JSON.stringify(old[key]))throw new ApiError(400,'Original visit and identity details must be preserved.');if(JSON.stringify(v.companions)!==JSON.stringify(rosterPublic(old.companions))) {if(old.companions||v.companions)throw new ApiError(400,'Accompanying person details and departures must be preserved.');}if(old.companions)v.companions=structuredClone(old.companions);if(old.identityEnc)v.identityEnc=old.identityEnc;else delete v.identityEnc;
  for(const k of ['admitted','departure','cancelledAt'])if(v.status===old.status&&v[k]!==old[k])throw new ApiError(400,'Recorded gate times cannot be edited.');
  if(securityWorkflowsEnabled(env)){if(JSON.stringify(v.receptionHandover)!==JSON.stringify(old.receptionHandover)||v.response!==old.response)throw new ApiError(400,'Use the reception handover actions.');if(old.status!==v.status){if(v.status==='Inside'){requireStaffRole(user,['admin','reception']);if(old.receptionHandover?.status!=='Approved'||old.response!=='Approved')throw new ApiError(409,'Reception must receive and approve the handover before admission.');}else if(v.status==='Departed')requireStaffRole(user,['admin','security']);else if(v.status==='Cancelled')requireStaffRole(user,['admin','reception']);}}
  if(v.response===old.response&&(v.responseAt!==old.responseAt||v.responseNote!==old.responseNote))throw new ApiError(400,'Use a host response action to change instructions.');
  if(v.response!==old.response){if(!['Approved','Please wait','Unavailable','Declined'].includes(v.response)||old.status!=='Waiting')throw new ApiError(400,'Invalid host response.');v.responseAt=new Date().toISOString();v.responseNote=optional(v.responseNote,'Response note',300);}
  if(old.status!==v.status){opsSite(user,opsLoc(old));if(v.status==='Cancelled')v.cancellationDuty=await opsDuty(env,user,opsLoc(old),input.gateId||old.gateId);}
  if(old.status==='Waiting'&&v.status==='Inside'){if(securityWorkflowsEnabled(env)&&old.recurringId){const number=old.identityEnc?await unseal(env,old.identityEnc):'';await mvRecurringVerify(env,user,old.recurringId,{name:old.name,identityHash:await opsIdentityHash(env,old.documentType,number)},opsLoc(old),old.purpose,old.host);}
  const duty=await opsDuty(env,user,opsLoc(old),input.gateId||old.gateId);await opsDecision(env,user,{name:old.name,plate:old.plate,documentType:old.documentType,documentNumber:old.identityEnc?await unseal(env,old.identityEnc):'',locationId:opsLoc(old),reference:old.reference},'Admission attempt',input);await rosterDecisions(env,user,old,'Companion admission attempt',input);if((old.companions||[]).some(p=>p.documentExpiry&&p.documentExpiry<dateKE(new Date())))throw new ApiError(400,'An accompanying adult identification document has expired.');v.admissionDuty=duty;delete input.overrides;delete input.overrideReason;if(v.response!=='Approved')throw new ApiError(400,'Record an approved host response before admission.');if(old.documentExpiry&&old.documentExpiry<dateKE(new Date()))throw new ApiError(400,'The identification document has expired. Register a new visit with current identification.');v.admitted=new Date().toISOString();if(securityWorkflowsEnabled(env)){v.receptionHandover={...old.receptionHandover,status:'Admitted',admittedAt:v.admitted,admittedBy:user.email};next.audit.unshift({id:crypto.randomUUID(),text:'Reception admitted '+v.name,at:v.admitted,actor:user.email});}}
  if(old.status==='Inside'&&v.status==='Departed'){if(securityWorkflowsEnabled(env))throw new ApiError(409,'Use gate checkout to confirm cleared departures.');await opsCheckoutHold(env,old);v.departureDuty=await opsDuty(env,user,opsLoc(old),visitCheckoutGate(old,input.gateId));v.departure=new Date().toISOString();applyRosterCheckout(v,{},v.departure,v.departureDuty);}
  if(old.status==='Waiting'&&v.status==='Cancelled'){v.cancelledAt=new Date().toISOString();if(securityWorkflowsEnabled(env)&&old.receptionHandover)v.receptionHandover={...old.receptionHandover,status:'Cancelled',cancelledAt:v.cancelledAt,cancelledBy:user.email};}
  if(v.status==='Inside'&&!Number.isFinite(Date.parse(v.admitted))||v.status==='Departed'&&!Number.isFinite(Date.parse(v.departure)))throw new ApiError(400,'Entry or departure time is required.');
 }
 return opsScopeWorkspace(await persist(env,previous,next),user);
}
export default {async fetch(request,env,ctx){
 const url=new URL(request.url);if(url.pathname.startsWith('/api/')){
  const scope=request.headers.get('oai-authenticated-user-id');if(!scope)return json({error:'Sign in with ChatGPT to access this private workspace.'},401);
  if(!env.DB)return json({error:'Database is not available. Please try again shortly.'},503);
  try{
   if(request.method!=='GET'&&request.headers.get('Origin')!==url.origin)throw new ApiError(403,'Invalid request origin.');
   const path=url.pathname;await seedStaff(env);const user=await opsUser(env,await staffSession(request,env,scope));
   const auth=await authRoute(request,env,scope,path,user);if(auth)return auth;
   if(!user)throw new ApiError(401,'Staff login required.');const actor=user.email;if(securityWorkflowsEnabled(env)&&!securityWorkflowRoles.includes(user.baseRole||user.role))throw new ApiError(403,'Ask Chief Security to assign an operational role.');
   if(path==='/api/duty')return json(await dutyRoute(env,user,request.method,request.method==='GET'?null:await inputJson(request,20000)));
   if(path==='/api/movements'||path.startsWith('/api/movements/'))return json(await movementRoute(env,user,path,request.method,request.method==='GET'?null:await inputJson(request,700000),url));
   if(securityWorkflowsEnabled(env)&&user.role==='weighbridge')throw new ApiError(403,'Weighbridge staff only have access to the weighbridge register.');
   if(path==='/api/security/summary'&&request.method==='GET')return json(await dailySummary(env,user,url));
   if(path.startsWith('/api/security/'))return json(await opsRoute(env,user,path,request.method,request.method==='GET'?null:await inputJson(request,700000),url));
   if(path==='/api/workspace'&&request.method==='GET')return json(opsScopeWorkspace(await load(env),user));
   if(path==='/api/workspace'&&request.method==='PUT')requireStaffRole(user,['admin','supervisor','security','reception']);
   if(path==='/api/visits'&&request.method==='POST')requireStaffRole(user,securityWorkflowsEnabled(env)?['admin','security']:['admin','supervisor','security','reception']);
   if(path.startsWith('/api/fleet')){if(securityWorkflowsEnabled(env)&&request.method!=='GET')requireStaffRole(user,['admin','security']);requireStaffRole(user,['admin','supervisor','security','reception','fleet','management']);if(request.method!=='GET'){requireStaffRole(user,['admin','supervisor','security','reception','fleet']);if(/^\/api\/fleet\/(vehicles|drivers)(\/[^/]+)?$/.test(path))requireStaffRole(user,['admin','supervisor','fleet']);}}
   if(path.startsWith('/api/sms')){requireStaffRole(user,['admin','supervisor','security','reception']);if(path==='/api/sms/settings'&&request.method==='POST')requireStaffRole(user,['admin']);}
   if(path==='/api/system-events')requireStaffRole(user,['admin','supervisor']);
   const visitPath=path.match(/^\/api\/visits\/([^/]+)\/(checkout|pass|identity|response|handover|departure-clearance)$/);
   if(visitPath){requireStaffRole(user,['admin','supervisor','security','reception','host','management']);const visit=(await load(env)).data.visits.find(v=>v.id===visitPath[1]);if(visit)opsSite(user,opsLoc(visit));if(!visit||user.role==='host'&&visit.host!==user.host_id)throw new ApiError(404,'Visit not found.');const op=visitPath[2];if(op==='identity')requireStaffRole(user,['admin','supervisor']);if(op==='checkout')requireStaffRole(user,securityWorkflowsEnabled(env)?['admin','security']:['admin','supervisor','security','reception']);
    if(op==='departure-clearance'&&request.method==='POST'){
      if(!securityWorkflowsEnabled(env))throw new ApiError(404,'Departure clearance route unavailable.');
      requireStaffRole(user,['admin','reception']);const stationShiftId=await dutyRequireStation(env,user,opsLoc(visit));
      return json(opsScopeWorkspace(await clearDeparture(env,visit.id,await inputJson(request,80000),user,stationShiftId),user));
    }
    if(op==='handover'&&request.method==='POST'){
      if(!securityWorkflowsEnabled(env))throw new ApiError(404,'Handover route unavailable.');
      requireStaffRole(user,['admin','reception']);const stationShiftId=await dutyRequireStation(env,user,opsLoc(visit));const b=await inputJson(request,2000),previous=await load(env);checkedRevision(previous,b);
      const v=previous.data.visits.find(v=>v.id===visitPath[1]);
      if(v.status!=='Waiting'||(v.receptionHandover&&v.receptionHandover.status!=='Awaiting reception'))throw new ApiError(409,'Only a new gate handover may be received.');
      const at=new Date().toISOString();v.receptionHandover={...(v.receptionHandover||{legacy:true,gateId:v.gateId||null}),status:'Received',receivedAt:at,receivedBy:actor,receivedStationShiftId:stationShiftId};v.response='Pending';v.responseNote='';
      previous.data.audit.unshift({id:crypto.randomUUID(),text:'Reception received handover for '+v.name,at,actor});
      return json(opsScopeWorkspace(await persist(env,previous,previous.data),user));
    }
    if(op==='response'&&request.method==='POST'){requireStaffRole(user,securityWorkflowsEnabled(env)?['admin','reception']:['admin','supervisor','security','reception','host']);const b=await inputJson(request,2000),previous=await load(env);checkedRevision(previous,b);const v=previous.data.visits.find(v=>v.id===visitPath[1]);if(v.status!=='Waiting'||!['Approved','Please wait','Unavailable','Declined'].includes(b.response))throw new ApiError(400,'Only waiting visits can receive a host response.');if(securityWorkflowsEnabled(env)&&!v.receptionHandover?.receivedAt)throw new ApiError(409,'Receive the handover before confirming the visit.');v.response=b.response;v.responseNote=optional(b.note,'Response note',300);v.responseAt=new Date().toISOString();if(securityWorkflowsEnabled(env)){v.receptionHandover={...v.receptionHandover,status:b.response==='Approved'?'Approved':b.response,confirmedAt:v.responseAt,confirmedBy:actor};}if(user.role!=='host')v.responseDuty=await opsDuty(env,user,opsLoc(v),b.gateId||v.gateId);previous.data.audit.unshift({id:crypto.randomUUID(),text:(securityWorkflowsEnabled(env)?'Reception confirmed visit instructions for ':'Host response recorded for ')+v.name,at:v.responseAt,actor});return json(opsScopeWorkspace(await persist(env,previous,previous.data),user));}}

   if(path.startsWith('/api/fleet'))return json(await opsFleetRoute(env,user,path,request.method,request.method==='GET'?null:await inputJson(request,100000),actor));
   if(path==='/api/workspace'&&request.method==='GET')return json(publicSnapshot(await load(env)));
   if(path==='/api/workspace'&&request.method==='PUT')return json(await updateWorkspace(env,await inputJson(request),user));
   if(path==='/api/visits'&&request.method==='POST'){const b=await inputJson(request,650000);if(b.documentType==='Approved exception')requireStaffRole(user,['admin','supervisor']);return json(await registerArrival(env,b,actor,ctx,user),201);}
   const checkout=path.match(/^\/api\/visits\/([^/]+)\/checkout$/);if(checkout&&request.method==='POST'){const v=(await load(env)).data.visits.find(v=>v.id===checkout[1]);await opsCheckoutHold(env,v);const b=await inputJson(request,80000);const duty=await opsDuty(env,user,opsLoc(v),visitCheckoutGate(v,b.gateId));return json(opsScopeWorkspace(await checkoutVisit(env,checkout[1],b,actor,duty),user));}
   const pass=path.match(/^\/api\/visits\/([^/]+)\/pass$/);if(pass&&request.method==='GET'){const v=(await load(env)).data.visits.find(v=>v.id===pass[1]);if(!v)throw new ApiError(404,'Visit not found.');return json(visitorPass(v,securityWorkflowsEnabled(env)));}
   if(path==='/api/sms/settings'&&request.method==='GET')return json(await publicSmsSettings(env));
   if(path==='/api/sms/settings'&&request.method==='POST')return json(await saveSmsSettings(env,await inputJson(request,5000),actor));
   if(path==='/api/sms'&&request.method==='GET'){const visibleSmsVisits=new Set(opsScopeWorkspace(await load(env),user).data.visits.map(v=>v.id));return json({messages:(await smsList(env)).filter(m=>opsAdmin(user)||visibleSmsVisits.has(m.visit_id))});}
   if(path==='/api/system-events'&&request.method==='GET'){const ids=new Set(opsScopeWorkspace(await load(env),user).data.visits.map(v=>v.id));return json((await env.DB.prepare('SELECT * FROM system_events ORDER BY occurred_at DESC LIMIT 50').all()).results.filter(e=>opsAdmin(user)||ids.has(e.visit_id)));}
   const send=path.match(/^\/api\/sms\/([^/]+)\/send$/);if(send&&request.method==='POST'){const sms=(await smsList(env)).find(m=>m.id===send[1]),visit=(await load(env)).data.visits.find(v=>v.id===sms?.visit_id);if(!visit)throw new ApiError(404,'Visit not found.');opsSite(user,opsLoc(visit));await sendSms(env,send[1]);await systemEvent(env,actor,'Requested SMS send',send[1]);const ids=new Set(opsScopeWorkspace(await load(env),user).data.visits.map(v=>v.id));return json({messages:(await smsList(env)).filter(m=>opsAdmin(user)||ids.has(m.visit_id))});}
   const identity=path.match(/^\/api\/visits\/([^/]+)\/identity$/);if(identity&&request.method==='POST'){const b=await inputJson(request,2000);const reason=required(b.reason,'Access reason',200);const snapshot=await load(env),v=snapshot.data.visits.find(x=>x.id===identity[1]);const person=b.participantId&&b.participantId!=='lead'?v?.companions?.find(p=>p.id===b.participantId):v;if(!person?.identityEnc)throw new ApiError(404,'No full document number is stored for this visit.');await systemEvent(env,actor,'Viewed full identification number ('+(b.participantId||'lead')+'): '+reason,v.id);return json({number:await unseal(env,person.identityEnc),documentType:person.documentType});}
   return json({error:'Not found'},404);
  }catch(error){return json({error:error instanceof ApiError?error.message:'Unable to complete this request. Please retry.'},error instanceof ApiError?error.status:500);}
 }
 if(url.pathname==='/favicon.ico')return new Response(null,{status:204});if(url.pathname!=='/')return new Response('Not found',{status:404,headers});return new Response(HTML,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'self' https://chatgpt.com; base-uri 'self'; form-action 'self'"}});
}};

