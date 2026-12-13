import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import worker from '../dist/server/index.js';
const port=Number(process.env.PORT||5173),origin=new URL(process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||`http://127.0.0.1:${port}`).origin;
const databasePath=resolve(process.env.DATABASE_PATH||'.local/preview.sqlite');mkdirSync(dirname(databasePath),{recursive:true});
let encryptionKey=process.env.DATA_ENCRYPTION_KEY;
if(!encryptionKey){if(process.env.RENDER||process.env.NODE_ENV==='production')throw Error('Set DATA_ENCRYPTION_KEY to a persistent 64-character hexadecimal secret.');try{encryptionKey=readFileSync('.local/encryption-key','utf8');}catch{mkdirSync('.local',{recursive:true});encryptionKey=randomBytes(32).toString('hex');writeFileSync('.local/encryption-key',encryptionKey,{mode:0o600});}}
if(!/^[a-f0-9]{64}$/i.test(encryptionKey))throw Error('DATA_ENCRYPTION_KEY must contain 64 hexadecimal characters.');
const db=new DatabaseSync(databasePath);db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort()){if(db.prepare('SELECT name FROM schema_migrations WHERE name=?').get(name))continue;db.exec('BEGIN');try{// Old local previews have schema but no migration ledger.
 const sql=readFileSync('drizzle/'+name,'utf8').replaceAll('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ').replaceAll('CREATE INDEX ','CREATE INDEX IF NOT EXISTS ');db.exec(sql);db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}}
const DB={prepare(sql){let args=[];return {bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}};}};},async batch(statements){db.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.run());db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}};
const server=createServer(async(req,res)=>{try{if(req.url==='/healthz'&&req.method==='GET'){db.prepare('SELECT 1').get();res.writeHead(200,{'Content-Type':'text/plain'});res.end('ok');return;}const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4200000){res.writeHead(413);res.end('Request too large');return;}chunks.push(chunk);}const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
 // The Node server supplies a fixed deployment scope. Browser-supplied identity
 // headers never grant access: the Worker still requires its staff session.
 headers.set('oai-authenticated-user-id','standalone');headers.delete('oai-authenticated-user-email');const request=new Request(origin+(req.url.startsWith('/')?req.url:'/'),{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});const out=await worker.fetch(request,{DB,DATA_ENCRYPTION_KEY:encryptionKey,DEMO_MODE:process.env.DEMO_MODE||'true'});res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));}catch(error){console.error('Request failed:',error.message);if(!res.headersSent)res.writeHead(500);res.end('Server error');}});
server.listen(port,process.env.HOST||'0.0.0.0',()=>console.log(`Threshold staff server listening on ${port}`));for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(()=>{db.close();process.exit(0);}));
