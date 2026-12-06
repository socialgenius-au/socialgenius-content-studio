import { readFile } from 'node:fs/promises';
import {fail} from './research.mjs';
import { parseWorkbook, prospectKeys } from './prospect-workbooks.mjs';

const staffNames = new Set(['Sameena','Khudsia','Iqra']);
const taskStates = new Set(['Not started','In progress','Completed','No results']);
const taskKey = /^(Sameena|Khudsia|Iqra)\|Zone [1-9]\|[^|]{1,100}\|\d{1,3}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validate(state) {
  if (!object(state) || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
      !object(state.tasks) || !Array.isArray(state.records) || state.records.length > 20000 ||
      Object.keys(state.tasks).length > 12000) fail('Invalid prospecting workspace.');
  const ids = new Set();
  for (const entry of state.records) {
    if (!object(entry) || typeof entry.id !== 'string' || !/^[a-z0-9]{1,80}$/.test(entry.id) ||
        ids.has(entry.id) || !staffNames.has(entry.staff) ||
        typeof entry.name !== 'string' || !entry.name.trim() ||
        Object.keys(entry).length > 70 ||
        Object.entries(entry).some(([key,value]) =>
          !/^[A-Za-z][A-Za-z0-9]{0,30}$/.test(key) || typeof value !== 'string' || value.length > 12000)) {
      fail('A prospect is invalid or occurs more than once.');
    }
    ids.add(entry.id);
  }
  for (const [key,task] of Object.entries(state.tasks)) {
    if (!taskKey.test(key) || !object(task) || !taskStates.has(task.status) ||
        (task.note !== undefined && (typeof task.note !== 'string' || task.note.length > 12000))) {
      fail('A search progress record is invalid.');
    }
  }
}

async function assignmentsFor(staff) {
  const file=new URL('./assignments/prospect-assignments-'+staff.toLowerCase()+'.json',import.meta.url);
  return JSON.parse(await readFile(file,'utf8'));
}

function fileNameOf(value) {
  if (typeof value!=='string' || !value.toLowerCase().endsWith('.xlsx')) fail('Choose an Excel .xlsx file.');
  const name=value.split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f]/g,'').trim();
  if (!name || name.length>180) fail('Use a filename under 180 characters.');
  return name;
}

async function storeWorkbook(pool,staff,name,parsed,email) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const {rows:[current]}=await db.query('SELECT revision,records,tasks FROM prospect_workspace WHERE singleton FOR UPDATE');
    const existing=await db.query('SELECT id FROM prospect_workbooks WHERE staff_name=$1 AND fingerprint=$2',[staff,parsed.fingerprint]);
    if (existing.rowCount) {
      await db.query('COMMIT');
      return {alreadySaved:true,imported:0,duplicates:0,progress:0};
    }

    const seen=new Set(current.records.filter(row=>row.staff===staff).flatMap(prospectKeys));
    const added=[];
    for (const row of parsed.records) {
      const keys=prospectKeys(row);
      if (keys.some(key=>seen.has(key))) continue;
      keys.forEach(key=>seen.add(key));
      added.push(row);
    }
    const newTasks=Object.fromEntries(Object.entries(parsed.tasks).filter(([key])=>!(key in current.tasks)));
    const progress=Object.keys(newTasks).length;
    const records=[...current.records,...added];
    const tasks={...current.tasks,...newTasks};
    validate({revision:current.revision,records,tasks});
    // Keep the central copy and its existing edit revision when only a file is archived.
    if (added.length || progress) {
      await db.query(`UPDATE prospect_workspace SET revision=revision+1, records=$1::jsonb, tasks=$2::jsonb,
        updated_by=$3,updated_at=now() WHERE singleton`,[JSON.stringify(records),JSON.stringify(tasks),email]);
    }
    await db.query(`INSERT INTO prospect_workbooks(staff_name,file_name,fingerprint,workbook,imported_records,imported_tasks,uploaded_by)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[staff,name,parsed.fingerprint,parsed.buffer,added.length,progress,email]);
    await db.query('COMMIT');
    return {alreadySaved:false,imported:added.length,duplicates:parsed.records.length-added.length,progress};
  } catch(error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

export function addProspectingRoutes(app,pool) {
  app.get('/api/prospecting/assignments',async (req,res)=>{
    const entries=await Promise.all([...staffNames].map(async name=>[name,await assignmentsFor(name)]));
    res.json(Object.fromEntries(entries));
  });

  app.get('/api/prospecting/workbooks',async (req,res)=>{
    const result=await pool.query(`SELECT id,staff_name,file_name,imported_records,imported_tasks,uploaded_at
      FROM prospect_workbooks ORDER BY uploaded_at DESC,id DESC`);
    res.json(result.rows);
  });

  app.get('/api/prospecting/workbooks/:id',async (req,res)=>{
    if (!/^[1-9]\d{0,17}$/.test(req.params.id)) return res.sendStatus(404);
    const result=await pool.query('SELECT file_name,workbook FROM prospect_workbooks WHERE id=$1',[req.params.id]);
    if (!result.rowCount) return res.sendStatus(404);
    const row=result.rows[0];
    res.attachment(row.file_name).send(row.workbook);
  });

  app.post('/api/prospecting/workbooks',async (req,res)=>{
    const {staff,file}=req.body;
    if (!staffNames.has(staff)) fail('Select a staff workspace.');
    const name=fileNameOf(req.body.name);
    const parsed=await parseWorkbook(file,staff,await assignmentsFor(staff));
    res.json(await storeWorkbook(pool,staff,name,parsed,req.staff.email));
  });

  app.get('/api/prospecting',async (req,res)=>{
    const result=await pool.query('SELECT revision,records,tasks FROM prospect_workspace WHERE singleton');
    res.json(result.rows[0]);
  });

  app.post('/api/prospecting',async (req,res)=>{
    validate(req.body);
    const {revision,records,tasks}=req.body;
    const result=await pool.query(`
      UPDATE prospect_workspace
      SET revision=revision+1,records=$2::jsonb,tasks=$3::jsonb,updated_by=$4,updated_at=now()
      WHERE singleton AND revision=$1
      RETURNING revision,records,tasks`,
      [revision,JSON.stringify(records),JSON.stringify(tasks),req.staff.email]);
    if (!result.rowCount) {
      return res.status(409).json({error:'Another staff member updated the workspace. Copy any unsaved notes, then refresh the page and try again.'});
    }
    res.json(result.rows[0]);
  });
}
