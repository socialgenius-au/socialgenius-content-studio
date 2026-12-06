import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import yauzl from 'yauzl';
import JSZip from 'jszip';
import { fail, hash, normalize } from './research.mjs';

const columns = JSON.parse(readFileSync(new URL('./prospect-columns.json',import.meta.url),'utf8'));
const aliases = new Map(Object.entries({
  ...columns,'Business':'name','Company':'name','Company name':'name','Name':'name',
  'Phone':'phone','Phone number':'phone','Address':'address','Email':'email',
  'Website':'website','Category':'category','Stage':'stage','Notes':'notes','Staff':'workbookStaff',
}).map(([label,key])=>[normalize(label),key]));
const taskStates = new Map(['Not started','In progress','Completed','No results'].map(state=>[normalize(state),state]));
const dateFields = new Set(['lastContact','followup','appointment']);

export function inspectArchive(buffer) {
  return new Promise((resolve,reject)=>{
    yauzl.fromBuffer(buffer,{lazyEntries:true},(error,zip)=>{
      if (error) return reject(error);
      let bytes=0, entries=0;
      const names=new Set();
      zip.on('error',reject);
      zip.on('end',()=>{
        if (!names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) reject(new Error('Invalid workbook.'));
        else resolve();
      });
      zip.on('entry',entry=>{
        bytes+=entry.uncompressedSize;
        entries++;
        if (bytes>24_000_000 || entries>200 || /vbaProject|externalLinks|embeddings/i.test(entry.fileName) ||
            (entry.generalPurposeBitFlag&1)) {
          zip.close();
          reject(new Error('Workbook exceeds import limits or contains linked or embedded content.'));
          return;
        }
        if (names.has(entry.fileName)) {
          zip.close();
          reject(new Error('Workbook contains duplicate archive entries.'));
          return;
        }
        names.add(entry.fileName);
        // Validate actual expanded size before handing the archive to the workbook reader.
        zip.openReadStream(entry,(streamError,stream)=>{
          if (streamError) {
            zip.close();
            reject(streamError);
            return;
          }
          stream.once('error',error=>{zip.close();reject(error);});
          stream.once('end',()=>zip.readEntry());
          stream.resume();
        });
      });
      zip.readEntry();
    });
  });
}

function columnName(number) {
  let name='';
  for (let index=number;index>0;index=Math.floor((index-1)/26)) {
    name=String.fromCharCode(65+(index-1)%26)+name;
  }
  return name;
}

async function repairLegacyCells(buffer) {
  const archive=await JSZip.loadAsync(buffer);
  let repaired=false;
  for (const file of archive.file(/^xl\/worksheets\/sheet\d+\.xml$/)) {
    const xml=await file.async('string');
    const fixed=xml.replace(/(<row r="(\d+)">)([\s\S]*?)(<\/row>)/g,(whole,open,number,cells,close)=>{
      let column=0;
      const body=cells.replace(/<c t="inlineStr">/g,()=>'<c r="'+columnName(++column)+number+'" t="inlineStr">');
      return open+body+close;
    });
    if (fixed!==xml) {
      archive.file(file.name,fixed);
      repaired=true;
    }
  }
  if (!repaired) throw new Error('No legacy cells to repair.');
  return archive.generateAsync({type:'nodebuffer',compression:'STORE'});
}

function valueOf(cell,key) {
  let value=cell.value;
  if (value instanceof Date && dateFields.has(key)) return value.toISOString().slice(0,key==='appointment'?16:10);
  if (typeof value==='object' && value) {
    if ('formula' in value || 'sharedFormula' in value) value=value.result;
    else if ('hyperlink' in value && /url|website|facebook|instagram/i.test(key)) value=value.hyperlink;
    else if ('richText' in value) value=value.richText.map(item=>item.text).join('');
    else value=value.text;
  }
  return ['string','number','boolean'].includes(typeof value) ? String(value).trim().slice(0,12000) : '';
}

function sheetRows(sheet,headerMatcher,consume) {
  let headers;
  sheet.eachRow(row=>{
    if (!headers) {
      const candidate=new Map();
      row.eachCell((cell,index)=>{
        const key=headerMatcher(normalize(valueOf(cell,'')));
        if (key) candidate.set(index,key);
      });
      if (candidate.size) headers=candidate;
      return;
    }
    const values=Object.fromEntries([...headers].map(([index,key])=>[key,valueOf(row.getCell(index),key)]));
    consume(values,headers);
  });
}

