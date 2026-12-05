import { readFile } from 'node:fs/promises';
import {fail} from './research.mjs';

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

export function addProspectingRoutes(app,pool) {
  app.get('/api/prospecting/assignments',async (req,res)=>{
    const entries=await Promise.all([...staffNames].map(async name=>{
      const file=new URL('./assignments/prospect-assignments-'+name.toLowerCase()+'.json',import.meta.url);
      return [name,JSON.parse(await readFile(file,'utf8'))];
    }));
    res.json(Object.fromEntries(entries));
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
