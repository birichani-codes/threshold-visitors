// Explicit maintenance import into an empty PostgreSQL database; never overwrites records.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {openStorage} from './storage.mjs';
const sourcePath=process.argv[2];
if(!sourcePath||!process.env.DATABASE_URL||process.env.MIGRATION_SOURCE_STOPPED!=='true')throw Error('Stop source writes, back up the SQLite file, set DATABASE_URL and MIGRATION_SOURCE_STOPPED=true, then run npm run storage:import -- /path/to/backup.sqlite.');
if(!/^[a-f0-9]{64}$/i.test(process.env.DATA_ENCRYPTION_KEY||''))throw Error('Set the existing DATA_ENCRYPTION_KEY. Do not generate a different key for migrated records.');
const source=new DatabaseSync(sourcePath,{readOnly:true}),target=await openStorage(),skip=new Set(['staff_sessions','staff_resets','auth_tokens','auth_challenges','auth_session_details']);
const tables=readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort().flatMap(n=>[...readFileSync('drizzle/'+n,'utf8').matchAll(/CREATE TABLE\s+([a-z_]+)/g)].map(m=>m[1]));
try{const commands=[],counts=[];for(const table of tables){if((await target.DB.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n!==0)throw Error('Target database must be empty. Import aborted before copying records.');}
 source.exec('BEGIN');for(const table of tables){if(skip.has(table)||!source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;const rows=source.prepare('SELECT * FROM '+table).all();for(const row of rows){const keys=Object.keys(row);if(keys.some(k=>!/^[a-z_]+$/.test(k)))throw Error('Unexpected source column.');commands.push(target.DB.prepare('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').bind(...keys.map(k=>row[k])));}counts.push([table,rows.length]);}
 commands.push(target.DB.prepare("UPDATE staff_users SET status='suspended' WHERE id LIKE 'demo-%'"),target.DB.prepare("INSERT OR IGNORE INTO auth_accounts(user_id) SELECT id FROM staff_users WHERE id NOT LIKE 'demo-%'"));await target.DB.batch(commands);source.exec('COMMIT');for(const [table,count]of counts)console.log(table+': '+count+' records imported');console.log('Import complete. Old sessions and reset links were not imported. Existing account passwords and encrypted operational records are preserved; verify email before real account use.');
}finally{source.close();await target.close();}
