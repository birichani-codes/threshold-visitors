import {createServer} from 'node:http';
import {openStorage,deploymentProfile} from './storage.mjs';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import worker from '../dist/server/index.js';
const port=Number(process.env.PORT||5173),origin=new URL(process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||`http://127.0.0.1:${port}`).origin;
const {production,demo}=deploymentProfile();
let encryptionKey=demo?randomBytes(32).toString('hex'):process.env.DATA_ENCRYPTION_KEY;
if(!encryptionKey){if(process.env.RENDER||process.env.NODE_ENV==='production')throw Error('Set DATA_ENCRYPTION_KEY to a persistent 64-character hexadecimal secret.');try{encryptionKey=readFileSync('.local/encryption-key','utf8');}catch{mkdirSync('.local',{recursive:true});encryptionKey=randomBytes(32).toString('hex');writeFileSync('.local/encryption-key',encryptionKey,{mode:0o600});}}
if(!/^[a-f0-9]{64}$/i.test(encryptionKey))throw Error('DATA_ENCRYPTION_KEY must contain 64 hexadecimal characters.');
if(production&&origin.startsWith('http:'))throw Error('Production APP_ORIGIN must use HTTPS.');
const storage=await openStorage(),DB=storage.DB;
const authEnvironment={AUTH_MODE:demo?'demo':'real',DEMO_MODE:demo?'true':'false',DEMO_ISOLATED:demo?'true':'false',DEMO_SEED_DUTY:demo?'true':'false',BOOTSTRAP_ADMIN_EMAIL:process.env.BOOTSTRAP_ADMIN_EMAIL||'birichani.solomon@gmail.com',RESEND_API_KEY:process.env.RESEND_API_KEY,AUTH_EMAIL_FROM:process.env.AUTH_EMAIL_FROM,STAFF_EMAIL_PROVIDER:process.env.STAFF_EMAIL_PROVIDER,STAFF_GMAIL_SENDER:process.env.STAFF_GMAIL_SENDER,STAFF_GMAIL_CLIENT_ID:process.env.STAFF_GMAIL_CLIENT_ID,STAFF_GMAIL_CLIENT_SECRET:process.env.STAFF_GMAIL_CLIENT_SECRET,STAFF_GMAIL_REFRESH_TOKEN:process.env.STAFF_GMAIL_REFRESH_TOKEN,AUTH_PUBLIC_ORIGIN:origin,SECURITY_WORKFLOWS_ENABLED:process.env.SECURITY_WORKFLOWS_ENABLED||'false',CHIEF_EMAIL_OTP_ENABLED:process.env.CHIEF_EMAIL_OTP_ENABLED||'false',SELF_REGISTRATION_ENABLED:process.env.SELF_REGISTRATION_ENABLED||'false'};
const server=createServer(async(req,res)=>{try{if(req.url==='/healthz'&&req.method==='GET'){await DB.prepare('SELECT 1').first();res.writeHead(200,{'Content-Type':'text/plain'});res.end('ok');return;}const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4200000){res.writeHead(413);res.end('Request too large');return;}chunks.push(chunk);}const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
 // The Node server supplies a fixed deployment scope. Browser-supplied identity
 // headers never grant access: the Worker still requires its staff session.
 headers.set('oai-authenticated-user-id','standalone');headers.delete('oai-authenticated-user-email');const request=new Request(origin+(req.url.startsWith('/')?req.url:'/'),{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});const run=()=>worker.fetch(request,{DB,DATA_ENCRYPTION_KEY:encryptionKey,...authEnvironment});const operationalWrite=request.method!=='GET'&&/^\/api\/(workspace|visits|movements|fleet|security|duty)(\/|$)/.test(new URL(request.url).pathname);const out=await (operationalWrite?storage.withOperationalWrite(run):run());res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));}catch(error){console.error('Request failed:',error.message);if(!res.headersSent)res.writeHead(500);res.end('Server error');}});
server.listen(port,process.env.HOST||'0.0.0.0',()=>console.log(`Threshold ${demo?'isolated demo (temporary data)':'real staff'} server listening on ${port}`));for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(async()=>{await storage.close();process.exit(0);}));

