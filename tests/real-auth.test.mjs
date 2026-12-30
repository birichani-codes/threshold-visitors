import {test} from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';
import {context,request,worker} from './helpers.mjs';
const password='Private-account-pass-2026!',adminEmail='birichani.solomon@gmail.com';
async function raw(env,path,method='GET',body,cookie=''){const r=await worker.fetch(request(path,method,body,{Cookie:cookie}),env);return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]||''};}
function totp(secret){let bits=0,n=0,out=[];for(const c of secret){n=(n<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){out.push((n>>>(bits-8))&255);bits-=8;}}const time=Buffer.alloc(8);time.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const mac=createHmac('sha1',Buffer.from(out)).update(time).digest(),at=mac[19]&15;return String((mac.readUInt32BE(at)&0x7fffffff)%1000000).padStart(6,'0');}
async function harness(t){const env=context();Object.assign(env,{DEMO_MODE:'false',AUTH_MODE:'real',BOOTSTRAP_ADMIN_EMAIL:adminEmail,RESEND_API_KEY:'test-mail-key',AUTH_EMAIL_FROM:'Threshold <staff@example.test>'});const sent=[],native=globalThis.fetch;globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');assert.equal(options.headers.Authorization,'Bearer test-mail-key');sent.push(JSON.parse(options.body));return Response.json({id:crypto.randomUUID()});};t.after(()=>{globalThis.fetch=native;env.db.close();});const token=purpose=>{const email=sent.at(-1);assert.ok(email.text.includes('/#account-link/'+purpose+'/'));return email.text.match(/\/#account-link\/[^/]+\/([a-f0-9]{64})/)[1];};return {env,sent,token};}
async function owner(h){const r=await raw(h.env,'/api/auth/bootstrap','POST',{email:adminEmail});assert.equal(r.status,202,JSON.stringify(r.body));const token=h.token('bootstrap');assert.ok(!JSON.stringify(r.body).includes(token));const completed=await raw(h.env,'/api/auth/complete-link','POST',{purpose:'bootstrap',token,password});assert.equal(completed.status,200,JSON.stringify(completed.body));const login=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal(login.body.mfaRequired,true);assert.equal(login.body.enrollRequired,true);const setup=await raw(h.env,'/api/auth/mfa/setup','POST',{},login.cookie);assert.equal(setup.status,200,JSON.stringify(setup.body));const ready=await raw(h.env,'/api/auth/mfa/complete','POST',{code:totp(setup.body.secret)},login.cookie);assert.equal(ready.status,200,JSON.stringify(ready.body));assert.equal(ready.body.user.isSuperAdmin,true);assert.equal(ready.body.recoveryCodes.length,8);return {...ready,email:adminEmail,secret:setup.body.secret};}
async function invite(h,admin,email,role='reception'){const r=await raw(h.env,'/api/staff/invite','POST',{email,name:'Staff account',role,department:'Operations'},admin.cookie);assert.equal(r.status,201,JSON.stringify(r.body));const token=h.token('invite');assert.equal((await raw(h.env,'/api/auth/complete-link','POST',{token,purpose:'invite',password})).status,200);return raw(h.env,'/api/auth/login','POST',{email,password});}
test('real mode disables demo accounts, keeps initial data empty and requires verified bootstrap plus MFA',async t=>{const h=await harness(t),d=await raw(h.env,'/api/auth/demo-accounts');assert.equal(d.body.enabled,false);assert.deepEqual(d.body.accounts,[]);assert.ok(!('password' in d.body));assert.equal(h.env.db.prepare("SELECT status FROM staff_users WHERE id LIKE 'demo-%' LIMIT 1").get().status,'suspended');assert.equal((await raw(h.env,'/api/auth/login','POST',{email:'admin@minib.example',password:'Threshold@Demo2026!'})).status,401);assert.equal((await raw(h.env,'/api/auth/bootstrap','POST',{email:'other@example.test'})).status,202);assert.equal(h.sent.length,0);const admin=await owner(h);assert.match(admin.cookie,/threshold_session=/);assert.equal((await raw(h.env,'/api/workspace','GET',null,admin.cookie)).body.data.visits.length,0);assert.equal((await raw(h.env,'/api/workspace','GET',null,admin.cookie)).body.data.people.length,0);const row=h.env.db.prepare('SELECT mfa_secret,password_iterations FROM auth_accounts WHERE user_id=?').get(admin.body.user.id);assert.equal(row.password_iterations,600000);assert.ok(!row.mfa_secret.includes(admin.secret));assert.equal((await raw(h.env,'/api/auth/me','GET',null,admin.cookie)).body.user.mfaEnabled,true);assert.equal((await raw(h.env,'/api/auth/register','POST',{})).status,403);});
test('bootstrap requires configured mail, refuses account takeover after setup, and account links expire and work once',async t=>{const h=await harness(t);delete h.env.RESEND_API_KEY;assert.equal((await raw(h.env,'/api/auth/bootstrap','POST',{email:adminEmail})).status,503);assert.equal(h.env.db.prepare('SELECT COUNT(*) n FROM auth_accounts').get().n,0);h.env.RESEND_API_KEY='test-mail-key';const admin=await owner(h),mailCount=h.sent.length;await raw(h.env,'/api/auth/bootstrap','POST',{email:adminEmail});assert.equal(h.sent.length,mailCount);const token=h.token('bootstrap');assert.equal((await raw(h.env,'/api/auth/complete-link','POST',{purpose:'bootstrap',token,password})).status,400);await raw(h.env,'/api/staff/invite','POST',{email:'expired@example.test',name:'Expired',role:'reception'},admin.cookie);const expired=h.token('invite');h.env.db.prepare('UPDATE auth_tokens SET expires_at=0 WHERE purpose=?').run('invite');assert.equal((await raw(h.env,'/api/auth/complete-link','POST',{purpose:'invite',token:expired,password})).status,400);});
test('staff invitations assign server-chosen roles and stay private; suspension and role changes revoke sessions',async t=>{const h=await harness(t),admin=await owner(h),staff=await invite(h,admin,'staff@example.test');assert.equal(staff.status,200);assert.equal(staff.body.user.role,'reception');assert.equal(staff.body.user.emailVerified,true);assert.equal((await raw(h.env,'/api/staff','GET',null,staff.cookie)).status,403);assert.equal((await raw(h.env,'/api/staff/invite','POST',{email:'attacker@example.test',role:'admin'},staff.cookie)).status,403);const listed=await raw(h.env,'/api/staff','GET',null,admin.cookie);assert.equal(listed.body.users.length,2);assert.ok(!JSON.stringify(listed.body).includes('password_hash'));assert.ok(!JSON.stringify(listed.body).includes('mfa_secret'));const changed=await raw(h.env,'/api/staff/'+staff.body.user.id,'POST',{role:'reception',status:'suspended'},admin.cookie);assert.equal(changed.status,200);assert.equal((await raw(h.env,'/api/workspace','GET',null,staff.cookie)).status,401);assert.equal((await raw(h.env,'/api/auth/login','POST',{email:'staff@example.test',password})).status,401);assert.equal((await raw(h.env,'/api/staff/'+admin.body.user.id,'POST',{role:'reception',status:'active'},admin.cookie)).status,400);});
test('forgot password uses email, keeps MFA, invalidates old sessions and rejects concurrent replay',async t=>{const h=await harness(t),admin=await owner(h);const r=await raw(h.env,'/api/auth/recovery','POST',{email:adminEmail});assert.equal(r.status,202);const token=h.token('reset');const both=await Promise.all([raw(h.env,'/api/auth/complete-link','POST',{purpose:'reset',token,password:'New-private-password-2026!'}),raw(h.env,'/api/auth/complete-link','POST',{purpose:'reset',token,password:'New-private-password-2026!'})]);assert.deepEqual(both.map(x=>x.status).sort(),[200,400]);assert.equal((await raw(h.env,'/api/auth/me','GET',null,admin.cookie)).status,401);const login=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password:'New-private-password-2026!'});assert.equal(login.body.mfaRequired,true);assert.equal(login.body.enrollRequired,false);const code=admin.body.recoveryCodes[0];const ready=await raw(h.env,'/api/auth/mfa/complete','POST',{code},login.cookie);assert.equal(ready.status,200);const again=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password:'New-private-password-2026!'});assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code},again.cookie)).status,400);});
test('MFA challenges cannot access the workspace and throttle incorrect verification attempts',async t=>{const h=await harness(t);await raw(h.env,'/api/auth/bootstrap','POST',{email:adminEmail});await raw(h.env,'/api/auth/complete-link','POST',{purpose:'bootstrap',token:h.token('bootstrap'),password});const login=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal((await raw(h.env,'/api/workspace','GET',null,login.cookie)).status,401);await raw(h.env,'/api/auth/mfa/setup','POST',{},login.cookie);for(let i=0;i<5;i++)assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:'invalid'},login.cookie)).status,400);assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:'123456'},login.cookie)).status,401);});
test('mail failures never expose setup tokens or falsely claim that an invitation was sent',async t=>{const h=await harness(t),admin=await owner(h);globalThis.fetch=async()=>Response.json({message:'secret provider diagnostic'},{status:403});const result=await raw(h.env,'/api/staff/invite','POST',{email:'failure@example.test',name:'Failed delivery',role:'reception'},admin.cookie);assert.equal(result.status,502);assert.ok(!JSON.stringify(result.body).includes('secret'));assert.equal(h.env.db.prepare("SELECT COUNT(*) n FROM auth_tokens WHERE user_id IN (SELECT id FROM staff_users WHERE email='failure@example.test')").get().n,0);assert.equal(h.env.db.prepare("SELECT state FROM auth_mail_events WHERE purpose='invite'").get().state,'Failed');});
test('real session listing omits token hashes and signing out other devices preserves the current session',async t=>{const h=await harness(t),admin=await owner(h),staff=await invite(h,admin,'sessions@example.test'),other=await raw(h.env,'/api/auth/login','POST',{email:'sessions@example.test',password});const list=await raw(h.env,'/api/auth/sessions','GET',null,staff.cookie);assert.equal(list.body.sessions.length,2);assert.equal(list.body.sessions.filter(s=>s.current).length,1);assert.ok(!JSON.stringify(list.body).includes('token_hash'));assert.equal((await raw(h.env,'/api/auth/revoke-sessions','POST',{},staff.cookie)).status,200);assert.equal((await raw(h.env,'/api/auth/me','GET',null,other.cookie)).status,401);assert.equal((await raw(h.env,'/api/auth/me','GET',null,staff.cookie)).status,200);});
test('optional MFA enrollment revokes old sessions and recovery-code rotation invalidates old codes',async t=>{const h=await harness(t),admin=await owner(h),staff=await invite(h,admin,'mfa-staff@example.test');const begin=await raw(h.env,'/api/auth/mfa/begin','POST',{password},staff.cookie);assert.equal(begin.status,200);const setup=await raw(h.env,'/api/auth/mfa/setup','POST',{},begin.cookie);const confirm=await raw(h.env,'/api/auth/mfa/complete','POST',{code:totp(setup.body.secret)},begin.cookie);assert.equal(confirm.status,200,JSON.stringify(confirm.body));assert.equal(confirm.body.recoveryCodes.length,8);assert.equal((await raw(h.env,'/api/auth/me','GET',null,staff.cookie)).status,401);const replaced=await raw(h.env,'/api/auth/mfa/recovery-codes','POST',{password,code:confirm.body.recoveryCodes[0]},confirm.cookie);assert.equal(replaced.status,200);assert.equal(replaced.body.recoveryCodes.length,8);const login=await raw(h.env,'/api/auth/login','POST',{email:'mfa-staff@example.test',password});assert.equal(login.body.mfaRequired,true);assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:confirm.body.recoveryCodes[1]},login.cookie)).status,400);assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:replaced.body.recoveryCodes[0]},login.cookie)).status,200);});
test('self registration requires verification and approval, and cannot choose an administrator role',async t=>{const h=await harness(t),admin=await owner(h);h.env.SELF_REGISTRATION_ENABLED='true';const data={email:'request@example.test',name:'New member',department:'Operations',jobTitle:'Host',phone:'0712345678',password,role:'admin',isSuperAdmin:true};const result=await raw(h.env,'/api/auth/register','POST',data);assert.equal(result.status,202,JSON.stringify(result.body));const token=h.token('verify');assert.equal((await raw(h.env,'/api/auth/login','POST',{email:data.email,password})).status,401);assert.equal((await raw(h.env,'/api/auth/complete-link','POST',{purpose:'verify',token})).status,200);assert.equal((await raw(h.env,'/api/auth/login','POST',{email:data.email,password})).status,401);const row=h.env.db.prepare('SELECT * FROM staff_users WHERE email=?').get(data.email);assert.equal(row.role,'host');const approved=await raw(h.env,'/api/staff/'+row.id,'POST',{role:'reception',status:'active'},admin.cookie);assert.equal(approved.status,200);const login=await raw(h.env,'/api/auth/login','POST',{email:data.email,password});assert.equal(login.status,200);assert.equal(login.body.user.role,'reception');assert.equal(login.body.user.isSuperAdmin,false);});

