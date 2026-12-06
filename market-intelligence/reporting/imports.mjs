import ExcelJS from 'exceljs';
import {inspectArchive} from '../prospect-workbooks.mjs';
import {parse} from 'csv-parse/sync';
import {cleanRecord,fail,hash,importRecords,normalize} from '../research.mjs';
import {accessFor,scopePath} from '../assignments.mjs';

const kinds=['historical','forecast','trends','menu','competitor','geographic','sales','support'];
const dimensions=['industry','category','product','variety'];
const columns={
  keyword:['keyword','search term','query'],volume:['avg. monthly searches','avg monthly searches','average monthly searches','volume'],
  country:['country','search country'],state:['state','search state','region'],city:['city','search city'],suburb:['suburb','search suburb'],
  latitude:['latitude','search latitude'],longitude:['longitude','search longitude'],
  geo:['location','geography','origin','search origin'], period:['period','month'], change:['three month change','3 month change','change'],
  yoy:['yoy change','year-over-year change','yoy'],competition:['competition'],share:['ad impression share','share'],
  low:['top of page bid (low range)','low'],high:['top of page bid (high range)','high'],destination:['destination'],
  evidence:['evidence','notes','url','reference'],score:['score','relative interest','interest'],price:['price','price aud'],
  competitor:['competitor','business name'],availability:['availability','available'],vendors:['vendors','seller count'],
  units:['units','units sold'],revenue:['revenue','revenue aud','sales aud'],reportedPeriod:['date range'],
};
function decode(encoded) {
  const original=Buffer.from(encoded,'base64');
  if (original.length>4_000_000 || !original.length) fail('Choose a CSV, TSV or XLSX under 4 MB.');
  const utf16=original[0]===255 && original[1]===254;
  return {original,text:original.toString(utf16?'utf16le':'utf8').replace(/^\uFEFF/,'')};
}
async function workbookRows(original) {
  await inspectArchive(original);
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(original);
  const [sheet]=workbook.worksheets;
  if (!sheet || sheet.rowCount>5020 || sheet.columnCount>250) fail('Workbook exceeds the supported row or column limit.');
  const rows=[];
  sheet.eachRow(row=>{
    const values=Array.from({length:row.cellCount},(_,index)=>{
      const cell=row.getCell(index+1);
      if (cell.type===ExcelJS.ValueType.Formula) return '';
      if (cell.value instanceof Date) return cell.value.toISOString().slice(0,7);
      return cell.text.trim();
    });
    rows.push(values);
  });
  return rows;
}
export async function stageImport(body) {
  if (!kinds.includes(body.kind)) fail('Choose a research classification.');
  if (typeof body.file!=='string' || body.file.length>5_400_000 || !/^[a-z0-9+/]+={0,2}$/i.test(body.file)) fail('Choose a CSV, TSV or XLSX under 4 MB.');
  const {original,text}=decode(body.file);
  const source=typeof body.name==='string'?body.name.split(/[\\/]/).at(-1).replace(/[\u0000-\u001f]/g,'').slice(0,150):'research.csv';
  if (!source || !/\.(csv|tsv|txt|xlsx)$/i.test(source)) fail('Choose a CSV, TSV or XLSX file.');
  const delimiter=text.split(/\r?\n/).slice(0,8).some(line=>line.includes('\t'))?'\t':',';
  let table;
  try {
    table=/\.xlsx$/i.test(source)?await workbookRows(original):
      parse(text,{delimiter,relax_column_count:true,skip_empty_lines:true,max_record_size:50000});
  } catch(error) {
    fail(error.status===400?error.message:'The file contains unsupported or malformed research data.');
  }
  const headerIndex=table.findIndex(row=>{
    const names=row.map(normalize);
    if(body.kind==='forecast') return names.includes('estimated impressions') || names.includes('estimated clicks');
    if(body.kind==='historical') return columns.keyword.some(key=>names.includes(key)) && columns.volume.some(key=>names.includes(key));
    if(body.kind==='trends') return columns.keyword.some(key=>names.includes(key)) && columns.score.some(key=>names.includes(key));
    return Object.values(columns).flat().filter(key=>names.includes(key)).length>=2;
  });
  if (headerIndex<0) fail('No matching header was found for the selected research type.');
  const header=table[headerIndex].map(value=>value.trim()), names=header.map(normalize);
  const supplied=table.slice(headerIndex+1);
  if (supplied.length>5000) fail('Import up to 5,000 rows per file.');
  const path=Array.isArray(body.path)?body.path:[];
  const labels=Object.fromEntries(path.map((part,index)=>[dimensions[index],part]));
  const rows=[],quarantine=[];
  for (const [i,input] of supplied.entries()) {
    if (!input.some(value=>value.trim())) continue;
    const parsed=Object.fromEntries(Object.entries(columns).flatMap(([key,aliases])=>{
      const value=input[names.findIndex(name=>aliases.includes(name))]?.trim();
      return value?[[key,value]]:[];
    }));
    const row={...parsed,...labels,kind:body.kind,sourceFile:source,
      source:typeof body.provider==='string' && body.provider.trim()?body.provider.trim().slice(0,150):source,
      geo:parsed.geo || [parsed.suburb,parsed.city,parsed.state,parsed.country].filter(Boolean).join(', ') || body.geo || (body.kind==='forecast'?'Unspecified':''),
      period:parsed.period || body.period || ''};
    try {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.period)) fail('A valid research month is required.');
      for(const [key,limit] of [['latitude',90],['longitude',180]]) {
        if(parsed[key]!==undefined && (!/^-?\d+(?:\.\d+)?$/.test(parsed[key]) || Math.abs(Number(parsed[key]))>limit)) fail('Invalid '+key+'.');
      }
      if (body.kind==='historical' && row.geo==='Unspecified') fail('A historical search origin is required.');
      if (body.kind==='forecast') {
        row.forecast=Object.fromEntries(header.filter(Boolean).map((label,index)=>[label,input[header.indexOf(label)] || '']));
        if (!['Estimated Impressions','Estimated Clicks','Estimated Cost'].some(label=>row.forecast[label]?.trim())) fail('No forecast metrics are present.');
      }
      if (body.kind==='trends' && (parsed.score===undefined || !/^\d{1,3}$/.test(parsed.score) || Number(parsed.score)>100)) fail('Trends score must be 0 to 100.');
      if (body.kind==='sales' && ![parsed.revenue,parsed.units].some(value=>/^\d+(?:\.\d+)?$/.test(value || ''))) fail('Add a reported units or revenue figure.');
      if (['menu','competitor','geographic','sales','support'].includes(body.kind) && !parsed.evidence) fail('A supporting evidence reference is required.');
      rows.push(cleanRecord(row,true).payload);
    } catch(error) {
      quarantine.push({row:headerIndex+i+2,reason:error.message});
    }
  }
  return {source,original,rows,quarantine,path};
}

