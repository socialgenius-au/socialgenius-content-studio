// Standalone V3 is an isolated HTML document (and also embedded in the app).
// Generate its semantic palette from the canonical CSS; never independently edit it.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const palette=fs.readFileSync(path.join(root,'frontend/src/styles/ui-theme.css'),'utf8')
const match=/\/\* theme: light \*\/[^\{]+\{([^}]+)\}/.exec(palette)
assert.ok(match,'light palette missing')
const file=path.join(root,'ui-v3/index.html'),source=fs.readFileSync(file,'utf8')
const marker=/\/\* UI-01 GENERATED PALETTE — BEGIN \*\/[\s\S]*?\/\* UI-01 GENERATED PALETTE — END \*\//
const generated='/* UI-01 GENERATED PALETTE — BEGIN */\n:root {'+match[1]+'}\n/* UI-01 GENERATED PALETTE — END */'
const next=marker.test(source)?source.replace(marker,generated):source.replace('</style>',generated+'\n</style>')
if(process.argv.includes('--check'))assert.equal(source,next,'Standalone V3 theme drift; run node scripts/sync_ui_v3_theme.cjs')
else fs.writeFileSync(file,next)
console.log('Standalone V3 theme matches canonical light palette.')
