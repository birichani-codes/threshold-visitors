import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync('ui/features/pdf-reports.js','utf8').split('function reportFile(')[0];
const {buildReportPdf,pdfString,pdfWrap}=runInNewContext(code+'\n;({buildReportPdf,pdfString,pdfWrap})',{TextEncoder});
const string=bytes=>Buffer.from(bytes).toString('ascii');
test('PDF output is a real paginated PDF with accurate byte offsets, page count and page size',()=>{
 const rows=[['Reference','Officer','Notes'],...Array.from({length:110},(_,i)=>['REF-'+i,'Officer '+i,'Shift report completed '+i])];
 const pdf=string(buildReportPdf('Duty roster',rows,{generated:'28 Dec 2026 EAT',subtitle:'All stations'}));
 assert.ok(pdf.startsWith('%PDF-1.4\n'));assert.ok(pdf.endsWith('%%EOF\n'));assert.match(pdf,/\/MediaBox \[0 0 842 595\]/);
 const count=Number(pdf.match(/\/Type \/Pages .*?\/Count (\d+)/)[1]);assert.ok(count>=3);
 assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,count);assert.match(pdf,new RegExp('Page '+count+' of '+count));
 const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);assert.equal(pdf.slice(xref,xref+4),'xref');
 const offsets=pdf.slice(xref).split('\n').slice(3).filter(x=>/^\d{10} 00000 n /.test(x));
 offsets.forEach((line,i)=>assert.equal(pdf.slice(Number(line.slice(0,10)),Number(line.slice(0,10))+String(i+1).length+6),(i+1)+' 0 obj'));
 assert.match(pdf,/REF-109/);
});
test('wide reports repeat their key across groups and preserve the final field and long notes',()=>{
 const cols=Array.from({length:27},(_,i)=>'Column '+i);
 const data=cols.map((_,i)=>i===26?'Final field value':i===1?'Long note '.repeat(2000)+'END OF NOTE':'Value '+i);
 const pdf=string(buildReportPdf('Visitor report',[cols,data]));
 assert.match(pdf,/Field group 6 of 6/);assert.match(pdf,/Final field value/);assert.match(pdf,/END OF NOTE/);
 assert.ok((pdf.match(/\(Value 0\)/g)||[]).length>=6);
});
test('empty exports and variable-length summary sections produce printable text',()=>{
 const empty=string(buildReportPdf('Empty report',[['Name','Station']]));
 assert.match(empty,/No records for the selected period/);
 const summary=string(buildReportPdf('Summary',[['Threshold summary','2026-12-01','2026-12-28','EAT'],['Generated','2026-12-28'],[],['Metric','Count'],['Visits',42],[],['Station','Count','Shift'],['Gate A',12,'Night'],[],['Note','All clear']],{sections:true}));
 assert.match(summary,/Report details/);assert.match(summary,/Visits/);assert.match(summary,/Gate A/);assert.match(summary,/All clear/);
});
test('PDF syntax and accented names are escaped and unsupported glyphs are represented visibly',()=>{
 assert.equal(pdfString('A (B) \\ Café'),'(A \\(B\\) \\\\ Caf\\351)');
 assert.match(pdfString('•••• 1234'),/\\225\\225\\225\\225 1234/);
 assert.match(pdfString('你好'),/\[U\+4F60\]\[U\+597D\]/);
 assert.ok(pdfWrap('abcdefghijklmnopqrstuvwxyz',45,9).length>1);
});
