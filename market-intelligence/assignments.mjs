import { cleanRecord, fail, normalize } from './research.mjs';

const dimensions = ['industry','category','product','variety'];
const prefix = (parent,path) => parent.length <= path.length && parent.every((item,i) => item===path[i]);

export function scopePath(labels) {
  if (!Array.isArray(labels) || labels.length > 4 ||
      labels.some(label => typeof label !== 'string' || !label.trim() || label.length > 120)) fail('Select a valid research topic.');
  return labels.map(normalize);
}

export function recordPath(row) {
  const values=[];
  for (const dimension of dimensions) {
    if (!row[dimension]) break;
    values.push(row[dimension]);
  }
  return scopePath(values);
}

export async function accessFor(db,staff) {
  const assignments=staff.admin ? [] :
    (await db.query('SELECT path,email FROM research_assignments ORDER BY cardinality(path) DESC')).rows;
  const allowed=path=>staff.admin || assignments.find(entry=>prefix(entry.path,path))?.email===staff.email;
  const assigned=assignments.filter(entry=>entry.email===staff.email);
  return {
    allowed,
    visible:path=>allowed(path) || assigned.some(entry=>prefix(path,entry.path)),
    require(path) {
      if (!allowed(path)) throw Object.assign(new Error('Choose a research topic assigned to your account.'),{status:403});
    },
    requireRows(rows,preserve=false) {
      if (!Array.isArray(rows) || rows.length>10000) fail('Import up to 10,000 observations per file.');
      for (const row of rows) this.require(recordPath(cleanRecord(row,preserve).payload));
    },
  };
}