function headerColumns(sheet) {
  for (let index=1;index<=Math.min(sheet.rowCount,12);index++) {
    const keys=[];
    sheet.getRow(index).eachCell(cell=>{
      const key=aliases.get(normalize(valueOf(cell,'')));
      if (key) keys.push(key);
    });
    if (keys.includes('name')) return index;
  }
  return 0;
}

function importRows(sheet,staff) {
  const header=headerColumns(sheet);
  if (!header) return [];
  const columns=new Map();
  sheet.getRow(header).eachCell((cell,index)=>{
    const key=aliases.get(normalize(valueOf(cell,'')));
    if (key && ![...columns.values()].includes(key)) columns.set(index,key);
  });
  const rows=[];
  sheet.eachRow((row,index)=>{
    if (index<=header) return;
    const values=Object.fromEntries([...columns].map(([column,key])=>[key,valueOf(row.getCell(column),key)]));
    if (!values.name) return;
    if (values.workbookStaff && normalize(values.workbookStaff)!==normalize(staff)) fail('The workbook belongs to a different staff workspace. Select the staff name shown in the workbook.');
    delete values.workbookStaff;
    if (values.consent==='Opted out') values.stage='Do not contact';
    if (['Ready to contact','Contacted'].includes(values.stage) &&
        (!['Express consent','Inferred – documented basis'].includes(values.consent) || !values.consentEvidence)) {
      // Leave the recorded contact history intact. Unverified outreach stays on hold.
      values.stage=values.stage==='Contacted'?'Contacted':'Awaiting consent';
      values.consent='Unknown – hold outreach';
    }
    rows.push({ ...values,staff,id:randomUUID().replaceAll('-',''),updated:new Date().toISOString() });
    if (rows.length>5000) fail('Import up to 5,000 prospects per workbook.');
  });
  return rows;
}

function matchTasks(sheet,staff,assignments) {
  const byLabel=new Map(Object.entries(assignments).flatMap(([zone,rows])=>rows.map(([suburb,id,industry])=>[
    [zone,suburb,industry].map(normalize).join('|'),[staff,zone,suburb,id].join('|'),
  ])));
  const tasks=Object.create(null);
  const headers=new Set(['zone','suburb','industry','status','notes']);
  sheetRows(sheet,label=>headers.has(label)?label:undefined,row=>{
    const key=byLabel.get([row.zone || '',row.suburb || '',row.industry || ''].map(normalize).join('|'));
    const status=taskStates.get(normalize(row.status || ''));
    if (key && status && (status!=='Not started' || row.notes)) tasks[key]={status,note:row.notes || ''};
  });
  return tasks;
}

export async function parseWorkbook(input,staff,assignments) {
  if (typeof input!=='string' || input.length>7_000_000 || !/^[a-z0-9+/]+={0,2}$/i.test(input)) fail('Choose an Excel .xlsx file under 5 MB.');
  const buffer=Buffer.from(input,'base64');
  if (!buffer.length || buffer.length>5_000_000) fail('Choose an Excel .xlsx file under 5 MB.');
  const options={ignoreNodes:['dataValidations','conditionalFormatting','extLst','tableParts','drawing']};
  let workbook=new ExcelJS.Workbook();
  try {
    await inspectArchive(buffer);
    try {
      await workbook.xlsx.load(buffer,options);
    } catch {
      workbook=new ExcelJS.Workbook();
      await workbook.xlsx.load(await repairLegacyCells(buffer),options);
    }
  } catch {
    fail('Could not read this workbook. Upload an .xlsx under 5 MB without embedded files or external links.');
  }
  const master=workbook.worksheets.find(sheet=>['all prospects','prospects','prospect register'].includes(normalize(sheet.name)) && headerColumns(sheet))
    || workbook.worksheets.find(sheet=>headerColumns(sheet));
  const progress=workbook.worksheets.find(sheet=>['work progress','search progress'].includes(normalize(sheet.name)));
  return {
    buffer,fingerprint:hash(buffer),records:master?importRows(master,staff):[],
    tasks:progress?matchTasks(progress,staff,assignments):{},
  };
}

export function prospectKeys(row) {
  const clean=value=>normalize(value || '').replace(/[^\p{Letter}\p{Number}]/gu,'');
  const location=clean(row.suburb || row.postcode || row.address);
  const phone=(row.phone || '').replace(/\D/g,'').replace(/^61(?=\d{9}$)/,'0');
  const keys=[];
  if (location) keys.push('name:'+clean(row.name)+'|'+location);
  if (row.address) keys.push('address:'+clean(row.name)+'|'+clean(row.address));
  if (phone) keys.push('phone:'+phone);
  if (row.email) keys.push('email:'+normalize(row.email));
  if (!keys.length) keys.push('name:'+clean(row.name));
  return keys;
}
