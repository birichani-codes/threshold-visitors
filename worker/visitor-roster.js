// The named lead is always an adult. New group registrations enumerate every companion.
function rosterMembers(v){return v.rosterVersion===1?[{id:'lead',name:v.name,category:'Adult',role:['Car','Other vehicle'].includes(v.transport)?'Driver':['Motorbike','Bicycle'].includes(v.transport)?'Rider':'Visitor',departure:v.leadDeparture,departureDuty:v.leadDepartureDuty},...(v.companions||[])]:[];}
function rosterRemaining(v){return v.rosterVersion===1?rosterMembers(v).filter(p=>!p.departure).length:(v.visitorCount||1);}
function rosterDepartures(v){return v.rosterVersion===1?rosterMembers(v).filter(p=>p.departure).map(p=>({at:p.departure,gateId:p.departureDuty?.gateId,count:1,category:p.category})):v.departure?[{at:v.departure,gateId:v.departureDuty?.gateId,count:v.visitorCount||1,category:'Unrecorded'}]:[];}
function rosterPublic(companions,restricted=false){return (companions||[]).map(p=>{const safe={...p};delete safe.identityEnc;delete safe.identityHash;if(restricted)for(const k of ['identityMasked','documentType','documentExpiry','identityChecked','exceptionReason'])delete safe[k];return safe;});}
async function prepareRoster(env,input,user){
 const rows=input.companions===undefined?[]:input.companions;
 if(!Array.isArray(rows)||rows.length>999)throw new ApiError(400,'Provide at most 999 accompanying people.');
 if(input.visitorCount!==rows.length+1)throw new ApiError(400,'The visitor count must match the named adult plus all accompanying people. Add each person.');
 const ids=new Set(['lead']),documents=new Set(input.documentNumber?[input.documentType+':'+input.documentNumber.trim().toUpperCase()]:[]),result=[];
 for(const row of rows){
  if(!row||typeof row!=='object'||!/^[-a-zA-Z0-9]{1,64}$/.test(row.id||'')||ids.has(row.id))throw new ApiError(400,'Each accompanying person needs a unique reference.');ids.add(row.id);
  const name=required(row.name,'Accompanying person name',100),category=opsEnum(row.category,['Adult','Child'],'adult or child');
  const person={id:row.id,name,category,role:'Accompanying person'};
  if(category==='Child'){
   if(!Number.isInteger(row.age)||row.age<0||row.age>=18)throw new ApiError(400,'A child must have an approximate age from 0 to 17.');
   if(row.documentNumber||row.documentType||row.exceptionReason)throw new ApiError(400,'Do not record identification documents for children in this form.');
   person.age=row.age;person.guardianId=required(row.guardianId,'Accompanying adult / guardian',64);
  }else{
   if(row.age!==undefined&&row.age!==null&&(!Number.isInteger(row.age)||row.age<18||row.age>120))throw new ApiError(400,'An adult is 18 or older.');
   const type=opsEnum(row.documentType,['National ID','Passport','Other document','Approved exception'],'adult identification type');person.documentType=type;
   if(type==='Approved exception'){requireStaffRole(user,['admin','supervisor']);person.exceptionReason=required(row.exceptionReason,'Adult identification exception reason',300);person.identityMasked='Exception recorded';}
   else{
    const number=required(row.documentNumber,'Adult document number',30).toUpperCase();
    if(!(type==='National ID'?/^[0-9]{5,16}$/:/^[A-Z0-9-]{4,30}$/).test(number))throw new ApiError(400,'Adult document number has an invalid format.');
    if(row.identityChecked!==true)throw new ApiError(400,'Confirm every adult identification document was inspected.');
    const key=type+':'+number;if(documents.has(key))throw new ApiError(400,'Each adult must use their own identification document.');documents.add(key);
    person.identityEnc=await seal(env,number);person.identityMasked=masked(number);person.identityChecked=true;
   }
   const expiry=optional(row.documentExpiry,'Adult document expiry',10);if(expiry&&(!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isFinite(Date.parse(expiry))||new Date(expiry).toISOString().slice(0,10)!==expiry||expiry<dateKE(new Date())))throw new ApiError(400,'Adult document expiry is invalid or has passed.');person.documentExpiry=expiry;
  }
  result.push(person);
 }
 for(const child of result.filter(p=>p.category==='Child'))if(child.guardianId!=='lead'&&!result.some(p=>p.id===child.guardianId&&p.category==='Adult'))throw new ApiError(400,'Link each child to an adult in this arrival.');
 return result;
}
async function rosterDecisions(env,user,visit,action,input){const alerts=[];for(const p of visit.companions||[]){alerts.push(...await opsDecision(env,user,{name:p.name,documentType:p.documentType,documentNumber:p.identityEnc?await unseal(env,p.identityEnc):'',locationId:opsLoc(visit),reference:visit.reference},action,input));}return alerts;}
function applyRosterCheckout(v,input,at,duty){
 if(v.rosterVersion!==1){if(input.participantIds!==undefined)throw new ApiError(400,'Older groups have no individual roster; check out the whole group.');v.status='Departed';v.departure=at;v.departureDuty=duty;return;}
 const members=rosterMembers(v),remaining=members.filter(p=>!p.departure),ids=input.participantIds===undefined?remaining.map(p=>p.id):input.participantIds;
 if(!Array.isArray(ids)||!ids.length||ids.length>1000||new Set(ids).size!==ids.length||ids.some(id=>!members.some(p=>p.id===id)))throw new ApiError(400,'Select valid departing people.');
 const leaving=new Set(ids);if(ids.some(id=>members.find(p=>p.id===id).departure))throw new ApiError(409,'A selected person has already departed. Refresh the register.');
 for(const child of remaining.filter(p=>p.category==='Child')){
  if(leaving.has(child.id)!==leaving.has(child.guardianId))throw new ApiError(400,'A child and their recorded accompanying adult must depart together.');
 }
 for(const id of ids){if(id==='lead'){v.leadDeparture=at;v.leadDepartureDuty=duty;}else{const p=v.companions.find(p=>p.id===id);p.departure=at;p.departureDuty=duty;}}
 if(!rosterRemaining(v)){v.status='Departed';v.departure=at;v.departureDuty=duty;}
}
