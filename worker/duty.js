// Unified duty management. Legacy gate shifts remain authoritative for gate access.
const dutyRoles=['security','reception','weighbridge'];
const dutyStore=s=>s.duty||{stationShifts:[],reports:[],handovers:[],seen:{},cancelled:[],enforcement:{reception:false,weighbridge:false}};
const dutyRoleName=r=>({security:'Security Officer',reception:'Reception Officer',weighbridge:'Weighbridge Supervisor'})[r]||r;
const dutyStationName=(s,a)=>a.role==='security'?(s.gates.find(g=>g.id===a.gateId)?.name||a.gateName||'Gate'):a.role==='reception'?'Reception':'Weighbridge';
const dutyOfficerIds=(s,shift)=>[...new Set(shift.guardIds.map(id=>s.guards.find(g=>g.id===id)?.userId).filter(Boolean))];
const dutyTime=Date.now;
const dutyOverlap=(a,start,end)=>!a.cancelledAt&&a.startsAt<end&&a.endsAt>start;
function dutyEntries(s,staff=[]){
 const d=dutyStore(s),byId=new Map(staff.map(u=>[u.id,u]));
 const result=[];
 for(const x of s.shifts){
  for(const gid of new Set([...x.guardIds,...x.attendance.map(a=>a.guardId),...d.cancelled.filter(c=>c.shiftId===x.id).map(c=>c.guardId)])){
   const g=s.guards.find(g=>g.id===gid),a=x.attendance.find(a=>a.guardId===gid),c=d.cancelled.find(c=>c.shiftId===x.id&&c.guardId===gid);
   if(!g)continue;
   const u=byId.get(g.userId);
   if(u?.role==='admin')continue; // Chief is oversight, not a rostered gate officer.
   result.push({id:x.id+':'+gid,shiftId:x.id,guardId:gid,userId:g.userId,name:a?.guardName||g.name,role:'security',locationId:x.locationId,gateId:x.gateId,type:x.type,startsAt:x.startsAt,endsAt:x.endsAt,createdAt:x.createdAt,assignedBy:x.createdBy,attendance:a||null,cancelledAt:c?.at||(!x.guardIds.includes(gid)?g.changedAt||x.createdAt:null),cancelReason:c?.reason||(!x.guardIds.includes(gid)?g.reason||'Removed from shift':''),available:g.status==='Active'&&s.companies.some(c=>c.id===g.companyId&&c.active&&c.startDate<=dateKE(x.startsAt)&&c.endDate>=dateKE(x.endsAt))&&s.locations.some(l=>l.id===x.locationId&&l.active)&&s.gates.some(g=>g.id===x.gateId&&g.active)&&(!u||u.status==='active'&&u.role==='security'&&(s.access.find(a=>a.userId===u.id)?.locationIds||['main']).includes(x.locationId)),coverRequired:!!x.coverRequired});
  }
 }
 for(const x of d.stationShifts){const u=byId.get(x.userId);result.push({...x,available:s.locations.some(l=>l.id===x.locationId&&l.active)&&(!u||u.status==='active'&&u.role===x.role&&(s.access.find(a=>a.userId===u.id)?.locationIds||['main']).includes(x.locationId))});}
 return result.map(x=>({...x,station:dutyStationName(s,x),location:s.locations.find(l=>l.id===x.locationId)?.name||x.locationId}));
}
function dutyStatus(a,at=dutyTime()){
 if(a.cancelledAt)return 'Cancelled';
 if(a.attendance?.outAt)return 'Completed';
 if(!a.available)return 'Access unavailable';
 if(a.attendance?.inAt)return at>=Date.parse(a.endsAt)?'Checkout overdue':at<Date.parse(a.startsAt)?'Reported early':'On duty';
 if(at>=Date.parse(a.endsAt))return 'Missed shift';
 if(at>=Date.parse(a.startsAt))return 'Not reported';
 return 'Scheduled';
}
function dutyMarker(a){return [a.startsAt,a.endsAt,a.locationId,a.gateId||'',a.cancelledAt||''].join('|');}
async function dutyStaff(env){return (await env.DB.prepare('SELECT id,email,name,role,status FROM staff_users').all()).results;}
function dutyCanSee(u,a){return opsAdmin(u)||a.userId===u.id;}
function dutyAllowedLocation(s,u,id){return s.locations.some(l=>l.id===id&&l.active)&&opsOwnSite(u,id);}
function dutyAssertStation(s,u,locationId){
 if(!['reception','weighbridge'].includes(u.role))return null;
 const x=dutyStore(s).stationShifts.find(a=>a.userId===u.id&&a.role===u.role&&a.locationId===locationId&&!a.cancelledAt&&a.attendance?.inAt&&!a.attendance.outAt&&Date.parse(a.startsAt)<=dutyTime()&&Date.parse(a.endsAt)>dutyTime());
 if(!x&&dutyStore(s).enforcement[u.role])throw new ApiError(403,'Report for duty at your assigned '+dutyRoleName(u.role)+' station before recording operations. Open My Duty.');
 return x?.id||null;
}
async function dutyRequireStation(env,u,locationId){if(securityWorkflowsEnabled(env)&&['reception','weighbridge'].includes(u.role))return dutyAssertStation((await opsLoad(env)).data,u,locationId);return null;}
function dutyCounts(s,w,a,officer,until){
 const from=a.attendance?.inAt||a.startsAt,end=until,within=v=>typeof v==='string'&&v>=from&&v<=end,loc=x=>opsLoc(x)===a.locationId;
 const visits=w.visits.filter(loc),moves=mvData(s),matches=e=>e.actorId===a.userId&&within(e.at);
 const metrics={incidents:s.incidents.filter(i=>loc(i)&&within(i.reportedAt)&&(i.duty?.actorId?i.duty.actorId===a.userId:i.by===officer?.email)).length};
 if(a.role==='security'){
  metrics.visitorArrivals=visits.filter(v=>v.registeredDuty?.actorId===a.userId&&v.gateId===a.gateId&&within(v.arrival)).length;
  metrics.peopleDeparted=visits.reduce((n,v)=>n+(v.rosterVersion===1?rosterMembers(v).filter(p=>p.departureDuty?.actorId===a.userId&&p.departureDuty?.gateId===a.gateId&&within(p.departure)).length:(v.departureDuty?.actorId===a.userId&&v.departureDuty?.gateId===a.gateId&&within(v.departure)?v.visitorCount||1:0)),0);
 }else if(a.role==='reception'){
  metrics.handoversReceived=visits.filter(v=>v.receptionHandover?.receivedBy===officer?.email&&within(v.receptionHandover?.receivedAt)).length;
  metrics.visitsAdmitted=visits.filter(v=>v.receptionHandover?.admittedBy===officer?.email&&within(v.receptionHandover?.admittedAt)).length;
 }
 for(const [key,rows] of Object.entries({rideRecords:moves.rides,truckRecords:moves.trucks,retainedRecords:moves.retained})){
  if(a.role==='weighbridge'&&key!=='truckRecords'||a.role==='reception'&&key!=='rideRecords')continue;
  metrics[key]=rows.filter(r=>loc(r)&&r.history?.some(matches)).length;
 }
 return metrics;
}
function dutyLegacyHandovers(s,all){
 return s.handovers.map(h=>{const shift=s.shifts.find(x=>x.id===h.shiftId),incoming=s.guards.find(g=>g.id===h.incomingGuardId),out=all.find(a=>a.shiftId===h.shiftId&&a.userId===h.byId);
  return {id:'legacy:'+h.id,legacy:true,fromId:out?.id||null,fromUserId:h.byId,fromName:out?.name||h.by,toUserId:incoming?.userId,toName:incoming?.name||'Former officer',locationId:h.locationId,station:s.gates.find(g=>g.id===shift?.gateId)?.name||'Gate',at:h.at,note:h.note,ackAt:h.ackAt,ackBy:h.ackBy,ackNote:h.ackNote,pendingSnapshot:{visits:h.visits?.length||0,vehiclesOutside:h.trips?.length||0,incidents:h.incidents?.length||0,deliveries:h.deliveries?.length||0}};
 });
}
function dutyHandoverSnapshot(s,w,a){
 const loc=r=>opsLoc(r)===a.locationId,m=mvData(s);
 const incidents=s.incidents.filter(r=>loc(r)&&r.status!=='Closed'&&(a.role==='security'?r.gateId===a.gateId:r.station===a.station)).length;
 if(a.role==='weighbridge')return {openTrucks:m.trucks.filter(r=>loc(r)&&mvOpen(r)).length,suspendedTrucks:m.trucks.filter(r=>loc(r)&&r.status==='Suspended').length,incidents};
 if(a.role==='reception')return {waitingVisits:w.visits.filter(r=>loc(r)&&r.status==='Waiting').length,insideVisits:w.visits.filter(r=>loc(r)&&r.status==='Inside').length,pendingRides:m.rides.filter(r=>loc(r)&&mvOpen(r)).length,incidents};
 return {openVisits:w.visits.filter(r=>loc(r)&&r.gateId===a.gateId&&['Waiting','Inside'].includes(r.status)).length,openRides:m.rides.filter(r=>loc(r)&&r.gateId===a.gateId&&mvOpen(r)).length,openTrucks:m.trucks.filter(r=>loc(r)&&r.gateId===a.gateId&&mvOpen(r)).length,retainedVehicles:m.retained.filter(r=>loc(r)&&r.gateId===a.gateId&&mvOpen(r)).length,incidents};
}
async function dutyView(env,u){
 const snap=await opsLoad(env),s=snap.data,d=dutyStore(s),staff=await dutyStaff(env),all=dutyEntries(s,staff),chief=opsAdmin(u),at=dutyTime();
 const entries=all.filter(a=>dutyCanSee(u,a)).map(a=>({...a,status:dutyStatus(a,at),seen:d.seen[a.id]===dutyMarker(a),report:d.reports.find(r=>r.assignmentId===a.id)?{id:d.reports.find(r=>r.assignmentId===a.id).id,reviewedAt:d.reports.find(r=>r.assignmentId===a.id).reviewedAt||null}:null}));
 // Only the person's own assignments, reports, handovers and incident history leave this endpoint for an officer.
 const handovers=[...d.handovers,...dutyLegacyHandovers(s,all)].filter(h=>chief||h.fromUserId===u.id||h.toUserId===u.id).sort((a,b)=>b.at.localeCompare(a.at));
 const reports=d.reports.filter(r=>chief||r.userId===u.id).map(r=>r.locationId==='main'&&r.location==='Main reception'?{...r,location:'Facility'}:r);
 const incidents=s.incidents.filter(i=>chief||(i.duty?.actorId?i.duty.actorId===u.id:i.by===u.email)).map(i=>({id:i.id,reference:i.reference,title:i.title,description:i.description,severity:i.severity,status:i.status,reportedAt:i.reportedAt,by:i.by,locationId:i.locationId,station:i.station||s.gates.find(g=>g.id===i.gateId)?.name||'Gate',updates:i.updates||[]}));
 const candidates=chief?[]:all.filter(x=>x.userId!==u.id&&x.role===u.role&&opsOwnSite(u,x.locationId)&&x.available&&!x.cancelledAt&&Date.parse(x.endsAt)>at&&entries.some(a=>a.role===x.role&&a.locationId===x.locationId&&a.gateId===x.gateId)).map(({id,name,role,locationId,gateId,station,startsAt,endsAt})=>({id,name,role,locationId,gateId,station,startsAt,endsAt}));
 const w=chief?(await load(env)).data:null,m=mvData(s);
 const pending=chief?{incidents:s.incidents.filter(i=>i.status!=='Closed').length,emergencies:s.incidents.filter(i=>i.status!=='Closed'&&i.severity==='Emergency').length,reception:w.visits.filter(v=>v.status==='Waiting').length,trucks:m.trucks.filter(r=>mvOpen(r)).length,suspended:m.trucks.filter(r=>r.status==='Suspended').length,retained:m.retained.filter(r=>mvOpen(r)).length}:null;
 return {revision:snap.revision,generatedAt:opsAt(),chief,entries,reports,handovers,incidents,candidates,enforcement:d.enforcement,pending,
  unread:chief?reports.filter(r=>!r.reviewedAt).length+incidents.filter(i=>i.status==='Open'&&i.severity==='Emergency').length:entries.filter(a=>!a.seen&&(Date.parse(a.endsAt)>at||a.cancelledAt)).length+handovers.filter(h=>h.toUserId===u.id&&!h.ackAt).length,
  locations:s.locations.filter(l=>opsOwnSite(u,l.id)&&l.active),gates:s.gates.filter(g=>opsOwnSite(u,g.locationId)&&g.active),
  staff:chief?staff.filter(x=>dutyRoles.includes(x.role)&&x.status==='active').map(x=>({...x,locationIds:s.access.find(a=>a.userId===x.id)?.locationIds||['main']})):[],
  guards:chief?s.guards.filter(g=>g.status==='Active').map(({id,userId,locationId,companyName})=>({id,userId,locationId,companyName})):[]};
}
async function dutyRoute(env,u,method,b){
 if(!securityWorkflowsEnabled(env))throw new ApiError(404,'Duty management is not enabled.');
 requireStaffRole(u,['admin',...dutyRoles]);
 if(method==='GET')return dutyView(env,u);
 if(method!=='POST')throw new ApiError(405,'Method not allowed.');
 const old=await opsLoad(env);opsVersion(old,b);const s=structuredClone(old.data),d=s.duty=dutyStore(s),at=opsAt(),staff=await dutyStaff(env),entries=dutyEntries(s,staff),chief=opsAdmin(u);
 const action=required(b.action,'Duty action',50),byId=id=>entries.find(a=>a.id===id),entry=()=>{const a=byId(b.id);if(!a||!dutyCanSee(u,a))throw new ApiError(404,'Assignment not found.');return a;};
 const manager=()=>{if(!chief)throw new ApiError(403,'Chief Security manages duty assignments.');};
 const own=a=>{if(a.userId!==u.id)throw new ApiError(403,'Only the assigned officer can perform this action.');};
 let locationId='main';
 if(action==='schedule'){
  manager();const officer=staff.find(x=>x.id===b.userId&&x.status==='active'&&dutyRoles.includes(x.role));
  if(!officer)throw new ApiError(400,'Select an active officer account.');
  locationId=required(b.locationId,'Location',100);if(!dutyAllowedLocation(s,u,locationId))throw new ApiError(400,'Select an active location.');
  if(!(s.access.find(a=>a.userId===officer.id)?.locationIds||['main']).includes(locationId))throw new ApiError(400,'Assign the officer location access first.');
  const startsAt=opsDate(b.startsAt,'start'),endsAt=opsDate(b.endsAt,'end'),type=opsEnum(b.type,['Day','Night','Custom'],'shift type');
  if(endsAt<=startsAt||Date.parse(endsAt)<=dutyTime()||Date.parse(endsAt)-Date.parse(startsAt)>86400000)throw new ApiError(400,'The shift must end in the future, after its start, and last no more than 24 hours.');
  if(entries.some(a=>a.userId===officer.id&&dutyOverlap(a,startsAt,endsAt)))throw new ApiError(409,'The officer already has an overlapping assignment.');
  if(officer.role==='security'){
   const guard=s.guards.find(g=>g.userId===officer.id&&g.locationId===locationId&&g.status==='Active');
   if(!guard)throw new ApiError(400,'Create an active guard profile and security company contract under Assignments first.');
   await opsCommand(env,u,'shift',{revision:old.revision,locationId,gateId:b.gateId,type,startsAt,endsAt,guardIds:[guard.id],supervisorId:guard.id});
   return dutyView(env,u);
  }
  d.stationShifts.push({id:crypto.randomUUID(),userId:officer.id,name:officer.name,role:officer.role,locationId,type,startsAt,endsAt,createdAt:at,assignedBy:u.email,attendance:null});
 }else if(action==='enforcement'){
  manager();const role=opsEnum(b.role,['reception','weighbridge'],'station role');
  if(typeof b.enabled!=='boolean')throw new ApiError(400,'Select whether duty is required.');
  if(b.enabled&&!entries.some(a=>a.role===role&&a.available&&!a.cancelledAt&&Date.parse(a.endsAt)>dutyTime()))throw new ApiError(400,'Schedule at least one active officer before requiring station duty.');
  d.enforcement[role]=b.enabled;
 }else if(action==='cancel'){
  manager();const a=entry();locationId=a.locationId;
  if(a.cancelledAt||a.attendance?.inAt||Date.parse(a.startsAt)<=dutyTime())throw new ApiError(409,'Only an upcoming assignment that has not started can be cancelled.');
  const reason=required(b.reason,'Cancellation reason',500);
  if(a.role==='security'){const sh=s.shifts.find(x=>x.id===a.shiftId);d.cancelled.push({shiftId:sh.id,guardId:a.guardId,at,reason});sh.guardIds=sh.guardIds.filter(id=>id!==a.guardId);if(sh.supervisorId===a.guardId)sh.supervisorId=sh.guardIds[0]||null;}
  else Object.assign(d.stationShifts.find(x=>x.id===a.id),{cancelledAt:at,cancelReason:reason});
 }else if(action==='seen'){
  const a=entry();own(a);locationId=a.locationId;d.seen[a.id]=dutyMarker(a);
 }else if(action==='in'||action==='out'){
  const a=entry();own(a);locationId=a.locationId;
  if(a.cancelledAt||(!a.available||u.role!==a.role)&&action==='in')throw new ApiError(403,'This assignment is no longer available.');
  if(action==='in'&&!dutyAllowedLocation(s,u,a.locationId))throw new ApiError(403,'Your assignment location is no longer available.');
  if(a.role==='security'){
   if(action==='in'&&entries.some(x=>x.userId===u.id&&x.id!==a.id&&x.attendance?.inAt&&!x.attendance.outAt))throw new ApiError(409,'Check out of your previous shift first.');
   await opsCommand(env,u,'attendance',{revision:old.revision,id:a.shiftId,guardId:a.guardId,action});
   return dutyView(env,u);
  }
  const shift=d.stationShifts.find(x=>x.id===a.id);
  if(action==='in'){if(shift.attendance?.inAt||entries.some(x=>x.userId===u.id&&x.attendance?.inAt&&!x.attendance.outAt))throw new ApiError(409,'Already checked in. Check out of your earlier shift first.');
   if(dutyTime()<Date.parse(a.startsAt)-1800000||dutyTime()>=Date.parse(a.endsAt))throw new ApiError(400,'Check-in opens 30 minutes before the shift and closes at shift end.');
   shift.attendance={inAt:at,inBy:u.email,late:dutyTime()>Date.parse(a.startsAt)+900000};d.seen[a.id]=dutyMarker(a);
  }else{if(!shift.attendance?.inAt||shift.attendance.outAt)throw new ApiError(409,'Not currently checked in.');Object.assign(shift.attendance,{outAt:at,outBy:u.email});}
 }else if(action==='report'){
  const a=entry();own(a);locationId=a.locationId;
  if(!a.attendance?.outAt)throw new ApiError(409,'Check out before submitting your final shift report.');
  if(d.reports.some(r=>r.assignmentId===a.id))throw new ApiError(409,'A final report has already been submitted for this assignment.');
  const officer=staff.find(x=>x.id===u.id);
  d.reports.unshift({id:crypto.randomUUID(),assignmentId:a.id,userId:u.id,name:a.name,role:a.role,station:a.station,location:a.location,locationId:a.locationId,startsAt:a.startsAt,endsAt:a.endsAt,attendance:a.attendance,submittedAt:at,summary:required(b.summary,'Shift summary',4000),issues:required(b.issues,'Incidents and exceptions (enter None if none)',2000),pending:required(b.pending,'Pending items (enter None if none)',2000),metrics:dutyCounts(s,(await load(env)).data,a,officer,a.attendance.outAt)});
 }else if(action==='review'){
  manager();const r=d.reports.find(r=>r.id===b.id);if(!r)throw new ApiError(404,'Report not found.');if(r.reviewedAt)throw new ApiError(409,'Report already acknowledged.');
  locationId=r.locationId;Object.assign(r,{reviewedAt:at,reviewedBy:u.email,reviewNote:required(b.note,'Review remarks',2000)});
 }else if(action==='handover'){
  const a=entry();own(a);locationId=a.locationId;
  if(!a.attendance?.inAt)throw new ApiError(409,'Attendance is required for a handover.');
  const next=byId(b.toId);
  if(!next||!next.available||next.cancelledAt||next.userId===u.id||next.role!==a.role||next.locationId!==a.locationId||next.gateId!==a.gateId||Date.parse(next.endsAt)<=dutyTime()||next.startsAt<a.startsAt)throw new ApiError(400,'Select a currently assigned or upcoming officer at the same station.');
  if(d.handovers.some(h=>h.fromId===a.id&&h.toId===next.id))throw new ApiError(409,'Handover already submitted.');
  d.handovers.unshift({id:crypto.randomUUID(),fromId:a.id,toId:next.id,fromUserId:u.id,toUserId:next.userId,fromName:a.name,toName:next.name,locationId,station:a.station,at,note:required(b.note,'Handover instructions and outstanding items',3000),pendingSnapshot:dutyHandoverSnapshot(s,(await load(env)).data,a)});
 }else if(action==='ack'){
  if(typeof b.id==='string'&&b.id.startsWith('legacy:')){
   const h=dutyLegacyHandovers(s,entries).find(x=>x.id===b.id&&x.toUserId===u.id);
   if(!h)throw new ApiError(404,'Handover not found.');
   if(!entries.some(a=>a.userId===u.id&&a.role==='security'&&a.locationId===h.locationId&&a.station===h.station&&a.attendance?.inAt&&!a.attendance.outAt&&!a.cancelledAt))throw new ApiError(409,'Report for the incoming shift before acknowledging the handover.');
   await opsCommand(env,u,'handover-ack',{revision:old.revision,id:b.id.slice(7),note:b.note});return dutyView(env,u);
  }
  const h=d.handovers.find(h=>h.id===b.id&&h.toUserId===u.id);if(!h)throw new ApiError(404,'Handover not found.');
  const a=byId(h.toId);if(!a||a.cancelledAt||!a.attendance?.inAt||a.attendance.outAt||a.role!==u.role||h.ackAt)throw new ApiError(409,'Report for the incoming shift before acknowledging the handover.');
  locationId=h.locationId;Object.assign(h,{ackAt:at,ackBy:u.email,ackNote:required(b.note,'Acknowledgement remarks',2000)});
 }else if(action==='end'){
  manager();const a=entry();locationId=a.locationId;
  if(!a.attendance?.inAt||a.attendance.outAt)throw new ApiError(409,'Only a checked-in officer can be signed out.');
  const reason=required(b.reason,'Reason for Chief checkout',500);
  const attendance=a.role==='security'?s.shifts.find(x=>x.id===a.shiftId).attendance.find(x=>x.guardId===a.guardId):d.stationShifts.find(x=>x.id===a.id).attendance;
  Object.assign(attendance,{outAt:at,outBy:u.email,chiefCheckoutReason:reason});
 }else if(action==='incident-update'){
  manager();await opsCommand(env,u,'incident-update',{revision:old.revision,id:b.id,status:b.status,note:b.note,operationsReference:b.operationsReference});return dutyView(env,u);
 }else if(action==='incident'){
  if(chief)throw new ApiError(403,'Chief Security reports incidents through Security desk.');
  locationId=required(b.locationId,'Location',100);if(!dutyAllowedLocation(s,u,locationId))throw new ApiError(403,'Location outside your assignment.');
  const a=entries.find(a=>a.userId===u.id&&a.role===u.role&&a.locationId===locationId&&dutyStatus(a)==='On duty');
  const gateId=u.role==='security'?(a?.gateId||b.gateId):null;
  if(u.role==='security'&&!s.gates.some(g=>g.id===gateId&&g.locationId===locationId&&g.active))throw new ApiError(400,'Select an active gate.');
  const id=crypto.randomUUID();s.incidents.unshift({id,reference:'INC-'+id.slice(0,8).toUpperCase(),locationId,gateId,station:a?.station||(u.role==='security'?s.gates.find(g=>g.id===gateId)?.name:(u.role==='reception'?'Reception':'Weighbridge')),title:required(b.title,'Incident title',150),description:required(b.description,'Description',3000),severity:opsEnum(b.severity,['Routine','Urgent','Emergency'],'severity'),status:'Open',reportedAt:at,by:u.email,duty:{actorId:u.id,actor:u.email,shiftId:a?.shiftId||a?.id||null,locationId,gateId},updates:[]});
 }else throw new ApiError(404,'Duty action not found.');
 opsAudit(s,u,'Duty '+action,locationId);await opsSave(env,old,s);return dutyView(env,u);
}
