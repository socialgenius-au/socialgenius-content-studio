import PDFDocument from 'pdfkit';
import {fileURLToPath} from 'node:url';

const logo=fileURLToPath(new URL('../public/social-genius-logo.png',import.meta.url));
const sans=fileURLToPath(new URL('./fonts/ReportSans.ttf',import.meta.url));
const serif=fileURLToPath(new URL('./fonts/ReportSerif-Bold.ttf',import.meta.url));
const ink='#252017', gold='#9b7128', warm='#fbf8f0', muted='#615746';
const asText=value=>String(value ?? '').replace(/[\u0000-\u001f]/g,' ').slice(0,4500);

export function createPdf(report) {
  const {configuration:config,document:reportBody}=report;
  const doc=new PDFDocument({size:'A4',margin:48,bufferPages:true,info:{Title:asText(report.title),Author:'Social Genius'}});
  doc.registerFont('ReportBody',sans).registerFont('ReportTitle',serif);
  const chunks=[];
  const output=new Promise((resolve,reject)=>{
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);
  });
  const width=499;
  const text=(value,options={})=>doc.text(asText(value),{width, ...options});
  const body=()=>{doc.addPage();doc.rect(0,0,595.28,841.89).fill(warm);doc.x=48;doc.y=65;};
  const heading=(value,size=24)=>{doc.font('ReportTitle').fontSize(size).fillColor(ink);text(value);doc.moveDown(.45);};
  const paragraph=(value)=>{doc.font('ReportBody').fontSize(11).fillColor(ink);text(value,{lineGap:4});doc.moveDown(.5);};
  const reserve=space=>{if (doc.y+space>744) body();};
  doc.rect(0,0,595.28,841.89).fill('#141210');
  doc.rect(48,190,66,3).fill('#dbb76a');
  doc.image(logo,48,57,{fit:[225,100]});
  doc.fillColor('#e5c36b').font('ReportTitle').fontSize(13).text('SOCIAL GENIUS  /  THE POSITIONING PEOPLE',48,218,{width});
  doc.fillColor('#fff7e4').fontSize(38).text(asText(report.title),48,259,{width,lineGap:6});
  doc.moveDown();
  doc.font('ReportBody').fontSize(14).fillColor('#e5c36b');
  text([config.client,config.geography || Object.values(config.places || {}).join(', ') || 'Selected research markets',(config.periodStart ? config.periodStart+' to '+config.period : config.period) || 'All available research periods'].filter(Boolean).join('  /  '));
  doc.fontSize(11).fillColor('#d6c8ac').text(config.classification+'  |  Version '+report.version+'  |  '+new Date(report.createdAt).toISOString().slice(0,10),48,740,{width});
  if (reportBody.sections.length>4) {
    body();
    heading('Contents');
    for (const [i,section] of reportBody.sections.entries()) paragraph(String(i+1).padStart(2,'0')+'   '+section.title);
  }

  function chart(rows) {
    if (!rows?.length) return;
    const maximum=Math.max(1,...rows.map(row=>row.metric.max));
    for (const row of rows) {
      reserve(68);
      doc.fontSize(10).fillColor(ink);
      text(row.keyword+'  |  '+row.volume+' searches/month');
      doc.fontSize(8).fillColor(muted);
      text([row.geo,row.period,row.source].filter(Boolean).join(' · '));
      const start=row.metric.exact?0:row.metric.min/maximum;
      const end=row.metric.max/maximum;
      doc.rect(48,doc.y+4,400,6).fill('#dfd5c0');
      doc.rect(48+400*start,doc.y+4,Math.max(1,400*(end-start)),6).fill(gold);
      doc.y+=18;
    }
  }

  for (const [index,section] of reportBody.sections.entries()) {
    if (config.format==='executive' || index===0) body();
    reserve(155);
    doc.font('ReportTitle').fontSize(10).fillColor(gold);
    text(String(index+1).padStart(2,'0')+'  /  INTELLIGENCE REPORT');
    doc.moveDown(.5);
    heading(section.title);
    if (section.key==='summary') {
      const s=reportBody.summary;
      paragraph(s.verified+' verified readings  /  '+s.keywordCount+' measured keywords  /  '+(s.coverage===null?'coverage unavailable':s.coverage+'% coverage'));
    }
    for (const line of section.lines || []) {reserve(75);paragraph(line);}
    chart(section.chart);
    const chapter={cover:0,summary:0,products:3,supply:5}[section.key];
    const visual=reportBody.visuals?.images?.[chapter];
    if(visual?.sourceUrl){
      reserve(75);
      paragraph('Illustrative photo · '+visual.alt+' · '+visual.credit+' · '+visual.licence);
      text('Open source photograph',{link:visual.sourceUrl,underline:true});
      text('Licence terms',{link:visual.licenseUrl,underline:true});
    }
    if (section.table) {
      for (const row of section.table.rows) {
        reserve(75);
        paragraph(row.join(' · '));
      }
    }
    if(section.illustration==='biryani-commons') {
      reserve(210);
      const asset=fileURLToPath(new URL('../public/positioning-assets/biryani.jpg',import.meta.url));
      const top=doc.y;
      doc.image(asset,48,top,{fit:[225,155]});
      doc.y=top+160;
      paragraph('Illustrative presentation reference · Chinchu.c, Wikimedia Commons, CC BY-SA 4.0 (resized).');
    }
    if (section.comparison?.length) {
      const maximum=Math.max(1,...section.comparison.flatMap(row=>[row.previous,row.current]));
      for(const row of section.comparison) {
        reserve(88);
        doc.font('ReportTitle').fontSize(10).fillColor(ink);
        text(row.keyword+' · '+row.geo);
        for(const [label,value,color] of [['Comparison',row.previous,'#655841'],['Selected period',row.current,gold]]) {
          doc.font('ReportBody').fontSize(8).fillColor(muted);text(label+' · '+value+' monthly searches');
          doc.rect(48,doc.y+3,400,5).fill('#dfd5c0');
          doc.rect(48,doc.y+3,400*value/maximum,5).fill(color);doc.y+=13;
        }
      }
    }
    if (section.bars?.length) {
      const maximum=Math.max(...section.bars.map(row=>row.value),1);
      for (const row of section.bars) {
        reserve(42);
        doc.font('ReportTitle').fontSize(10).fillColor(ink);
        text(row.label+' · '+row.value+' '+section.units);
        doc.rect(48,doc.y+4,400,6).fill('#dfd5c0');
        doc.rect(48,doc.y+4,400*row.value/maximum,6).fill(gold);
        doc.y+=16;
      }
    }
    for (const item of section.callout || []) {
      reserve(90);
      doc.font('ReportTitle').fontSize(10).fillColor(gold);
      text('BUSINESS ACTION');
      paragraph(item);
    }
    if (section.note) {
      reserve(100);
      doc.font('ReportTitle').fontSize(10).fillColor(gold); text('EDITOR NOTE'); paragraph(section.note);
    }
    if (section.refs?.length) {
      reserve(55);
      doc.font('ReportBody').fontSize(8).fillColor(muted);
      text('Observation references · '+[...new Set(section.refs)].slice(0,24).join(', '));
      doc.moveDown(1.5);
    }
    if (section.key==='appendix') {
      const sources=[...new Set(report.evidence.map(row=>row.source).filter(Boolean))];
      for (const source of sources.slice(0,30)) {reserve(65);paragraph('Source · '+source);}
    }
  }
  const pages=doc.bufferedPageRange();
  for (let index=1;index<pages.count;index++) {
    doc.switchToPage(index);
    doc.page.margins.bottom=0;
    doc.font('ReportBody').fillColor(muted).fontSize(8).text('SOCIAL GENIUS  /  MARKET INTELLIGENCE',48,33,{width,lineBreak:false});
    doc.moveTo(48,795).lineTo(547,795).strokeColor('#c9b78f').stroke();
    doc.fillColor(muted).text(config.classification+'   ·   '+(index+1)+' / '+pages.count,48,807,{width,align:'right',lineBreak:false});
  }
  doc.end();
  return output;
}
