import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['scripts/build.mjs'],{stdio:'inherit'});
const args=process.argv.slice(2);if(args.includes('--port'))process.env.PORT=args[args.indexOf('--port')+1];if(args.includes('--host'))process.env.HOST=args[args.indexOf('--host')+1];
if(process.env.SITES_MANAGED_LINUX_CONTAINER==='1')process.env.APP_ORIGIN ||= 'http://127.0.0.1:4173';
await import('./serve.mjs');
