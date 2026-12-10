import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(process.argv[2])), verbosity: 0 }).promise;
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  const items = (await page.getTextContent()).items.filter(i=>i.str?.trim());
  const hdr = items.find(i=>i.str==='Product Name');
  const hy = hdr ? hdr.transform[5] : null;
  const rows = items.filter(i=> hy!=null && i.transform[5] < hy-1 && (i.transform[4]<128 || i.transform[4]>260) && !i.str.startsWith('Order ID')).sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4]);
  const lines = []; for (const r of rows){ const y=r.transform[5].toFixed(1); const l=lines.find(l=>l.y===y); if(l) l.t+=' | '+r.str; else lines.push({y,t:r.str}); }
  console.log(`p${p} hdr=${hy?.toFixed(1)} ` + lines.map(l=>`[${l.y}] ${l.t}`).join('  '));
}
