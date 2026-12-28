// Operational registers, enabled explicitly for real accounts or isolated demo. Share the security snapshot revision so holds,
// acknowledgements and exits cannot be overwritten by stale devices.
const mvRoles=['admin','security','reception','weighbridge'];
const mvTypes=['rides','trucks','retained','recurring'];
const mvEmpty=()=>({rides:[],trucks:[],retained:[],recurring:[]});
const mvData=s=>s.movement||mvEmpty();
const mvOpen=r=>!['Completed','Cancelled','Departed','Collected'].includes(r.status);
const mvVehicleOpen=r=>mvOpen(r)&&!!r.plate;
const mvPlate=v=>{const p=required(v,'Number plate',20).toUpperCase();if(!/^[A-Z0-9 -]{3,20}$/.test(p)||plateKey(p).length<3)throw new ApiError(400,'Enter a valid number plate.');return p;};
const mvGateRoles=['admin','security'];
const mvWeighRoles=['admin','weighbridge'];
const mvConfirmRoles=['admin','security','reception'];
const mvVisible=(u,type)=>u.role==='admin'||u.role==='security'||u.role==='reception'&&['rides','recurring'].includes(type)||u.role==='weighbridge'&&type==='trucks';
function mvState(row,allowed){if(!allowed.includes(row.status))throw new ApiError(409,'This action is not allowed while the record is '+row.status+'.');}
function mvEvent(row,u,action,note='',at=opsAt()){
 (row.history||=[]).push({at,by:u.email,actorId:u.id,role:u.role,action,note});
 row.updatedAt=at;
}
function mvGet(m,type,id,u){if(!mvVisible(u,type))throw new ApiError(403,'Your role does not have access to this register.');const r=m[type].find(x=>x.id===id);if(!r)throw new ApiError(404,'Movement record not found.');opsSite(u,r.locationId);return r;}
function mvPublic(value){return JSON.parse(JSON.stringify(value,(key,v)=>['identityEnc','identityHash','documentNumber','salt','password_hash'].includes(key)?undefined:v));}
function mvProfileStatus(profile,today=dateKE(new Date())){return profile.status==='Suspended'?'Suspended':today<profile.validFrom?'Not yet active':today>profile.validUntil?'Expired':'Active';}
function mvSnapshot(snap,u,workspace){
 const m=mvData(snap.data),data=mvEmpty();
 for(const type of mvTypes)if(mvVisible(u,type))data[type]=m[type].filter(r=>opsOwnSite(u,r.locationId)&&!(type==='recurring'&&u.role==='reception'&&r.route==='Weighbridge')).map(r=>{
  const x=mvPublic(r);
  if(type==='recurring'){x.accessStatus=mvProfileStatus(r);x.visits=(r.route||'Reception')==='Reception'?workspace.visits.filter(v=>v.recurringId===r.id&&opsOwnSite(u,opsLoc(v))).map(v=>({id:v.id,reference:v.reference,arrival:v.arrival,status:v.status,gateId:v.gateId,departure:v.departure})):r.route==='Weighbridge'&&u.role!=='reception'?m.trucks.filter(v=>v.recurringId===r.id&&opsOwnSite(u,v.locationId)).map(v=>({id:v.id,reference:v.reference,arrival:v.createdAt,status:v.status,gateId:v.gateId,departure:v.departedAt})):r.route==='Ride-hailing'?m.rides.filter(v=>v.recurringId===r.id&&opsOwnSite(u,v.locationId)).map(v=>({id:v.id,reference:v.reference,arrival:v.createdAt,status:v.status,gateId:v.gateId,departure:v.completedAt})):[];}
  return x;
 });
 const sites=snap.data.locations.filter(l=>opsOwnSite(u,l.id)),gates=snap.data.gates.filter(g=>sites.some(l=>l.id===g.locationId));
 return {revision:snap.revision,data,locations:sites,gates};
}
async function mvRead(env,u){return mvSnapshot(await opsLoad(env),u,(await load(env)).data);}
function mvNumber(v,label,max=1e9,optionalValue=false){if(optionalValue&&(v===null||v===undefined||v===''))return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)throw new ApiError(400,'Enter a valid '+label+'.');return v;}
async function mvIdentity(env,b,label='Driver'){
 const name=required(b.name,label+' name',100),documentType=opsEnum(b.documentType,['National ID','Passport','Other document'],label+' identification type');
 const documentNumber=required(b.documentNumber,label+' document number',30).toUpperCase();
 if(!(documentType==='National ID'?/^\d{5,16}$/:/^[A-Z0-9-]{4,30}$/).test(documentNumber))throw new ApiError(400,'Invalid '+label.toLowerCase()+' identification format.');
 if(b.identityChecked!==true||b.noticeGiven!==true)throw new ApiError(400,'Confirm physical document inspection and identification notice.');
 const documentExpiry=optional(b.documentExpiry,'Document expiry',10);if(documentExpiry&&(opsDay(documentExpiry,'document expiry')<dateKE(new Date())))throw new ApiError(400,'Identification document is expired.');
 const phone=optional(b.phone,label+' contact',25);if(phone&&!normalizedPhone(phone))throw new ApiError(400,'Enter a valid contact number.');
 return {name,documentType,identityMasked:masked(documentNumber),identityEnc:await seal(env,documentNumber),identityHash:await opsIdentityHash(env,documentType,documentNumber),documentExpiry,phone:phone?normalizedPhone(phone):''};
}
async function mvCheckIdentity(env,u,r,locationId,action,b,plate=''){
 if(r.documentExpiry&&r.documentExpiry<dateKE(new Date()))throw new ApiError(400,'An identification document has expired.');
 return opsDecision(env,u,{name:r.name,plate,documentType:r.documentType,documentNumber:r.identityEnc?await unseal(env,r.identityEnc):'',locationId},action,b);
}
async function mvCheckGroup(env,u,record,action,b){
 const alerts=await mvCheckIdentity(env,u,record.driver,record.locationId,action,b,record.plate);
 for(const p of record.companions||[])alerts.push(...await mvCheckIdentity(env,u,p,record.locationId,action,b));
 if(record.trailerPlate)alerts.push(...await opsDecision(env,u,{plate:record.trailerPlate,locationId:record.locationId},action,b));
 return alerts;
}
async function mvRecurringVerify(env,u,id,subject,locationId,purpose,hostId=null,route='Reception',destination=''){
 const profile=(mvData((await opsLoad(env)).data)).recurring.find(r=>r.id===id);
 if(!profile)throw new ApiError(404,'Recurring profile not found.');
 opsSite(u,locationId);if(profile.locationId!==locationId||mvProfileStatus(profile)!=='Active')throw new ApiError(403,'Recurring visitor authorization is inactive or outside its assigned location.');
 if(profile.purpose!==purpose||(profile.route||'Reception')!==route||(route==='Reception'?profile.hostId!==hostId:profile.destination!==destination))throw new ApiError(403,'This purpose or destination is not authorized by the recurring profile.');
 if(profile.identityHash!==subject.identityHash||profile.name.toLowerCase()!==subject.name.toLowerCase())throw new ApiError(403,'Identification or name does not match this recurring profile.');
 return profile;
}
async function mvCheckRecurringVisit(env,u,input,name,documentType,documentNumber,locationId,purpose,hostId,visits){
 if(!input.recurringId)return;
 if(!securityWorkflowsEnabled(env)||!documentNumber)throw new ApiError(400,'A recurring profile requires current identification.');
 const subject={name,identityHash:await opsIdentityHash(env,documentType,documentNumber)};
 const profile=await mvRecurringVerify(env,u,input.recurringId,subject,locationId,purpose,hostId);
 if(visits.some(v=>v.recurringId===profile.id&&['Waiting','Inside'].includes(v.status)))throw new ApiError(409,'This profile already has an open visit.');
}
async function mvPlateAvailable(env,plate,opts={}){
 if(!plate||!securityWorkflowsEnabled(env))return;
 const key=plateKey(plate),m=mvData((await opsLoad(env)).data);
 if(m.retained.some(r=>mvOpen(r)&&plateKey(r.plate)===key&&r.id!==opts.retainedId))throw new ApiError(409,'Vehicle is retained on the premises. Use its authorized collection process.');
 if([...m.trucks,...m.rides].some(r=>mvVehicleOpen(r)&&r.id!==opts.movementId&&[r.plate,r.trailerPlate].filter(Boolean).some(p=>plateKey(p)===key)))throw new ApiError(409,'Vehicle already has an open truck or ride-hailing movement.');
 if(opts.checkVisits&&(await load(env)).data.visits.some(v=>v.plate&&plateKey(v.plate)===key&&['Waiting','Inside'].includes(v.status)&&v.id!==opts.visitId))throw new ApiError(409,'Vehicle already has an open visitor record.');
 if(opts.checkFleet&&(await fleetLoad(env)).data.vehicles.some(v=>v.plateKey===key))throw new ApiError(409,'This is a company vehicle. Use Company vehicles.');
}
function mvHeld(m,r){return m.retained.find(x=>mvOpen(x)&&[r.plate,r.trailerPlate].filter(Boolean).some(p=>plateKey(p)===plateKey(x.plate)));}
function mvRequireGate(b){if(!b.gateId)throw new ApiError(400,'Select the actual gate.');return b.gateId;}
function mvWeight(row,field,b){row[field]=mvNumber(b.kg,'weight in kilograms',200000);if(row[field]<=0)throw new ApiError(400,'Weight must be greater than zero.');}
async function mvWrite(env,u,b){
 const old=await opsLoad(env);opsVersion(old,b);const s=structuredClone(old.data),m=s.movement=mvData(s),at=opsAt(),type=opsEnum(b.type,mvTypes,'register'),action=required(b.action,'Action',50);
 if(!mvVisible(u,type))throw new ApiError(403,'Your role does not have access to this register.');
 let row,extra=[],stationShiftId=null;
 const loc=()=>{const id=required(b.locationId,'Location',100);opsSite(u,id);if(!s.locations.some(l=>l.id===id&&l.active))throw new ApiError(400,'Select an active location.');return id;};
 const create=()=>{const locationId=loc(),id=crypto.randomUUID();return {id,reference:({rides:'RH',trucks:'WB',retained:'RV',recurring:'RC'})[type]+'-'+id.slice(0,8).toUpperCase(),locationId,createdAt:at,createdBy:u.email,history:[],photos:[]};};
 const note=(label='Remarks')=>required(b.note,label,500);
 const gate=async r=>opsDuty(env,u,r.locationId,mvRequireGate(b));
 const chief=()=>requireStaffRole(u,['admin']);
 const guard=()=>requireStaffRole(u,mvGateRoles);
 const weigh=()=>requireStaffRole(u,mvWeighRoles);
 const source=(r)=>r.sourceType==='trucks'?m.trucks.find(x=>x.id===r.sourceId):r.sourceType==='rides'?m.rides.find(x=>x.id===r.sourceId):null;
 if(action==='register'){
  if(b.id)throw new ApiError(400,'New records receive a generated reference.');
  row=create();stationShiftId=dutyAssertStation(s,u,row.locationId);
  if(type==='recurring'){
   chief();const person=await mvIdentity(env,b,'Recurring visitor');
   const category=opsEnum(b.category,['Recurring visitor','Regular supplier','Permanent contractor','Authorized service provider','Regular driver','Pre-authorized visitor'],'visitor category');
   const purpose=required(b.purpose,'Approved purpose',500),validFrom=opsDay(b.validFrom,'valid from'),validUntil=opsDay(b.validUntil,'valid until');
   if(validUntil<validFrom||validUntil<dateKE(new Date()))throw new ApiError(400,'Authorization dates must be ordered and not expired.');
   const route=opsEnum(b.route||'Reception',['Reception','Weighbridge','Ride-hailing'],'authorized station'),w=(await load(env)).data,host=route==='Reception'?w.people.find(p=>p.id===b.hostId&&p.active):null,room=host&&w.rooms.find(r=>r.id===host.room);
   if(route==='Reception'&&(!host||!room||opsLoc(room)!==row.locationId))throw new ApiError(400,'Select an active destination contact at this location.');
   const destination=route==='Reception'?host.name+' · Room '+room.name:required(b.destination,'Authorized receiving point / destination',150);
   if(m.recurring.some(p=>p.identityHash===person.identityHash&&p.locationId===row.locationId&&p.status==='Active'&&p.validUntil>=validFrom&&p.validFrom<=validUntil))throw new ApiError(409,'An active profile already exists for this identity at this location.');
   await mvCheckIdentity(env,u,person,row.locationId,'Recurring profile screening',b);
   delete person.identityEnc;Object.assign(row,person,{category,purpose,route,destination,hostId:host?.id||null,hostName:host?.name||null,roomName:room?.name||null,validFrom,validUntil,status:'Active',authorization:required(b.authorization,'Authorization reference',150)});
  }else if(type==='retained'){
   guard();row.entryDuty=await gate(row);row.gateId=row.entryDuty.gateId;row.plate=mvPlate(b.plate);
   if(m.retained.some(r=>mvOpen(r)&&plateKey(r.plate)===plateKey(row.plate)))throw new ApiError(409,'This vehicle is already retained.');
   const sourceType=opsEnum(b.sourceType,['standalone','visits','rides','trucks'],'original record type');
   let origin=null;
   if(sourceType==='visits')origin=(await load(env)).data.visits.find(v=>v.id===b.sourceId&&['Inside','Departed'].includes(v.status));
   if(sourceType==='rides')origin=m.rides.find(v=>v.id===b.sourceId&&v.status==='Active'&&v.inside);
   if(sourceType==='trucks')origin=m.trucks.find(v=>v.id===b.sourceId&&mvOpen(v));
   if(sourceType!=='standalone'){
    if(!origin||opsLoc(origin)!==row.locationId||plateKey(origin.plate||'')!==plateKey(row.plate))throw new ApiError(400,'Select the original on-site record for this number plate.');
    await mvPlateAvailable(env,row.plate,{movementId:sourceType==='trucks'||sourceType==='rides'?origin.id:undefined,visitId:sourceType==='visits'?origin.id:undefined,checkVisits:true,checkFleet:true});
   }else await mvPlateAvailable(env,row.plate,{checkVisits:true,checkFleet:true});
   const occupantsLeft=b.occupantsLeft===true;
   if(['rides','trucks'].includes(sourceType)&&!occupantsLeft)throw new ApiError(400,'Confirm original movement occupants have left or have separately recorded visits before retaining the vehicle.');
   Object.assign(row,{sourceType,sourceId:origin?.id||null,sourceReference:origin?.reference||null,owner:required(b.owner,'Owner / responsible person',100),ownerContact:optional(b.ownerContact,'Owner contact',100),vehicleType:opsEnum(b.vehicleType,['Car','Truck','Motorbike','Bicycle','Other vehicle'],'vehicle type'),reason:opsEnum(b.reason,['Breakdown','Owner travelling','Driver unavailable','Overnight parking','Awaiting delivery or collection','Investigation','Accident or damage','Awaiting repair or towing','Other'],'retention reason'),remarks:note('Reason / circumstances'),parking:required(b.parking,'Parking / custody location',150),condition:required(b.condition,'Vehicle condition',500),status:'Retained',occupantsLeft});
   if(origin&&['rides','trucks'].includes(sourceType)){origin.occupantsLeftAt=at;origin.retentionId=row.id;mvEvent(origin,u,'Occupants left; vehicle retained',row.reference,at);}
  }else{
   guard();row.entryDuty=await gate(row);row.gateId=row.entryDuty.gateId;row.plate=mvPlate(b.plate);
   await mvPlateAvailable(env,row.plate,{checkVisits:true,checkFleet:true});
   const driver=await mvIdentity(env,b,'Driver'),companions=await prepareRoster(env,{...b,visitorCount:b.visitorCount},u);
   Object.assign(row,{driver,companions,visitorCount:companions.length+1,purpose:required(b.purpose,'Purpose / reason',500)});
   if(type==='rides'){
    const provider=opsEnum(b.provider,['Uber','Bolt','Little Cab','Other'],'ride-hailing provider'),booking=opsEnum(b.booking,['Personal','Institutional','Delivery / collection','Emergency'],'booking category'),movement=opsEnum(b.movement,['Drop-off','Pickup','Waiting','Pickup and drop-off'],'movement type'),passengerType=opsEnum(b.passengerType,['Staff','Visitor','Executive','Contractor','Institutional guest','No passenger'],'passenger category');
    Object.assign(row,{provider:provider==='Other'?required(b.otherProvider,'Provider name',80):provider,booking,movement,passengerType,passenger:required(b.passenger,'Passenger / recipient / requester',150),rideRef:optional(b.rideRef,'Booking reference',100),entryMode:opsEnum(b.entryMode,['Outside only','Enter premises'],'gate access'),pickup:required(b.pickup,'Pickup location',150),destination:required(b.destination,'Destination',150),status:'Awaiting confirmation',inside:false});
    if(booking==='Institutional')Object.assign(row,{department:required(b.department,'Department / office',100),requestedBy:required(b.requestedBy,'Requested by',100),authorizedBy:required(b.authorizedBy,'Financial / travel authority',100),payment:opsEnum(b.payment,['Institution','Staff reimbursement','Guest','Other'],'payment responsibility'),estimatedFare:mvNumber(b.estimatedFare,'estimated fare',1e7,true),expectedReturn:optional(b.expectedReturn,'Expected return',100)});
    if(booking==='Delivery / collection')row.cargo=required(b.cargo,'Goods or document description',500);
   }else{
    const trailerPlate=b.trailerPlate?mvPlate(b.trailerPlate):'';if(trailerPlate&&plateKey(trailerPlate)===plateKey(row.plate))throw new ApiError(400,'Truck and trailer must have different plates.');if(trailerPlate)await mvPlateAvailable(env,trailerPlate,{checkVisits:true,checkFleet:true});
    Object.assign(row,{trailerPlate,company:required(b.company,'Transport company',150),movement:opsEnum(b.movement,['Delivery','Collection','Dispatch','Internal movement'],'truck purpose'),cargo:required(b.cargo,'Cargo / goods',500),documentRef:required(b.documentRef,'Delivery note / dispatch reference',100),recipient:required(b.recipient,'Receiving office / contact',150),loadIn:opsEnum(b.loadIn,['Loaded','Empty'],'incoming load'),declaredQuantity:mvNumber(b.declaredQuantity,'declared quantity',1e9),quantityUnit:required(b.quantityUnit,'Quantity unit',30),status:'Awaiting weighbridge',inside:true});
   }
   if(b.recurringId){const profile=await mvRecurringVerify(env,u,b.recurringId,driver,row.locationId,row.purpose,null,type==='trucks'?'Weighbridge':'Ride-hailing',type==='trucks'?row.recipient:row.destination);if([...m.trucks,...m.rides].some(r=>r.recurringId===profile.id&&mvOpen(r)))throw new ApiError(409,'This recurring driver already has an open movement.');row.recurringId=profile.id;}
   row.restrictionAlerts=await mvCheckGroup(env,u,row,'Movement registration: '+type,b);
  }
  mvEvent(row,u,'Registered',type==='trucks'?'Handed directly to weighbridge':type==='rides'?'Awaiting ride confirmation':'',at);m[type].unshift(row);
 }else{
  row=mvGet(m,type,required(b.id,'Record reference',100),u);stationShiftId=dutyAssertStation(s,u,row.locationId);
  if(type==='recurring'){
   chief();
   if(action==='suspend'){mvState(row,['Active']);row.status='Suspended';mvEvent(row,u,'Suspended',note('Suspension reason'),at);}
   else if(action==='reinstate'){mvState(row,['Suspended']);if(row.validUntil<dateKE(new Date()))throw new ApiError(409,'Renew the authorization before reinstating.');if(m.recurring.some(p=>p.id!==row.id&&p.locationId===row.locationId&&p.identityHash===row.identityHash&&p.status==='Active'&&p.validUntil>=row.validFrom&&p.validFrom<=row.validUntil))throw new ApiError(409,'Another overlapping profile is already active.');row.status='Active';mvEvent(row,u,'Reinstated',note('Reinstatement reason'),at);}
   else if(action==='renew'){const end=opsDay(b.validUntil,'valid until');if(end<dateKE(new Date())||end<row.validFrom)throw new ApiError(400,'Enter a future authorization expiry.');if(row.status==='Active'&&m.recurring.some(p=>p.id!==row.id&&p.locationId===row.locationId&&p.identityHash===row.identityHash&&p.status==='Active'&&p.validUntil>=row.validFrom&&p.validFrom<=end))throw new ApiError(409,'Renewal overlaps another active profile.');row.validUntil=end;row.authorization=required(b.authorization,'Renewal authorization',150);mvEvent(row,u,'Renewed',note('Renewal reason'),at);}
   else throw new ApiError(404,'Recurring action not found.');
  }else if(action==='photo'){
   if(type==='rides'||type==='retained')guard();else requireStaffRole(u,['admin','security','weighbridge']);
   mvEvent(row,u,'Photo recorded','Photo evidence',at);
  }else if(type==='rides'){
   if(action==='confirm'){
    requireStaffRole(u,mvConfirmRoles);mvState(row,['Awaiting confirmation']);const confirmed=opsEnum(b.decision,['Confirmed','Declined'],'confirmation decision');if(b.visitId){const v=(await load(env)).data.visits.find(v=>v.id===b.visitId&&opsLoc(v)===row.locationId&&['Waiting','Inside'].includes(v.status));if(!v)throw new ApiError(400,'Select an active visitor record at this location.');row.visitId=v.id;row.visitReference=v.reference||v.id;}row.confirmation={decision:confirmed,at,by:u.email,method:required(b.method,'Confirmation method / contact',150),note:note('Confirmation details')};row.status=confirmed==='Confirmed'?'Confirmed':'Cancelled';if(confirmed==='Declined')row.completedAt=at;mvEvent(row,u,confirmed,row.confirmation.note,at);
   }else if(action==='enter'){
    guard();mvState(row,['Confirmed']);if(mvHeld(m,row))throw new ApiError(409,'Retained vehicle cannot start a ride.');row.accessDuty=await gate(row);await mvCheckGroup(env,u,row,'Ride gate authorization',b);row.inside=row.entryMode==='Enter premises';if(row.recurringId)await mvRecurringVerify(env,u,row.recurringId,row.driver,row.locationId,row.purpose,null,'Ride-hailing',row.destination);row.status='Active';row.activeAt=at;mvEvent(row,u,row.inside?'Entered premises':'Outside-only movement confirmed','',at);
   }else if(action==='complete'){
    guard();mvState(row,['Active']);if(mvHeld(m,row))throw new ApiError(409,'Complete the retained vehicle collection instead.');row.exitDuty=await gate(row);await mvCheckGroup(env,u,row,'Ride completion / exit',b);row.outcome=opsEnum(b.outcome,['Completed','Passenger absent','Cancelled','Rejected'],'ride outcome');row.actualFare=mvNumber(b.actualFare,'actual fare',1e7,true);row.receiptRef=optional(b.receiptRef,'Receipt reference',100);row.completedAt=at;row.inside=false;row.status=row.outcome==='Completed'?'Completed':'Cancelled';mvEvent(row,u,row.outcome,note('Outcome remarks'),at);
   }else if(action==='cancel'){
    requireStaffRole(u,mvConfirmRoles);mvState(row,['Awaiting confirmation','Confirmed']);row.status='Cancelled';row.outcome='Cancelled';row.completedAt=at;mvEvent(row,u,'Cancelled',note('Cancellation reason'),at);
   }else throw new ApiError(404,'Ride action not found.');
  }else if(type==='trucks'){
   if(action==='receive'){weigh();mvState(row,['Awaiting weighbridge']);row.status='Received';row.receivedAt=at;row.receivedBy=u.email;mvEvent(row,u,'Weighbridge received',note('Receipt remarks'),at);}
   else if(action==='weigh_in'){weigh();mvState(row,['Received']);mvWeight(row,'weightIn',b);row.weighedInAt=at;row.status='Weighed in';mvEvent(row,u,'Weighed in',row.weightIn+' kg',at);}
   else if(action==='inspect'){weigh();mvState(row,['Weighed in']);row.inspection=opsEnum(b.decision,['Accepted','Rejected'],'inspection result');row.inspectionNote=note('Inspection remarks');row.status=row.inspection==='Accepted'?'Awaiting loading / offloading':'Rejected delivery';mvEvent(row,u,row.inspection,row.inspectionNote,at);}
   else if(action==='start_handling'){weigh();mvState(row,['Awaiting loading / offloading']);row.handlingAt=at;row.status='Handling cargo';mvEvent(row,u,'Loading / offloading started',note('Handling location / instructions'),at);}
   else if(action==='service'){weigh();mvState(row,['Handling cargo']);row.service=opsEnum(b.service,['Offloaded','Loaded','Internal transfer complete'],'cargo handling result');row.actualQuantity=mvNumber(b.actualQuantity,'actual cargo quantity',1e9);row.quantityDiscrepancy=row.actualQuantity-row.declaredQuantity;row.cargoResult=note('Quantity, handover and discrepancy remarks');row.status='Cargo handled';mvEvent(row,u,row.service,row.cargoResult,at);}
   else if(action==='weigh_out'){weigh();mvState(row,['Cargo handled','Rejected delivery']);mvWeight(row,'weightOut',b);row.loadOut=opsEnum(b.loadOut,['Loaded','Empty'],'outgoing load');row.grossWeight=Math.max(row.weightIn,row.weightOut);row.tareWeight=Math.min(row.weightIn,row.weightOut);row.netWeight=row.grossWeight-row.tareWeight;row.weightNote=note('Weigh-out / discrepancy remarks');row.weightBasis=row.loadIn!==row.loadOut?'Loaded / empty measured':'Two readings; difference only';if(row.loadIn===row.loadOut){row.grossWeight=null;row.tareWeight=null;row.netWeight=null;row.weightDifference=Math.abs(row.weightIn-row.weightOut);}else if((row.loadIn==='Loaded'&&row.weightIn<row.weightOut)||(row.loadOut==='Loaded'&&row.weightOut<row.weightIn))throw new ApiError(400,'Loaded weight cannot be lower than empty weight. Check the readings.');row.status='Weighed out';row.weighedOutAt=at;mvEvent(row,u,'Weighed out',row.weightOut+' kg · '+row.weightNote,at);}
   else if(action==='clear'){weigh();mvState(row,['Weighed out']);await mvCheckGroup(env,u,row,'Weighbridge clearance',b);if(row.quantityDiscrepancy&&u.role!=='admin')throw new ApiError(403,'Chief Security must review and approve the cargo quantity discrepancy.');row.status='Cleared';row.clearedAt=at;row.clearedBy=u.email;mvEvent(row,u,'Weighbridge cleared',note('Clearance remarks'),at);}
   else if(action==='hold'){weigh();if(!mvOpen(row)||row.status==='Suspended')throw new ApiError(409,'Only an open unsuspended truck can be held.');row.resumeStatus=row.status;row.status='Suspended';row.holdReason=note('Suspension reason');row.holdAt=at;row.holdBy=u.email;mvEvent(row,u,'Suspended',row.holdReason,at);}
   else if(action==='release'){chief();mvState(row,['Suspended']);row.status=row.resumeStatus;delete row.resumeStatus;row.releasedAt=at;row.releasedBy=u.email;mvEvent(row,u,'Suspension released',note('Release authorization'),at);}
   else if(action==='recovery_clearance'){chief();if(!mvOpen(row)||row.status==='Suspended'||!mvHeld(m,row))throw new ApiError(409,'Recovery clearance requires a retained truck with no active suspension.');row.status='Cleared';row.clearedAt=at;row.clearedBy=u.email;row.recoveryClearance=true;mvEvent(row,u,'Exceptional recovery clearance (weighing waived)',note('Approved recovery and cargo custody reason'),at);}
   else if(action==='exit'){guard();mvState(row,['Cleared']);if(mvHeld(m,row))throw new ApiError(409,'Use authorized retained vehicle collection.');row.exitDuty=await gate(row);await mvCheckGroup(env,u,row,'Truck departure',b);row.status='Departed';row.inside=false;row.departedAt=at;mvEvent(row,u,'Departed',note('Departure remarks'),at);}
   else throw new ApiError(404,'Weighbridge action not found.');
  }else if(type==='retained'){
   if(action==='collector'){
    guard();mvState(row,['Retained','Collector recorded']);const collectorDuty=await gate(row);const collector=await mvIdentity(env,b,'Authorized collector');await mvCheckIdentity(env,u,collector,row.locationId,'Collector screening',b,row.plate);row.collector={...collector,relationship:opsEnum(b.relationship,['Owner','Personal driver','Mechanic / repairer','Relative','Towing service','Institutional driver','Other'],'collector relationship'),authorization:required(b.authorization,'Owner / officer authorization reference',150),verification:note('How the authorization was verified'),registeredAt:at,registeredBy:u.email,arrivalDuty:collectorDuty};row.status='Collector recorded';mvEvent(row,u,'Collector recorded',row.collector.name,at);
   }else if(action==='authorize'){
    chief();mvState(row,['Collector recorded']);if(b.ownerConfirmed!==true)throw new ApiError(400,'Confirm the owner / responsible officer authorization was verified.');const origin=source(row);if(origin?.status==='Suspended')throw new ApiError(409,'Chief Security must release the truck suspension first.');if(origin&&row.sourceType==='trucks'&&origin.status!=='Cleared')throw new ApiError(409,'Require weighbridge or exceptional recovery clearance first.');await mvCheckIdentity(env,u,row.collector,row.locationId,'Retained release authorization',b,row.plate);row.release={by:u.email,at,reason:note('Release authorization and condition')};row.status='Authorized';mvEvent(row,u,'Collection authorized',row.release.reason,at);
   }else if(action==='revoke'){
    chief();mvState(row,['Authorized']);row.status='Collector recorded';delete row.release;mvEvent(row,u,'Collection authorization revoked',note('Revocation reason'),at);
   }else if(action==='collect'){
    guard();mvState(row,['Authorized']);if(b.identityConfirmed!==true)throw new ApiError(400,'Confirm the named collector is present and their identification matches.');const actual=await mvIdentity(env,b,'Collecting person');if(actual.identityHash!==row.collector.identityHash||actual.name.toLowerCase()!==row.collector.name.toLowerCase())throw new ApiError(403,'Collector does not match the authorized identity.');row.exitDuty=await gate(row);await mvCheckIdentity(env,u,actual,row.locationId,'Retained vehicle departure',b,row.plate);const origin=source(row);if(origin&&row.sourceType==='trucks'){mvState(origin,['Cleared']);if(origin.trailerPlate)await opsDecision(env,u,{plate:origin.trailerPlate,locationId:row.locationId},'Retained truck departure',b);origin.status='Departed';origin.departedAt=at;origin.inside=false;origin.exitDuty=row.exitDuty;mvEvent(origin,u,'Departed with authorized collector',row.reference,at);}if(origin&&row.sourceType==='rides'){mvState(origin,['Active']);origin.status='Completed';origin.completedAt=at;origin.inside=false;origin.exitDuty=row.exitDuty;origin.outcome='Retained vehicle collected';mvEvent(origin,u,'Departed with authorized collector',row.reference,at);}row.status='Collected';row.collectedAt=at;row.collectedBy=u.email;row.exitCondition=note('Vehicle condition at collection');mvEvent(row,u,'Collected',row.exitCondition,at);
   }else throw new ApiError(404,'Retained vehicle action not found.');
  }
 }
 if((action==='photo'||b.photo)&&type!=='recurring'){
  if(!b.photo||b.photoNotice!==true)throw new ApiError(400,'Confirm the photo notice and attach a photo.');
  if(row.photos.length>=20)throw new ApiError(413,'Maximum 20 photos per movement.');
  const photo=await opsPrepareArrivalPhoto(env,b.photo),photoId=crypto.randomUUID();
  row.photos.push({id:photoId,caption:photo.caption,at,by:u.email});
  // Store photo only if this exact revision/record mutation committed.
  const index=m[type].findIndex(x=>x.id===row.id);
  extra.push(env.DB.prepare("INSERT INTO security_photos (id,entity_type,entity_id,location_id,caption,payload_enc,actor,created_at) SELECT ?,'movement',?,?,?,?,?,? WHERE EXISTS (SELECT id FROM security_operations WHERE id=1 AND revision=? AND json_extract(data,?)=?)").bind(photoId,row.id,row.locationId,photo.caption,photo.payloadEnc,u.email,at,old.revision+1,'$.movement.'+type+'['+index+'].photos['+(row.photos.length-1)+'].id',photoId));
 }
 opsAudit(s,u,'Movement '+type+' · '+action,row.locationId,{recordId:row.id,reference:row.reference,status:row.status});
 if(stationShiftId&&row?.history?.length){const last=row.history.at(-1);if(last.actorId===u.id&&last.at===at)last.stationShiftId=stationShiftId;}
 const saved=await opsSave(env,old,s,extra);
 return {...mvSnapshot(saved,u,(await load(env)).data),recordId:row.id};
}
async function movementRoute(env,u,path,method,b,url){
 if(!securityWorkflowsEnabled(env))throw new ApiError(404,'Movement registers are not enabled for this deployment.');
 requireStaffRole(u,mvRoles);
 if(path==='/api/movements'&&method==='GET')return mvRead(env,u);
 if(path==='/api/movements'&&method==='POST')return mvWrite(env,u,b);
 const photo=path.match(/^\/api\/movements\/photos\/([^/]+)$/);
 if(photo&&method==='GET'){
  const snap=await opsLoad(env),m=mvData(snap.data),type=opsEnum(url.searchParams.get('type'),mvTypes,'register'),row=mvGet(m,type,url.searchParams.get('id'),u);
  if(!row.photos?.some(p=>p.id===photo[1]))throw new ApiError(404,'Photo not found.');
  const record=await env.DB.prepare("SELECT * FROM security_photos WHERE id=? AND entity_type='movement' AND entity_id=?").bind(photo[1],row.id).first();
  if(!record)throw new ApiError(404,'Photo not found.');
  return {caption:record.caption,dataUrl:await unseal(env,record.payload_enc)};
 }
 throw new ApiError(404,'Movement route not found.');
}
