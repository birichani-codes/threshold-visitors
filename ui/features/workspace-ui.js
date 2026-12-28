// Presentation and station defaults, separate from authorization (the server validates all actions).
const workspaceGroups=[
 ['Operations',['dashboard','duty','reception','visitors','security']],
 ['Movement registers',['rides','weighbridge','retained','recurring','fleet','goods']],
 ['Reports',['reports','movementreports','summary']],
 ['Configuration',['directory','watchlist','opsadmin','staff','settings']]
];
function workspaceNavigation(allowed,active,modern){
 const groups=workspaceGroups.map(([label,ids])=>[label,ids.filter(id=>allowed.includes(id))]).filter(([,ids])=>ids.length);
 return groups.map(([label,ids])=>'<section class="nav-group" aria-label="'+esc(label)+'"><h2>'+esc(label)+'</h2>'+ids.map(id=>{
  const name=modern&&id==='opsadmin'?'Assignments':modern&&id==='staff'?'Security team':modern&&id==='reception'?'Reception':routes.find(([key])=>key===id)?.[1]||id;
  return '<a class="nav-item '+(active===id?'active':'')+'" href="#'+id+'" '+(active===id?'aria-current="page"':'')+'>'+icon(id)+'<span>'+esc(name)+'</span></a>';
 }).join('')+'</section>').join('');
}
function activeGateAssignment(staff,snapshot,at=Date.now()){
 if(staff?.role!=='security')return null;
 return (snapshot?.entries||[]).find(a=>a.userId===staff.id&&a.role==='security'&&a.gateId&&a.available&&!a.cancelledAt&&a.attendance?.inAt&&!a.attendance.outAt&&Date.parse(a.startsAt)<=at&&Date.parse(a.endsAt)>at)||null;
}
function workspaceGateDefault(gates,staff,snapshot,preferred='',at=Date.now()){
 const duty=activeGateAssignment(staff,snapshot,at);
 if(duty)return gates.some(g=>g.id===duty.gateId)?duty.gateId:'';
 if(staff?.role==='security')return '';
 return gates.some(g=>g.id===preferred)?preferred:gates[0]?.id||'';
}
function workspaceGateLabel(g,siteName){
 // The default facility contains several gates. Gate A is not "Main reception".
 return g.locationId==='main'?g.name:g.name+(siteName?' · '+siteName:'');
}
function workspaceGateOptions(gates,preferred='',siteName=()=>'',staff=currentStaff,snapshot=dutySnapshot){
 const selected=workspaceGateDefault(gates,staff,snapshot,preferred);
 return (selected?'':'<option value="">Select gate</option>')+gates.map(g=>'<option value="'+esc(g.id)+'" '+(selected===g.id?'selected':'')+'>'+esc(workspaceGateLabel(g,siteName(g.locationId)))+'</option>').join('');
}
function workspaceStationTitle(staff,snapshot){
 if(staff?.role==='admin')return 'Chief Security';
 if(staff?.role==='reception')return 'Reception';
 if(staff?.role==='weighbridge')return 'Weighbridge';
 if(staff?.role==='security')return activeGateAssignment(staff,snapshot)?.station||'Gate security';
 return 'Security operations';
}
function updateStationTitle(){
 const target=$('#station-title');if(!target)return;
 target.textContent=workspaceStationTitle(currentStaff,dutySnapshot);
 if(currentStaff?.role==='security')target.title=activeGateAssignment(currentStaff,dutySnapshot)?'Current gate assignment':'No active gate assignment';
 else target.removeAttribute('title');
}
function setWorkspaceMenu(open){
 $('.sidebar').classList.toggle('open',open);
 $('#menu').setAttribute('aria-expanded',String(open));
 $('#nav-backdrop').hidden=!open;
}
