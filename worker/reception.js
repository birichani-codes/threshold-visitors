// A pass is valid while the visitor is admitted and physically still on site.
const longVisitReviewHours=8;
function visitNeedsReview(v,at=Date.now()){
 if(!['Waiting','Inside'].includes(v.status)||!Number.isFinite(Date.parse(v.arrival)))return false;
 return at-Date.parse(v.arrival)>=longVisitReviewHours*3600000||dateKE(v.arrival)<dateKE(at);
}
function departureClearedIds(v){return new Set((v.departureClearances||[]).flatMap(c=>c.participantIds));}
function clearedRemaining(v){
 if(v.status!=='Inside')return 0;
 const ids=departureClearedIds(v);
 return v.rosterVersion===1?rosterMembers(v).filter(p=>!p.departure&&ids.has(p.id)).length:ids.has('group')?rosterRemaining(v):0;
}
function departureStatus(v){
 const count=clearedRemaining(v);
 return count&&count===rosterRemaining(v)?'Cleared for departure':count?'Partially cleared':v.status;
}
async function clearDeparture(env,id,input,user,stationShiftId){
 const previous=await load(env),v=previous.data.visits.find(v=>v.id===id);
 if(!v)throw new ApiError(404,'Visit not found.');
 checkedRevision(previous,input);
 if(v.status!=='Inside')throw new ApiError(409,'Only admitted visitors still on site can be cleared for departure.');
 const participantIds=rosterCheckoutIds(v,input),already=departureClearedIds(v);
 if(participantIds.some(id=>already.has(id)))throw new ApiError(409,'A selected person is already cleared. Select only people awaiting clearance.');
 const at=new Date().toISOString(),by=user.email,note=optional(input.note,'Departure clearance note',300);
 visitCheckoutGate(v,input.gateId);
 (v.departureClearances||=[]).push({participantIds,at,by,stationShiftId,note,returnGateId:v.gateId||v.registeredDuty?.gateId||null});
 previous.data.audit.unshift({id:crypto.randomUUID(),text:'Reception cleared departure for '+v.name+' · '+(v.rosterVersion===1?participantIds.length:rosterRemaining(v))+' person(s)',at,actor:by});
 return persist(env,previous,previous.data);
}
function visitCheckoutGate(v,requested){
 const original=v?.gateId||v?.registeredDuty?.gateId;
 if(original&&requested&&requested!==original)throw new ApiError(409,'Visitor must exit through their original registration gate. Return to that gate for checkout.');
 return original||requested;
}
async function checkoutVisit(env,id,input,actor,duty=null){
 const previous=await load(env),visit=previous.data.visits.find(v=>v.id===id);if(!visit)throw new ApiError(404,'Visit not found.');
 if(visit.status==='Departed')return {...publicSnapshot(previous),alreadyCheckedOut:true};
 checkedRevision(previous,input);visitCheckoutGate(visit,duty?.gateId);if(visit.status!=='Inside')throw new ApiError(409,'Only visitors recorded inside can be checked out.');
 if(securityWorkflowsEnabled(env)){const ids=rosterCheckoutIds(visit,input),cleared=departureClearedIds(visit);if(ids.some(id=>!cleared.has(id)))throw new ApiError(409,'Reception must clear every selected person for departure before gate checkout.');}
 const at=new Date().toISOString();applyRosterCheckout(visit,input,at,duty);
 previous.data.audit.unshift({id:crypto.randomUUID(),text:'Recorded departure for '+visit.name+' · '+(input.participantIds?input.participantIds.length+' person(s)':'all remaining people')+' · '+(visit.destinationMode==='manual'?'':'Room ')+visit.roomName,at,actor});
 return persist(env,previous,previous.data);
}
function visitorPass(visit,securityWorkflow=false){
 const valid=visit.status==='Inside',status=departureStatus(visit);
 // Deliberately select only the fields permitted on a printed pass.
 return {visitId:visit.id,reference:visit.reference||visit.id,name:visit.rosterVersion===1&&visit.leadDeparture?'Arrival '+(visit.reference||visit.id):visit.name,members:visit.rosterVersion===1?rosterMembers(visit).filter(p=>!p.departure).map(p=>({name:p.name,category:p.category})):undefined,visitorCount:visit.rosterVersion===1?rosterRemaining(visit):visit.visitorCount||1,hostName:visit.hostName,roomName:visit.roomName,returnGateId:visit.gateId||visit.registeredDuty?.gateId||null,arrival:visit.arrival,admitted:visit.admitted||null,status,valid,notice:valid?('Valid until physical gate checkout.'+(securityWorkflow?' Reception clearance is required for departure.':'')):status==='Waiting'?'Waiting — not admitted':'This pass is no longer valid'};
}
