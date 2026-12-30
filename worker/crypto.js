class ApiError extends Error {constructor(status,message){super(message);this.status=status;}}
const encoder=new TextEncoder(),decoder=new TextDecoder();
async function encryptionKey(env){if(!/^[a-f0-9]{64}$/i.test(env.DATA_ENCRYPTION_KEY||''))throw new ApiError(503,'Secure storage is not configured. Contact the administrator.');return crypto.subtle.importKey('raw',Uint8Array.from(env.DATA_ENCRYPTION_KEY.match(/../g),h=>parseInt(h,16)),{name:'AES-GCM'},false,['encrypt','decrypt']);}
function bytesBase64(bytes){let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text);}
async function seal(env,value){const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await encryptionKey(env),encoder.encode(value)));return btoa(String.fromCharCode(...iv))+'.'+bytesBase64(bytes);}
async function unseal(env,value){const [a,b]=value.split('.');return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from(atob(a),x=>x.charCodeAt(0))},await encryptionKey(env),Uint8Array.from(atob(b),x=>x.charCodeAt(0))));}
const masked=value=>'•••• '+value.slice(-4);
const dateKE=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
function required(value,label,max=100){if(typeof value!=='string'||!value.trim()||value.length>max)throw new ApiError(400,`${label} is required (maximum ${max} characters).`);return value.trim();}
function optional(value,label,max=100){if(value==null||value==='')return '';if(typeof value!=='string'||value.length>max)throw new ApiError(400,`${label} is too long.`);return value.trim();}
function normalizedPhone(value){let p=String(value||'').replace(/[\s()-]/g,'');if(/^0[17]\d{8}$/.test(p))p='+254'+p.slice(1);else if(/^254[17]\d{8}$/.test(p))p='+'+p;if(!/^\+[1-9]\d{7,14}$/.test(p))return '';return p;}
async function systemEvent(env,actor,action,visitId=null){await env.DB.prepare('INSERT INTO system_events (id, actor, action, visit_id, occurred_at) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(),actor,action,visitId,new Date().toISOString()).run();}

// Use the same inspection rules at every registration point; a printed date is
// not applicable to birth certificates or approved identification exceptions.
const identityDocumentTypes=['National ID','Birth certificate','Passport','Driving licence','Other document'];
function validateDocumentExpiry(type,value,label='Document expiry'){
 const expiry=optional(value,label,10),notApplicable=type==='Birth certificate'||type==='Approved exception';
 if(notApplicable){if(expiry)throw new ApiError(400,label+' is not applicable to '+type+'.');return '';}
 if(!expiry){if(type==='Passport'||type==='Driving licence')throw new ApiError(400,label+' is required for '+type+'.');return '';}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isFinite(Date.parse(expiry+'T00:00:00Z'))||new Date(expiry+'T00:00:00Z').toISOString().slice(0,10)!==expiry||expiry<dateKE(new Date()))throw new ApiError(400,label+' is invalid or has passed.');
 return expiry;
}