export function addResearchImportRoutes(app,{pool,write}) {
  app.get('/api/research-files',async(req,res)=>{
    const items=await pool.query(`SELECT id,filename,owner,result,created_at FROM research_imports
      WHERE $1::boolean OR owner=$2 ORDER BY id DESC LIMIT 100`,[req.staff.admin,req.staff.email]);
    res.json(items.rows);
  });
  app.get('/api/research-files/:id',async(req,res)=>{
    if(!/^[1-9]\d{0,17}$/.test(req.params.id)) return res.sendStatus(404);
    const result=await pool.query(`SELECT filename,original FROM research_imports
      WHERE id=$1 AND ($2::boolean OR owner=$3)`,[req.params.id,req.staff.admin,req.staff.email]);
    if(!result.rowCount) return res.sendStatus(404);
    res.attachment(result.rows[0].filename).type('application/octet-stream').send(result.rows[0].original);
  });
  app.post('/api/research-files',async(req,res)=>{
    const {source,original,rows,quarantine,path}=await stageImport(req.body);
    const result=await write(async db=>{
      const access=await accessFor(db,req.staff);
      access.require(scopePath(path));
      access.requireRows(rows,true);
      const fingerprint=hash(Buffer.concat([original,Buffer.from(JSON.stringify([req.body.kind,path,req.body.geo,req.body.period,req.body.provider]))]));
      const exists=(await db.query('SELECT result FROM research_imports WHERE fingerprint=$1 AND owner=$2',[fingerprint,req.staff.email])).rows[0];
      if (exists && req.body.save===true) return {...exists.result,alreadySaved:true};
      if (req.body.save!==true) return {valid:rows.length,quarantine,preview:rows.slice(0,15)};
      const imported=await importRecords(db,rows,req.staff.email,true);
      const result={...imported,valid:rows.length,quarantine};
      await db.query('INSERT INTO research_imports(fingerprint,owner,filename,original,result) VALUES($1,$2,$3,$4,$5)',
        [fingerprint,req.staff.email,source,original,result]);
      return result;
    });
    res.json(result);
  });
}
