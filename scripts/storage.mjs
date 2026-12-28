import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {dirname,resolve,isAbsolute} from 'node:path';
export function postgresSQL(source){
 let sql=source.trim(),ignore=/^INSERT OR IGNORE /i.test(sql);sql=sql.replace(/^INSERT OR IGNORE /i,'INSERT ');
 sql=sql.replace(/json_extract\(([\w.]+),\s*'\$\.visits\[0\]\.id'\)/g,"($1::jsonb #>> '{visits,0,id}')");
 let quoted=false,out='',index=0;for(let i=0;i<sql.length;i++){const c=sql[i];if(c==="'"){out+=c;if(quoted&&sql[i+1]==="'"){out+=sql[++i];continue;}quoted=!quoted;continue;}out+=c==='?'&&!quoted?'$'+(++index):c;}
 return out+(ignore&&!/ON CONFLICT/i.test(out)?' ON CONFLICT DO NOTHING':'');
}
export function sqliteAdapter(db){let tail=Promise.resolve();const serial=fn=>{const next=tail.then(fn);tail=next.catch(()=>{});return next;};const query=(sql,args,mode)=>{const p=db.prepare(sql);if(mode==='first')return p.get(...args)||null;if(mode==='all')return {results:p.all(...args)};return {meta:{changes:Number(p.run(...args).changes)}};};return {prepare(sql){return {sql,args:[],bind(...args){this.args=args;return this;},first(){return serial(()=>query(this.sql,this.args,'first'));},all(){return serial(()=>query(this.sql,this.args,'all'));},run(){return serial(()=>query(this.sql,this.args,'run'));}};},batch(statements){return serial(()=>{db.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>query(s.sql,s.args,'run'));db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}});}};}
export function postgresAdapter(pool){function statement(sql){return {sql,args:[],bind(...args){this.args=args;return this;},async first(){return (await pool.query(postgresSQL(this.sql),this.args)).rows[0]||null;},async all(){return {results:(await pool.query(postgresSQL(this.sql),this.args)).rows};},async run(){const r=await pool.query(postgresSQL(this.sql),this.args);return {meta:{changes:Number(r.rowCount)}};}};}return {prepare:statement,async batch(statements){const client=await pool.connect();try{await client.query('BEGIN');const result=[];for(const s of statements){const r=await client.query(postgresSQL(s.sql),s.args);result.push({meta:{changes:Number(r.rowCount)}});}await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}};}
// Gate, fleet, visitor and movement checks span different register rows. Hold a
// transaction-scoped advisory lock while those mutations run, even across servers.
// A local queue limits each process to one lock connection (avoids pool starvation).
export function operationalWriteLock(pool){
 let tail=Promise.resolve();
 return fn=>{const run=tail.then(async()=>{
  if(!pool)return fn();
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query("SET LOCAL lock_timeout = '20s'");await client.query('SELECT pg_advisory_xact_lock(76122211)');const result=await fn();await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
 });tail=run.catch(()=>{});return run;};
}
export async function migratePostgres(client){await client.query('SELECT pg_advisory_lock(76122210)');try{await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort()){if((await client.query('SELECT name FROM schema_migrations WHERE name=$1',[name])).rows.length)continue;await client.query('BEGIN');try{if(name==='0009_gate_stations.sql'){const result=await client.query('SELECT data FROM security_operations WHERE id=1');if(result.rows[0]){const data=JSON.parse(result.rows[0].data);for(const g of data.gates||[])if(g.id==='main-gate'&&g.name==='Main gate')g.name='GATE A';for(const [id,label]of [['gate-b','GATE B'],['gate-c','GATE C']])if(!data.gates.some(g=>g.id===id||g.locationId==='main'&&g.name.toUpperCase()===label))data.gates.push({id,locationId:'main',name:label,active:true});await client.query('UPDATE security_operations SET data=$1,revision=revision+1 WHERE id=1',[JSON.stringify(data)]);}}else if(name==='0012_facility_name.sql'){const result=await client.query('SELECT data FROM security_operations WHERE id=1');if(result.rows[0]){const data=JSON.parse(result.rows[0].data),l=data.locations?.find(l=>l.id==='main'&&l.name==='Main reception');if(l){l.name='Facility';await client.query('UPDATE security_operations SET data=$1,revision=revision+1 WHERE id=1',[JSON.stringify(data)]);}}}else{const sql=readFileSync('drizzle/'+name,'utf8').replace(/\bINTEGER\b/g,'BIGINT').replaceAll('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ').replaceAll('CREATE INDEX ','CREATE INDEX IF NOT EXISTS ');await client.query(sql);}await client.query('INSERT INTO schema_migrations(name) VALUES($1)',[name]);await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}}}finally{await client.query('SELECT pg_advisory_unlock(76122210)');}}
// A dedicated demo profile must never open a real database, even if credentials
// accidentally carry over from another Render service.
export function deploymentProfile(env=process.env){
 const production=!!env.RENDER||env.NODE_ENV==='production';
 const profile=env.DEPLOYMENT_PROFILE||(!production&&env.AUTH_MODE==='demo'&&env.DEMO_MODE==='true'?'demo':'real');
 if(!['demo','real'].includes(profile))throw Error('DEPLOYMENT_PROFILE must be demo or real.');
 if(profile==='demo'&&(env.DATABASE_URL||env.DATABASE_PATH||env.PERSISTENT_SQLITE==='true'||env.RESEND_API_KEY||env.AUTH_EMAIL_FROM))throw Error('Isolated demo must not receive database paths, database URLs or account email credentials.');
 return {profile,production,demo:profile==='demo'};
}
function migrateSqlite(db){
 db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY)');
 for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort()){
  if(db.prepare('SELECT name FROM schema_migrations WHERE name=?').get(name))continue;
  db.exec('BEGIN');
  try{db.exec(readFileSync('drizzle/'+name,'utf8').replaceAll('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ').replaceAll('CREATE INDEX ','CREATE INDEX IF NOT EXISTS '));db.prepare('INSERT INTO schema_migrations(name) VALUES(?)').run(name);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
 }
}
export async function openStorage(env=process.env){const {production,demo}=deploymentProfile(env);if(demo){const db=new DatabaseSync(':memory:');migrateSqlite(db);return {DB:sqliteAdapter(db),kind:'demo-memory',withOperationalWrite:operationalWriteLock(),db,close:async()=>db.close()};}if(env.DATABASE_URL){const {Pool,types}=await import('pg');types.setTypeParser(20,value=>Number(value));const url=new URL(env.DATABASE_URL),local=['127.0.0.1','localhost','::1'].includes(url.hostname);const mode=env.PGSSL_MODE||url.searchParams.get('sslmode')||(local?'disable':'verify-full');for(const key of ['sslmode','sslcert','sslkey','sslrootcert'])url.searchParams.delete(key);if(!['disable','require','verify-full'].includes(mode))throw Error('Use PGSSL_MODE=verify-full, require or disable (trusted internal network only).');const pool=new Pool({connectionString:url.toString(),ssl:mode==='disable'?false:{rejectUnauthorized:true,...(env.PGSSL_CA?{ca:env.PGSSL_CA}:{})},max:8,connectionTimeoutMillis:10000});pool.on('error',()=>console.error('PostgreSQL connection interrupted.'));const client=await pool.connect();try{await migratePostgres(client);}finally{client.release();}return {DB:postgresAdapter(pool),kind:'postgres',withOperationalWrite:operationalWriteLock(pool),close:()=>pool.end()};}
 if(production&&(env.PERSISTENT_SQLITE!=='true'||!env.DATABASE_PATH||!isAbsolute(env.DATABASE_PATH)||resolve(env.DATABASE_PATH).startsWith(resolve('.')+'/')))throw Error('Real accounts require DATABASE_URL, or PERSISTENT_SQLITE=true with DATABASE_PATH on an external persistent disk. Free ephemeral SQLite is refused.');
 const path=resolve(env.DATABASE_PATH||'.local/preview.sqlite');mkdirSync(dirname(path),{recursive:true});const db=new DatabaseSync(path);migrateSqlite(db);return {DB:sqliteAdapter(db),kind:'sqlite',withOperationalWrite:operationalWriteLock(),db,close:async()=>db.close()};
}