test('production workflows use four verified roles, real duty, gate handover, rides, weighbridge, retained vehicles and recurring access',async t=>{
 const h=await harness(t);h.env.SECURITY_WORKFLOWS_ENABLED='true';h.env.SELF_REGISTRATION_ENABLED='true';
 const config=await raw(h.env,'/api/auth/demo-accounts');assert.equal(config.body.securityWorkflows,true);assert.equal(config.body.selfRegistration,false);assert.deepEqual(config.body.accounts,[]);
 const chief=await owner(h);
 const call=async(user,path,method='GET',body,expected=200)=>{const r=await raw(h.env,path,method,body,user.cookie);assert.equal(r.status,expected,JSON.stringify(r.body));return r.body;};
 for(const role of ['admin','supervisor','host','fleet','management'])await call(chief,'/api/staff/invite','POST',{role,email:role+'@example.test',name:'Not allowed'},400);
 const gate=await invite(h,chief,'gate@example.test','security'),rec=await invite(h,chief,'reception@example.test','reception'),weigh=await invite(h,chief,'weigh@example.test','weighbridge');
 assert.equal(weigh.body.user.role,'weighbridge');
 await call(weigh,'/api/workspace','GET',undefined,403);await call(weigh,'/api/staff','GET',undefined,403);
 await call(weigh,'/api/auth/sessions');
 const start=await call(chief,'/api/workspace');assert.deepEqual(start.data.visits,[]);assert.deepEqual(start.data.people,[]);
 start.data.rooms.push({id:'room1',name:'Office',department:'Operations',floor:'Ground'});
 start.data.people.push({id:'host1',name:'Contact person',room:'room1',phone:'',active:true});
 await call(chief,'/api/workspace','PUT',start);
 const op=async(user,operation,body)=>{const s=await call(user,'/api/security/operations');return call(user,'/api/security/operations','POST',{revision:s.revision,operation,locationId:'main',...body});};
 const company=await op(chief,'company',{name:'QA Security',contact:'QA office',startDate:'2020-01-01',endDate:'2099-01-01'});
 const guard=await op(chief,'guard',{userId:gate.body.user.id,companyId:company.data.companies[0].id,staffNumber:'QA-001'});
 const duty=async(user,action,body)=>{const d=await call(user,'/api/duty');return call(user,'/api/duty','POST',{revision:d.revision,action,...body});};
 for(const officer of [gate,rec,weigh]){await duty(chief,'schedule',{userId:officer.body.user.id,locationId:'main',gateId:'main-gate',type:'Custom',startsAt:new Date(Date.now()-60000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString()});const own=await call(officer,'/api/duty');assert.equal(own.entries.length,1);await duty(officer,'in',{id:own.entries[0].id});}
 for(const role of ['reception','weighbridge'])await duty(chief,'enforcement',{role,enabled:true});
 assert.equal((await call(chief,'/api/duty')).entries.filter(a=>a.status==='On duty').length,3);
 const move=async(user,type,action,body,id,expected=200)=>{const s=await call(user,'/api/movements');const r=await call(user,'/api/movements','POST',{revision:s.revision,type,action,...body,...(id?{id}:{})},expected);return expected===200?r.data[type].find(x=>x.id===r.recordId):r;};
 const base={locationId:'main',gateId:'main-gate',name:'QA Driver',documentType:'National ID',documentNumber:'00012345',identityChecked:true,noticeGiven:true,visitorCount:1,companions:[]};
 const ride=await move(gate,'rides','register',{...base,plate:'QA 123 A',purpose:'Staff transport',provider:'Uber',booking:'Personal',movement:'Drop-off',passengerType:'Staff',passenger:'QA staff',entryMode:'Outside only',pickup:'Home',destination:'Main gate'});
 await move(rec,'rides','confirm',{decision:'Confirmed',method:'Phone',note:'Verified'},ride.id);
 await move(gate,'rides','enter',{gateId:'main-gate'},ride.id);
 assert.equal((await move(gate,'rides','complete',{gateId:'main-gate',outcome:'Completed',note:'Dropped off'},ride.id)).status,'Completed');
 const truck=await move(gate,'trucks','register',{...base,plate:'QA 456 B',purpose:'Cargo delivery',company:'QA Transport',movement:'Delivery',cargo:'Sacks',declaredQuantity:25,quantityUnit:'sacks',documentRef:'DN-1',recipient:'Stores',loadIn:'Loaded'});
 assert.equal((await call(rec,'/api/movements')).data.trucks.length,0);
 await move(weigh,'trucks','receive',{note:'Arrived'},truck.id);
 await move(weigh,'trucks','hold',{note:'QA hold'},truck.id);
 await move(gate,'trucks','exit',{gateId:'main-gate'},truck.id,409);
 await move(weigh,'trucks','release',{note:'Not authorized'},truck.id,403);
 await move(chief,'trucks','release',{note:'Cleared hold'},truck.id);
 const retained=await move(gate,'retained','register',{...base,sourceType:'standalone',plate:'QA 900 T',owner:'QA owner',vehicleType:'Car',reason:'Breakdown',parking:'Secure yard',condition:'Parked',note:'Awaiting repairer'});
 const collector={...base,name:'QA Mechanic',documentNumber:'00088888',relationship:'Mechanic / repairer',authorization:'OWNER-123',note:'Owner verified'};
 await move(gate,'retained','collector',collector,retained.id);await move(chief,'retained','authorize',{ownerConfirmed:true,note:'Approved repairer'},retained.id);
 assert.equal((await move(gate,'retained','collect',{...collector,identityConfirmed:true},retained.id)).status,'Collected');
 const day=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
 const profile=await move(chief,'recurring','register',{...base,name:'QA Recurring',category:'Recurring visitor',purpose:'Official',hostId:'host1',validFrom:day(new Date()),validUntil:day(new Date(Date.now()+3*86400000)),authorization:'QA-AUTH'});
 const w=await call(gate,'/api/workspace');
 const visit=await call(gate,'/api/visits','POST',{...base,name:'QA Recurring',revision:w.revision,recurringId:profile.id,host:'host1',transport:'On foot',purposeCategory:'Official',expiresAt:new Date(Date.now()+3600000).toISOString()},201);
 const path='/api/visits/'+visit.visitId;
 await call(gate,path+'/handover','POST',{revision:visit.revision},403);
 const received=await call(rec,path+'/handover','POST',{revision:visit.revision});
 const approved=await call(rec,path+'/response','POST',{revision:received.revision,response:'Approved',note:'Confirmed'});
 approved.data.visits.find(v=>v.id===visit.visitId).status='Inside';
 const admitted=await call(rec,'/api/workspace','PUT',approved);
 await call(rec,path+'/checkout','POST',{revision:admitted.revision,gateId:'main-gate'},403);
 const cleared=await call(rec,path+'/departure-clearance','POST',{revision:admitted.revision});
 const departed=await call(gate,path+'/checkout','POST',{revision:cleared.revision,gateId:'main-gate'});
 assert.equal(departed.data.visits.find(v=>v.id===visit.visitId).status,'Departed');
 assert.equal((await call(chief,'/api/movements')).data.recurring[0].visits.length,1);
 assert.ok(!JSON.stringify(await call(chief,'/api/movements')).includes('00012345'));
 for(const officer of [gate,rec,weigh]){const a=(await call(officer,'/api/duty')).entries[0];await duty(officer,'out',{id:a.id});await duty(officer,'report',{id:a.id,summary:'Completed QA shift',issues:'None',pending:'None'});}
 const dutyReports=(await call(chief,'/api/duty')).reports;assert.equal(dutyReports.length,3);await duty(chief,'review',{id:dutyReports[0].id,note:'Reviewed QA report'});
 h.env.SECURITY_WORKFLOWS_ENABLED='false';await call(weigh,'/api/workspace','GET',undefined,401);await call(chief,'/api/movements','GET',undefined,404);
});

async function emailOwner(h){
 h.env.CHIEF_EMAIL_OTP_ENABLED='true';
 const r=await raw(h.env,'/api/auth/bootstrap','POST',{email:adminEmail});assert.equal(r.status,202);
 const completed=await raw(h.env,'/api/auth/complete-link','POST',{purpose:'bootstrap',token:h.token('bootstrap'),password});assert.equal(completed.status,200);
 const login=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal(login.status,200,JSON.stringify(login.body));assert.equal(login.body.mfaMethod,'email');assert.equal(login.body.enrollRequired,false);
 const mail=h.sent.at(-1);assert.deepEqual(mail.to,[adminEmail]);const code=mail.text.match(/verification code is: (\d{6})/)[1];assert.ok(!JSON.stringify(login.body).includes(code));
 return {login,code};
}
test('Chief password plus emailed OTP issues a verified session, without exposing the code or weakening enrolled authenticators',async t=>{
 const h=await harness(t),{login,code}=await emailOwner(h);
 assert.equal((await raw(h.env,'/api/workspace','GET',null,login.cookie)).status,401);
 assert.equal((await raw(h.env,'/api/auth/mfa/setup','POST',{},login.cookie)).status,403);
 const record=h.env.db.prepare("SELECT method,email_code_hash,pending_secret FROM auth_challenges WHERE method='email'").get();
 assert.equal(record.method,'email');assert.equal(record.email_code_hash.length,64);assert.notEqual(record.email_code_hash,code);assert.equal(record.pending_secret,null);
 const wrong=code==='000000'?'111111':'000000';
 assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:wrong},login.cookie)).status,400);
 const result=await raw(h.env,'/api/auth/mfa/complete','POST',{code},login.cookie);
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.user.mfaMethod,'email');assert.equal(result.body.user.isSuperAdmin,true);
 assert.equal((await raw(h.env,'/api/workspace','GET',null,result.cookie)).status,200);
 assert.equal((await raw(h.env,'/api/staff','GET',null,result.cookie)).body.users[0].mfaMethod,'email');
 assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code},login.cookie)).status,401);
 const staff=await invite(h,result,'officer@example.test','security');assert.equal(staff.body.user.mfaMethod,null);
 assert.equal((await raw(h.env,'/api/staff','GET',null,staff.cookie)).status,403);
 // Explicit opt-in can be revoked server-side; email-verified sessions then fail closed.
 h.env.CHIEF_EMAIL_OTP_ENABLED='false';assert.equal((await raw(h.env,'/api/workspace','GET',null,result.cookie)).status,401);
});
test('email OTP challenge replacement, expiry, per-account rate limits and replay protection',async t=>{
 const h=await harness(t),{login,code}=await emailOwner(h);
 const newer=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal(newer.status,200);
 const latest=h.sent.at(-1).text.match(/verification code is: (\d{6})/)[1];
 assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code},login.cookie)).status,401);
 const both=await Promise.all([raw(h.env,'/api/auth/mfa/complete','POST',{code:latest},newer.cookie),raw(h.env,'/api/auth/mfa/complete','POST',{code:latest},newer.cookie)]);
 assert.equal(both.filter(r=>r.status===200).length,1);
 const third=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal(third.status,200);
 const current=h.sent.at(-1).text.match(/verification code is: (\d{6})/)[1];
 h.env.db.prepare("UPDATE auth_challenges SET expires_at=? WHERE method='email' AND used_nonce IS NULL").run(Date.now()-1);
 assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:current},third.cookie)).status,401);
 assert.equal((await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password})).status,429);
});
test('email code failures do not issue credentials, incorrect passwords send no email, and enrolled TOTP remains required',async t=>{
 const h=await harness(t),admin=await owner(h);h.env.CHIEF_EMAIL_OTP_ENABLED='true';
 const count=h.sent.length;
 const login=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal(login.status,200);assert.equal(login.body.mfaMethod,'authenticator');assert.equal(h.sent.length,count);
 assert.equal((await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password:'incorrect'})).status,401);assert.equal(h.sent.length,count);
 assert.equal((await raw(h.env,'/api/workspace','GET',null,admin.cookie)).status,200);
});
test('email OTP provider failure clears the challenge and does not issue a pre-authentication cookie',async t=>{
 const h=await harness(t),{login}=await emailOwner(h);
 globalThis.fetch=async()=>Response.json({message:'Provider failure test'},{status:403});
 const result=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});assert.equal(result.status,502);assert.equal(result.cookie,'');
 assert.equal(h.env.db.prepare("SELECT COUNT(*) AS n FROM auth_challenges WHERE method='email'").get().n,0);
 assert.equal(h.env.db.prepare("SELECT state FROM auth_mail_events WHERE purpose='chief-email-otp' ORDER BY created_at DESC LIMIT 1").get().state,'Failed');
 assert.equal((await raw(h.env,'/api/workspace','GET',null,login.cookie)).status,401);
});
test('email OTP verification stops after five incorrect submissions even with a correct latest code',async t=>{
 const h=await harness(t),{login,code}=await emailOwner(h);
 const wrong=code==='000000'?'111111':'000000';
 for(let i=0;i<5;i++)assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:wrong},login.cookie)).status,400);
 assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code},login.cookie)).status,401);
 const second=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});
 const latest=h.sent.at(-1).text.match(/verification code is: (\d{6})/)[1];
 const miss=latest==='000000'?'111111':'000000';
 for(let i=0;i<5;i++)assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:miss},second.cookie)).status,400);
 const third=await raw(h.env,'/api/auth/login','POST',{email:adminEmail,password});
 assert.equal((await raw(h.env,'/api/auth/mfa/complete','POST',{code:h.sent.at(-1).text.match(/verification code is: (\d{6})/)[1]},third.cookie)).status,429);
});

