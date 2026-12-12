import {mkdir,readFile,writeFile,cp,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
const page=await readFile('ui/index.html','utf8'),css=await readFile('ui/style.css','utf8'),js=(await readFile('ui/app.js','utf8'))+'\n'+(await readFile('ui/features/sms-ui.js','utf8'))+'\n'+(await readFile('ui/features/registration.js','utf8'))+'\n'+(await readFile('ui/features/reception.js','utf8'))+'\n'+(await readFile('ui/features/fleet.js','utf8'))+'\n'+(await readFile('ui/features/fleet-tracking.js','utf8'))+'\nstart();',worker=(await readFile('worker/index.js','utf8')).replace('/* SERVER_HELPERS */',(await readFile('worker/crypto.js','utf8'))+'\n'+(await readFile('worker/sms.js','utf8'))+'\n'+(await readFile('worker/reception.js','utf8'))+'\n'+(await readFile('worker/fleet.js','utf8')));
await writeFile('dist/server/index.js',worker.replace('__HTML__',JSON.stringify(page.replace('/* APP_STYLE */',css).replace('/* APP_SCRIPT */',js))));
await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/drizzle',{recursive:true});
console.log('Built Threshold Worker and migrations.');
