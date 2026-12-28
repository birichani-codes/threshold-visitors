// Dependency-free, paginated PDF 1.4 export; never sends report data to a third party.
const pdfWinAnsi={'€':128,'‚':130,'ƒ':131,'„':132,'…':133,'†':134,'‡':135,'ˆ':136,'‰':137,'Š':138,'‹':139,'Œ':140,'Ž':142,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'˜':152,'™':153,'š':154,'›':155,'œ':156,'ž':158,'Ÿ':159};
function pdfString(value){
 let out='';
 for(const c of String(value??'')){const cp=c.codePointAt(0),n=pdfWinAnsi[c]??cp;if(n===40||n===41||n===92)out+='\\'+c;else if(n>=32&&n<=126)out+=c;else if(n>=160&&n<=255||Object.hasOwn(pdfWinAnsi,c))out+='\\'+n.toString(8).padStart(3,'0');else if(/\s/.test(c))out+=' ';else out+='[U+'+cp.toString(16).toUpperCase()+']';}
 return '('+out+')';
}
const pdfNormal=v=>String(v??'').replace(/\r\n?/g,'\n').replace(/\t/g,' ').replace(/[\x00-\x08\x0B-\x1F\x7F]/g,'').split('').join('');
function pdfWidth(s,size){return [...s].reduce((n,c)=>n+('ilI.,:;!|\' '.includes(c)?0.29:'MW@%'.includes(c)?0.91:/[A-Z]/.test(c)?0.70:c.codePointAt(0)>255&&!Object.hasOwn(pdfWinAnsi,c)?4.7:0.57),0)*size;}
function pdfWrap(value,max,size){
 const lines=[];for(const segment of pdfNormal(value).split('\n')){
  let line='';for(const word of segment.split(/\s+/)){if(!word)continue;
   const joined=line?line+' '+word:word;if(pdfWidth(joined,size)<=max){line=joined;continue;}
   if(line){lines.push(line);line='';}
   for(const ch of word){if(line&&pdfWidth(line+ch,size)>max){lines.push(line);line='';}line+=ch;}
  }lines.push(line);
 }return lines.length?lines:[''];
}
function buildReportPdf(title,rows,{generated='Africa/Nairobi (EAT)',subtitle='',sections=false}={}){
 const W=842,H=595,M=34,WIDTH=W-2*M,LOW=48,FS=9,LINE=12;
 const pages=[];let commands=[],y=0,section='',headers=[];
 const rgb=(r,g,b)=>[r,g,b].join(' ');
 const text=(x,y,value,size=FS,bold=false,color='0.13 0.19 0.17')=>commands.push(`BT /${bold?'F2':'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${pdfString(value)} Tj ET`);
 const rect=(x,y,w,h,color)=>commands.push(`${color} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
 function startPage(){
  if(commands.length)pages.push(commands);
  commands=[];rect(0,H-8,W,8,'0.15 0.32 0.26');
  text(M,H-29,'THRESHOLD  /  SECURITY OPERATIONS',10,true,'0.15 0.32 0.26');
  text(M,H-51,title,18,true);
  text(M,H-68,'Generated: '+generated,9);
  y=H-85;
  for(const l of pdfWrap(subtitle,WIDTH,9).slice(0,4)){text(M,y,l,9);y-=12;}
  y-=8;
 }
 function footer(index,total){return `0.76 0.81 0.78 RG ${M} 37 m ${W-M} 37 l S\nBT /F1 8 Tf 0.25 0.32 0.29 rg 1 0 0 1 ${M} 25 Tm (Confidential - authorized security use only) Tj ET\nBT /F1 8 Tf 0.25 0.32 0.29 rg 1 0 0 1 ${W-114} 25 Tm (Page ${index} of ${total}) Tj ET`;}
 function tableHeader(){
  if(section){text(M,y,section,10,true);y-=16;}
  const cw=WIDTH/headers.length,wrapped=headers.map(h=>pdfWrap(h,cw-12,FS));
  const height=Math.max(...wrapped.map(l=>l.length))*LINE+10;
  rect(M,y-height,WIDTH,height,'0.15 0.32 0.26');
  wrapped.forEach((lines,i)=>lines.forEach((l,j)=>text(M+i*cw+6,y-13-j*LINE,l,FS,true,'1 1 1')));
  y-=height;
 }
 function tableRows(cols,data,label){
  headers=cols;section=label;
  if(y<LOW+100)startPage();
  tableHeader();
  if(!data.length){text(M+6,y-18,'No records for the selected period.',9);y-=30;return;}
  const cw=WIDTH/headers.length;
  data.forEach((row,index)=>{
   const cells=row.map(v=>pdfWrap(v,cw-12,FS));let offset=0,lines=Math.max(1,...cells.map(a=>a.length));
   while(offset<lines){
    const max=Math.floor((y-LOW-10)/LINE);
    if(max<1){startPage();tableHeader();continue;}
    const take=Math.min(max,lines-offset),height=take*LINE+10;
    rect(M,y-height,WIDTH,height,index%2?'0.95 0.97 0.95':'0.99 0.99 0.98');
    cells.forEach((ls,i)=>ls.slice(offset,offset+take).forEach((l,j)=>text(M+i*cw+6,y-13-j*LINE,l)));
    y-=height;offset+=take;
    if(offset<lines){startPage();tableHeader();}
   }
  });y-=18;
 }
 function table(headers,data,label=''){
  if(headers.length<=6){tableRows(headers,data.map(r=>headers.map((_,i)=>r[i]??'')),label);return;}
  // Wide exports repeat the primary record key in each column group. No columns are dropped.
  const groups=[];for(let i=1;i<headers.length;i+=5)groups.push([0,...Array.from({length:Math.min(5,headers.length-i)},(_,j)=>i+j)]);
  groups.forEach((g,i)=>{if(i)startPage();tableRows(g.map(j=>headers[j]),data.map(r=>g.map(j=>r[j]??'')),(label?label+' - ':'')+'Field group '+(i+1)+' of '+groups.length);});
 }
 startPage();
 if(sections){let block=[];const groups=[];for(const row of rows){if(row.length)block.push(row);else if(block.length){groups.push(block);block=[];}}if(block.length)groups.push(block);
  groups.forEach((g,i)=>{const count=Math.max(...g.map(r=>r.length));if(i===0){tableRows(['Detail','Value','Additional detail','Time zone'].slice(0,Math.min(4,count)),g,'Report details');}
   else if(g.every(r=>r.length===g[0].length)&&g.length>1)table(g[0],g.slice(1));
   else tableRows(Array.from({length:Math.min(6,count)},(_,j)=>j===0?'Detail':'Value '+j),g,'Notes and follow-up');});
 }else if(rows.length)table(rows[0],rows.slice(1));else tableRows(['Report'],[],'');
 pages.push(commands);const objects=['','<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
 const kids=[];
 pages.forEach((lines,i)=>{
  const stream=lines.join('\n')+'\n'+footer(i+1,pages.length)+'\n',pageNo=objects.length,contentNo=pageNo+1;
  kids.push(pageNo+' 0 R');objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNo} 0 R >>`);
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
 });
 objects[2]=`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
 let pdf='%PDF-1.4\n',offsets=[0];for(let i=1;i<objects.length;i++){offsets.push(pdf.length);pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const xref=pdf.length;pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return new TextEncoder().encode(pdf);
}
function reportFile(name,rows,format,options={}){
 const file=format==='pdf'?new Blob([buildReportPdf(options.title||name.replace(/^threshold-/,'').replace(/-/g,' '),rows,{...options,generated:new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(new Date())+' EAT'})],{type:'application/pdf'}):new Blob(['\uFEFF'+rows.map(row=>row.map(value=>'"'+String(value??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=name+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast(format.toUpperCase()+' report exported.');
}
let exportData=null;
function chooseReportFormat(name,rows,options={}){
 exportData={name,rows,options,staffId:currentStaff?.id};
 modal('Export report','<p>Download the selected records in either format.</p><div class="detail-actions"><button type="button" class="button primary" data-action="report-pdf">Download PDF</button><button type="button" class="button" data-action="report-csv">Download CSV</button></div>',null,null);
}
document.addEventListener('click',e=>{const a=e.target.closest('[data-action]')?.dataset.action;if(!['report-pdf','report-csv'].includes(a)||!exportData||!currentStaff||currentStaff.id!==exportData.staffId)return;const {name,rows,options}=exportData;try{reportFile(name,rows,a.slice(7),options);$('#dialog').close();exportData=null;}catch(err){$('#form-error').textContent=err.message;}});
$('#dialog').addEventListener('close',()=>{exportData=null;});