test('Gmail API staff delivery uses send-only OAuth and preserves independent Chief Security Resend OTP',async t=>{
 const h=await harness(t);h.env.SECURITY_WORKFLOWS_ENABLED='true';
 Object.assign(h.env,{STAFF_EMAIL_PROVIDER:'gmail',STAFF_GMAIL_SENDER:'staff-sender@gmail.com',STAFF_GMAIL_CLIENT_ID:'fake-client',STAFF_GMAIL_CLIENT_SECRET:'fake-secret',STAFF_GMAIL_REFRESH_TOKEN:'fake-refresh'});
 const resend=globalThis.fetch,gmail=[],oauth=[];
 globalThis.fetch=async(url,options)=>{
  if(url==='https://api.resend.com/emails')return resend(url,options);
  if(url==='https://oauth2.googleapis.com/token'){
   const params=new URLSearchParams(options.body);
   assert.equal(params.get('client_id'),'fake-client');assert.equal(params.get('client_secret'),'fake-secret');
   assert.equal(params.get('grant_type'),'refresh_token');assert.equal(params.get('refresh_token'),'fake-refresh');
   oauth.push(url);
   return Response.json({access_token:'fake-access',scope:'https://www.googleapis.com/auth/gmail.send',token_type:'Bearer'});
  }
  assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/staff-sender%40gmail.com/messages/send');
  assert.equal(options.headers.Authorization,'Bearer fake-access');
  const mime=Buffer.from(JSON.parse(options.body).raw,'base64url').toString();
  const [header,body]=mime.split('\r\n\r\n');
  gmail.push({header,text:Buffer.from(body,'base64').toString()});
  return Response.json({id:'gmail-'+gmail.length});
 };
 const {login,code}=await emailOwner(h);
 const chief=await raw(h.env,'/api/auth/mfa/complete','POST',{code},login.cookie);
 assert.equal(chief.status,200);
 const sample=[['David Otieno','security','Security Officer'],['Grace Njeri','reception','Reception Officer'],['Samuel Kiptoo','weighbridge','Weighbridge Supervisor']];
 for(const [name,role,label] of sample){
  const email='staff-sender+'+role+'@gmail.com';
  const r=await raw(h.env,'/api/staff/invite','POST',{name,email,role},chief.cookie);
  assert.equal(r.status,201,JSON.stringify(r.body));
  const {header,text}=gmail.at(-1);
  assert.ok(header.includes('From: Threshold <staff-sender@gmail.com>'));
  assert.ok(header.includes('To: '+email+'\r\n'));
  assert.ok(header.includes('Subject: Threshold invitation: '+name+' - '+label+'\r\n'));
  assert.ok(text.includes('Hello '+name+','));assert.ok(text.includes('as '+label+'.'));assert.ok(text.includes('Login email: '+email));
  const token=text.match(/\/#account-link\/invite\/([a-f0-9]{64})/)[1];
  assert.ok(!JSON.stringify(r.body).includes(token));
  assert.equal((await raw(h.env,'/api/auth/login','POST',{email,password})).status,401);
  assert.equal((await raw(h.env,'/api/auth/complete-link','POST',{token,purpose:'invite',password})).status,200);
  const staff=await raw(h.env,'/api/auth/login','POST',{email,password});
  assert.equal(staff.body.user.role,role);assert.equal(staff.body.user.emailVerified,true);
  assert.equal((await raw(h.env,'/api/staff','GET',null,staff.cookie)).status,403);
 }
 assert.equal(gmail.length,3);assert.equal(oauth.length,3);assert.equal(h.sent.length,2);
 const staffLogin=await raw(h.env,'/api/auth/login','POST',{email:'staff-sender+security@gmail.com',password});
 assert.equal((await raw(h.env,'/api/staff/test-mail','POST',{},staffLogin.cookie)).status,403);
 assert.equal((await raw(h.env,'/api/staff/test-mail','POST',{},chief.cookie)).status,200);
 assert.ok(gmail.at(-1).header.includes('To: staff-sender@gmail.com\r\n'));
 assert.ok(gmail.at(-1).text.includes('No account was created or changed'));
 assert.equal(h.env.db.prepare('SELECT COUNT(*) n FROM auth_accounts').get().n,4);

 assert.equal((await raw(h.env,'/api/auth/recovery','POST',{email:'staff-sender+security@gmail.com'})).status,202);
 assert.ok(gmail.at(-1).text.includes('/#account-link/reset/'));
 assert.equal((await raw(h.env,'/api/auth/recovery','POST',{email:adminEmail})).status,202);
 assert.equal(h.sent.length,3);assert.ok(h.sent.at(-1).text.includes('/#account-link/reset/'));
 const list=await raw(h.env,'/api/staff','GET',null,chief.cookie);
 assert.equal(list.body.emailReady,true);assert.equal(list.body.chiefEmailReady,true);assert.equal(list.body.staffEmailProvider,'gmail');
 assert.ok(!JSON.stringify(list.body).includes('fake-secret'));assert.ok(!JSON.stringify(list.body).includes('fake-refresh'));
 // Long non-ASCII names must render without injected headers or split UTF-8.
 const originalName='Élodie 王 '+ 'Á'.repeat(30)+'\r\nBcc: unwanted@example.test';
 const expectedName=originalName.replace(/\s+/g,' ');
 const unicodeEmail='staff-sender+unicode@gmail.com';
 const unicode=await raw(h.env,'/api/staff/invite','POST',{email:unicodeEmail,name:originalName,role:'reception'},chief.cookie);
 assert.equal(unicode.status,201,JSON.stringify(unicode.body));
 const latest=gmail.at(-1);
 assert.ok(!/\r\nBcc:/i.test(latest.header));
 const lines=latest.header.split('\r\n');
 const subjectLines=lines.slice(lines.findIndex(line=>line.startsWith('Subject: ')),lines.findIndex(line=>line.startsWith('MIME-Version:')));
 assert.ok(subjectLines.every(line=>line.length<=78));
 const encoded=subjectLines.join(' ').match(/=\?UTF-8\?B\?([^?]+)\?=/g);
 const decoded=encoded.map(word=>Buffer.from(word.slice(10,-2),'base64').toString('utf8')).join('');
 assert.equal(decoded,'Threshold invitation: '+expectedName+' - Reception Officer');
 assert.ok(latest.text.includes('Hello '+expectedName+','));
 assert.ok(latest.text.includes('Login email: '+unicodeEmail));

});
test('Gmail sender missing credentials or rejected OAuth never falls back to Resend or exposes tokens',async t=>{
 const h=await harness(t),chief=await owner(h),before=h.sent.length;
 h.env.STAFF_EMAIL_PROVIDER='gmail';
 const invite=()=>raw(h.env,'/api/staff/invite','POST',{name:'Test',email:'staff+test@example.test',role:'reception'},chief.cookie);
 assert.equal((await invite()).status,503);
 assert.equal(h.env.db.prepare("SELECT COUNT(*) n FROM staff_users WHERE email='staff+test@example.test'").get().n,0);
 const status=await raw(h.env,'/api/staff','GET',null,chief.cookie);
 assert.equal(status.body.emailReady,false);assert.equal(status.body.chiefEmailReady,true);
 Object.assign(h.env,{STAFF_GMAIL_SENDER:'staff-sender@gmail.com',STAFF_GMAIL_CLIENT_ID:'fake-client',STAFF_GMAIL_CLIENT_SECRET:'fake-secret',STAFF_GMAIL_REFRESH_TOKEN:'fake-refresh'});
 globalThis.fetch=async url=>{assert.equal(url,'https://oauth2.googleapis.com/token');return Response.json({error:'invalid_grant',error_description:'fake-sensitive-diagnostic'},{status:400});};
 const rejected=await invite();assert.equal(rejected.status,502);assert.ok(!JSON.stringify(rejected.body).includes('fake-sensitive-diagnostic'));
 assert.equal(h.env.db.prepare("SELECT COUNT(*) n FROM auth_tokens WHERE user_id IN (SELECT id FROM staff_users WHERE email='staff+test@example.test')").get().n,0);
 assert.equal(h.env.db.prepare("SELECT state FROM auth_mail_events WHERE purpose='invite'").get().state,'Failed');
 assert.equal(h.sent.length,before);
 globalThis.fetch=async url=>{assert.equal(url,'https://oauth2.googleapis.com/token');return Response.json({access_token:'fake-access',scope:'https://mail.google.com/'});};
 assert.equal((await invite()).status,502);
 assert.equal(h.sent.length,before);
});

test('Resend invitations include the verified staff identity and assigned role without header controls',async t=>{
 const h=await harness(t);h.env.SECURITY_WORKFLOWS_ENABLED='true';const chief=await owner(h);
 const email='staff@example.test',name='Mary\r\nWambui';
 const r=await raw(h.env,'/api/staff/invite','POST',{email,name,role:'weighbridge'},chief.cookie);
 assert.equal(r.status,201,JSON.stringify(r.body));const msg=h.sent.at(-1);
 assert.equal(msg.subject,'Threshold invitation: Mary Wambui - Weighbridge Supervisor');
 assert.ok(msg.text.includes('Hello Mary Wambui,'));assert.ok(msg.text.includes('Login email: '+email));assert.ok(msg.text.includes('Weighbridge Supervisor'));
 const code=h.token('invite');assert.equal((await raw(h.env,'/api/auth/complete-link','POST',{purpose:'invite',token:code,password})).status,200);
 assert.equal((await raw(h.env,'/api/auth/login','POST',{email,password})).body.user.role,'weighbridge');
});
