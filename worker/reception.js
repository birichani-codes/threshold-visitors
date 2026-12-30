async function checkoutVisit(env,id,input,actor,duty=null){
 const previous=await load(env),visit=previous.data.visits.find(v=>v.id===id);if(!visit)throw new ApiError(404,'Visit not found.');
 if(visit.status==='Departed')return {...publicSnapshot(previous),alreadyCheckedOut:true};
 checkedRevision(previous,input);if(visit.status!=='Inside')throw new ApiError(409,'Only visitors recorded inside can be checked out.');
 const at=new Date().toISOString();applyRosterCheckout(visit,input,at,duty);
 previous.data.audit.unshift({id:crypto.randomUUID(),text:'Recorded departure for '+visit.name+' · '+(input.participantIds?input.participantIds.length+' person(s)':'all remaining people')+' · '+(visit.destinationMode==='manual'?'':'Room ')+visit.roomName,at,actor});
 return persist(env,previous,previous.data);
}
function visitorPass(visit){
 const hasExpiry=!!visit.expiresAt&&Number.isFinite(Date.parse(visit.expiresAt));
 const valid=visit.status==='Inside'&&hasExpiry&&Date.parse(visit.expiresAt)>Date.now();
 const status=visit.status==='Inside'&&hasExpiry&&Date.parse(visit.expiresAt)<=Date.now()?'Expired':visit.status;
 // Deliberately select only the fields permitted on a printed pass.
 return {visitId:visit.id,reference:visit.reference||visit.id,name:visit.rosterVersion===1&&visit.leadDeparture?'Arrival '+(visit.reference||visit.id):visit.name,members:visit.rosterVersion===1?rosterMembers(visit).filter(p=>!p.departure).map(p=>({name:p.name,category:p.category})):undefined,visitorCount:visit.rosterVersion===1?rosterRemaining(visit):visit.visitorCount||1,hostName:visit.hostName,roomName:visit.roomName,arrival:visit.arrival,admitted:visit.admitted||null,expiresAt:visit.expiresAt||null,status,valid,notice:valid?'Valid for this visit only':!hasExpiry?'Set a pass expiry before printing':status==='Waiting'?'Waiting — not admitted':'This pass is no longer valid'};
}
