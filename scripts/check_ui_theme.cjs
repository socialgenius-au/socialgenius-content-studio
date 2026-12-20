const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),base=path.join(root,'docs/ui-theme-legacy-colours.json')
const pattern=/(?:\b(?:bg|text|border|outline|ring|fill|stroke|from|via|to|placeholder|accent)-\[(?:#[0-9a-f]{3,8}|rgba?\([^\]]+\)|hsla?\([^\]]+\))\](?:\/\d+)?|\b(?:bg|text|border|outline|ring|fill|stroke|from|via|to|accent)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\/\d+)?|\b(?:color|background(?:-color|Color)?|border(?:-color|Color)?|outline(?:-color|Color)?|accent-color|fill|stroke)\s*:\s*['"]?(?:#[\da-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b(?:white|black)\b))/gi
function matches(source){
 const counts={}
 for(const m of source.matchAll(pattern)){
   const fingerprint=crypto.createHash('sha256').update(m[0].toLowerCase().replace(/\s+/g,'')).digest('hex').slice(0,16)
   counts[fingerprint]=(counts[fingerprint]||0)+1
 }
 return counts
}
function collect(dir,out){
 for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
  const p=path.join(dir,ent.name)
  if(ent.isDirectory()){if(!['node_modules','dist','__fixtures__'].includes(ent.name))collect(p,out);continue}
  if(!/\.(tsx|css|html)$/.test(p)||/\.(test|spec)\./.test(p)||p.endsWith('ui-theme.css'))continue
  const rel=path.relative(root,p),raw=fs.readFileSync(p,'utf8')
  const source=raw.replace(/\/\* UI-01 GENERATED PALETTE — BEGIN \*\/[\s\S]*?\/\* UI-01 GENERATED PALETTE — END \*\//,'')
  const counts=matches(source);if(Object.keys(counts).length)out[rel]=counts
 }
}
function violations(current,allowed){
 const result=[]
 for(const [file,counts] of Object.entries(current))for(const [fingerprint,n] of Object.entries(counts))if(n>(allowed[file]?.[fingerprint]||0))result.push({file,fingerprint,count:n,allowed:allowed[file]?.[fingerprint]||0})
 return result
}
const current={};collect(path.join(root,'frontend/src'),current);collect(path.join(root,'ui-v3'),current)
if(process.argv.includes('--record-legacy')){fs.writeFileSync(base,JSON.stringify(current,null,2)+'\n');console.log('Legacy inventory recorded; review changes before committing.')}
else{
 const allowed=JSON.parse(fs.readFileSync(base,'utf8'))
 const bad=violations(current,allowed)
 // CI enforcement demonstration: hostile new literal in a previously empty file.
 assert.ok(violations({'test-only-fixture.tsx':matches('<button className="bg-[#ffffff] text-[#eeeeee]">Bad</button>')},allowed).length>=2,'static gate missed invalid fixture')
 if(bad.length){console.error('New hardcoded UI colour(s); use semantic tokens or review a narrow artwork exception:',bad);process.exitCode=1}
 else console.log('UI hardcoded-colour gate passed; isolated bad fixture rejected.')
}
