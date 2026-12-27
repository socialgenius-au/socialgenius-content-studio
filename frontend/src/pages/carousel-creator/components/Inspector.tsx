import {imageMode} from '../../../lib/carousel/composition'
import {isImportedBackdrop} from '../../../lib/carousel/importedBackdrop'
import {applyMatchingLogo} from '../../../lib/carousel/logoVariants'
import { useState, type Dispatch, type ReactNode } from 'react'
import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceBetween, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceBetween, ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, Copy, Eye, EyeOff, Lock, Unlock, Trash2 } from 'lucide-react'
import { resolveColor, shorterSide, type Background, type ColorRef, type PostDocument, type PostElement, type PostPage } from '../../../lib/postDocument'
import { LAYOUTS, themeById, type LayoutId } from '../../../lib/carousel/layouts'
import {PATTERNS,type PatternId} from '../../../lib/carousel/patterns'
import {patternBackground} from '../../../lib/carousel/designLibrary'
import { CREATIVE_FONTS } from '../../../lib/carousel/creativeFonts'
import { TEXT_ROLES, assignTextSlot, textSlots } from '../../../lib/carousel/textRoles'
import { IMAGE_MASKS } from '../../../lib/carousel/masks'
import { useBrandTokens } from '../../../lib/carousel/brandContext'
import SmartContrastControl from '../../../components/common-design/SmartContrastControl'
import LogoBackgroundTools from '../../../components/common-design/LogoBackgroundTools'
import { BRAND, kitIdOf } from '../../../lib/carousel/brandKit'
import type { AlignMode, AlignTo, Box } from '../../../lib/carousel/geometry'
import type { EditorAction } from '../editorState'
import ImagePicker from './ImagePicker'
import ImageBackgroundTools from './ImageBackgroundTools'
import { ImageExtras, ShapeExtras, ShapeSelect, TypographyExtras } from './ElementControls'
import { DynamicControls, LinkControls, QrControls } from './InfoControls'

export const FONT_STACKS: { label: string; value: string }[] = [
  { label: 'Inter', value: 'Inter, ui-sans-serif, system-ui, sans-serif' },
  { label: 'Montserrat', value: 'Montserrat, Inter, ui-sans-serif, system-ui, sans-serif' },
  { label: 'Poppins', value: 'Poppins, Inter, ui-sans-serif, system-ui, sans-serif' },
  { label: 'Georgia (serif)', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Courier (mono)', value: '"Courier New", ui-monospace, monospace' },
]

export const fontStack = (family: string) => `"${family.replace(/"/g, '')}", Inter, ui-sans-serif, system-ui, sans-serif`

const field = 'h-8 w-full rounded-md border border-border bg-background px-2 text-sm'
const tbtn = 'inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card hover:bg-muted disabled:opacity-40'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid grid-cols-[5.5rem_1fr] items-center gap-2 text-xs"><span className="text-muted-foreground">{label}</span><span className="min-w-0">{children}</span></label>
}

const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : '#000000')
const pctOf = (n: number) => Math.round(n * 1000) / 10
const toFrac = (v: string, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, Number(v) / 100))

function NumField({ value, onChange, min = 0, max = 100, step = 0.5, label, disabled }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string; disabled?: boolean }) {
  return <input type="number" aria-label={label} className={field} value={Number.isFinite(value) ? value : 0} min={min} max={max} step={step} disabled={disabled} onChange={e => { if (e.target.value !== '') onChange(Number(e.target.value)) }} />
}

function SwatchRow({ swatches, onPick, label }: { swatches: { label: string; ref: ColorRef; hex: string }[]; onPick: (ref: ColorRef) => void; label: string }) {
  if (swatches.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label={label} data-testid="brand-swatches">
      {swatches.map(s => <button key={s.label + s.hex} type="button" title={`${s.label} ${s.hex}`} aria-label={`Use brand colour ${s.label}`} onClick={() => onPick(s.ref)} className="h-5 w-5 rounded-full border border-border" style={{ background: s.hex }} />)}
    </div>
  )
}

export interface InspectorProps {
  doc: PostDocument
  page: PostPage
  selected: PostElement | undefined
  /** Every selected element; with two or more the inspector offers align / distribute / group instead of single-element settings. */
  selectedIds?: string[]
  /** Brand Kit colours to offer as one-click swatches (they follow the kit), and the kit's custom font families. */
  swatches?: { label: string; ref: ColorRef; hex: string }[]
  kitFonts?: string[]
  editableBounds?:Box
  themeId?:string
  professional?:boolean
  slideSelected?:boolean
  aspectLocked?:boolean
  dimensionsLocked?:boolean
  onBackgroundTool?:(tool:'colour'|'gradient'|'texture')=>void
  dispatch: Dispatch<EditorAction>
}

/** Properties of the open slide (name, layout, background) and of the selected element (position, text, image, shape, layering). */
export default function Inspector({ doc, page, selected, selectedIds, swatches = [], kitFonts = [], editableBounds,themeId='ink',professional=false,slideSelected=false,aspectLocked=false,dimensionsLocked=false,onBackgroundTool,dispatch }: InspectorProps) {
  const tokens = useBrandTokens()
  const rc = (c: ColorRef) => resolveColor(c, tokens)
  const [layout, setLayout] = useState<LayoutId>('title_body')
  const [manyPicker, setManyPicker] = useState(false)
  const [alignTo, setAlignTo] = useState<AlignTo>('selection')
  const count = selectedIds?.length ?? (selected ? 1 : 0)
  const [bgPicker, setBgPicker] = useState(false)
  const bg = page.background
  const solid = bg.kind === 'solid' ? hex(rc(bg.color)) : '#1E4D2B'
  const [backgroundScope,setBackgroundScope]=useState<'current'|'selected'|'all'>('current')
  const [backgroundIds,setBackgroundIds]=useState<string[]>([])
  const fullBleed=page.elements.filter(e=>e.type==='image'&&imageMode(e)==='background')
  const importedBackdrops=page.elements.filter(isImportedBackdrop)
  const replaceBg=(background:Background)=>dispatch({type:'replaceBackground',background,pageIds:backgroundScope==='all'?doc.pages.map(p=>p.id):backgroundScope==='selected'?[...new Set([page.id,...backgroundIds])]:[page.id]})
  const setBg = (b: Background) => dispatch({ type: 'setBackground', background: b })
  const upd = (patch: Record<string, unknown>) => selected && dispatch({ type: 'updateElement', id: selected.id, patch: patch as never })
  const S = shorterSide(doc)
  const pct=(n:number)=>professional?Math.round(n*10000)/100:pctOf(n)
  const actualWidth=selected?.type==='text'&&selected.autoSize==='auto-width'&&!selected.rotation&&editableBounds?editableBounds.w:selected?.width??0
  const actualHeight=selected?.height==='auto'&&editableBounds&&!selected.rotation?editableBounds.h:selected?.height


  return (
    <div className="space-y-4" data-testid="inspector">
      {(!professional||!count)&&<section aria-label="Slide settings" className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Slide</h3>
        <Row label="Name"><input className={field} aria-label="Slide name" value={page.name ?? ''} placeholder="Untitled slide" onChange={e => dispatch({ type: 'renameSlide', id: page.id, name: e.target.value })} data-testid="slide-name" /></Row>
        <Row label="Background">
          <span className="flex items-center gap-1.5">
            <input type="color" aria-label="Background colour" value={solid} onChange={e => replaceBg({ kind: 'solid', color: e.target.value })} className="h-8 w-10 shrink-0 rounded border border-border bg-background p-0.5" data-testid="bg-color" />
            <button type="button" className="h-8 flex-1 rounded-md border border-border text-xs hover:bg-muted" onClick={() => replaceBg({ kind: 'gradient', angle: 160, stops: [{ offset: 0, color: solid }, { offset: 1, color: '#000000' }] })} data-testid="bg-gradient">Gradient</button>
            <button type="button" className="h-8 flex-1 rounded-md border border-border text-xs hover:bg-muted" onClick={() => setBgPicker(v => !v)} data-testid="bg-image">Replace image</button>
          </span>
        </Row>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={()=>replaceBg({kind:'solid',color:'#00000000'})}>Remove background / transparent</button>
          <button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={()=>replaceBg({kind:'solid',color:{token:BRAND.background,fallback:themeById(themeId).background}})}>Restore Brand Kit background</button>
        </div>
        {doc.pages.length>1&&<><Row label="Background scope"><select className={field} value={backgroundScope} onChange={e=>setBackgroundScope(e.target.value as typeof backgroundScope)}><option value="current">Current slide</option><option value="selected">Selected slides</option><option value="all">All slides</option></select></Row>{backgroundScope==='selected'&&doc.pages.filter(p=>p.id!==page.id).map((p,i)=><label key={p.id} className="text-xs block"><input type="checkbox" checked={backgroundIds.includes(p.id)} onChange={e=>setBackgroundIds(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/> {p.name||'Slide '+(doc.pages.indexOf(p)+1)}</label>)}</>}
        {importedBackdrops.map(photo=><div className="space-y-1 rounded border border-border p-2" key={photo.id}>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={photo.visible} disabled={photo.locked} onChange={e=>dispatch({type:'updateElement',id:photo.id,patch:{visible:e.target.checked}})}/> Show original background photo</label>
          <small className="block text-xs">{photo.locked?'Unlock the background photo to change it.':'Choosing a canvas colour hides the photo. Restore it here at any time.'}</small>
        </div>)}
        {fullBleed.some(e=>e.locked)&&<small role="status">Unlock the full-bleed photograph before replacing the background. Locked backgrounds are skipped.</small>}
        {professional&&<div className="flex flex-wrap gap-1"><button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={()=>onBackgroundTool?.('colour')}>Background colour pencils &amp; wheel</button><button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={()=>onBackgroundTool?.('gradient')}>Gradient intelligence</button><button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={()=>onBackgroundTool?.('texture')}>Patterns &amp; textures</button></div>}
        <SwatchRow swatches={swatches} label="Brand colours for the background" onPick={ref => replaceBg({ kind: 'solid', color: ref })} />
        {bg.kind === 'gradient' && (
          <Row label="Gradient">
            <span className="flex items-center gap-1.5">
              {bg.stops.slice(0, 2).map((s, i) => (
                <input key={i} type="color" aria-label={`Gradient colour ${i + 1}`} value={hex(rc(s.color))} onChange={e => setBg({ ...bg, stops: bg.stops.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)) })} className="h-8 w-10 rounded border border-border p-0.5" />
              ))}
              <NumField label="Gradient angle" value={bg.angle} min={0} max={360} step={5} onChange={v => setBg({ ...bg, angle: v })} />
            </span>
          </Row>
        )}
        {bg.kind === 'image' && (
          <><Row label="Image fit"><select className={field} aria-label="Background image fit" value={bg.fit} onChange={e => setBg({ ...bg, fit: e.target.value as 'cover' | 'contain' })}><option value="cover">Fill (crop)</option><option value="contain">Fit inside</option></select></Row>
          {professional&&<><Row label="Focus X %"><NumField label="Background focus X" value={pctOf(bg.focal?.x??.5)} onChange={v=>setBg({...bg,focal:{x:toFrac(String(v)),y:bg.focal?.y??.5}})}/></Row>
          <Row label="Focus Y %"><NumField label="Background focus Y" value={pctOf(bg.focal?.y??.5)} onChange={v=>setBg({...bg,focal:{x:bg.focal?.x??.5,y:toFrac(String(v))}})}/></Row>
          <Row label="Overlay"><input type="color" aria-label="Background overlay colour" value={hex(rc(bg.overlay?.color??'#000000'))} onChange={e=>setBg({...bg,overlay:{color:e.target.value,opacity:bg.overlay?.opacity??.3}})}/></Row>
          <Row label="Opacity %"><NumField label="Background overlay opacity" value={pctOf(bg.overlay?.opacity??0)} onChange={v=>setBg({...bg,overlay:{color:bg.overlay?.color??'#000000',opacity:toFrac(String(v))}})}/></Row></>}
          </>
        )}
        {professional&&<><Row label="Pattern"><select className={field} aria-label="Background pattern" value={bg.kind==='pattern'?bg.pattern:''} onChange={e=>{if(e.target.value)setBg(patternBackground(e.target.value as PatternId,themeById(themeId)))}}><option value="">Choose pattern</option>{PATTERNS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></Row>
        {bg.kind==='pattern'&&<><Row label="Scale"><NumField label="Background pattern scale" value={bg.scale} min={.25} max={4} step={.05} onChange={v=>setBg({...bg,scale:Math.max(.25,Math.min(4,v))})}/></Row><Row label="Pattern colour"><input type="color" aria-label="Background pattern colour" value={hex(rc(bg.color).slice(0,7))} onChange={e=>setBg({...bg,color:e.target.value})}/></Row><Row label="Base colour"><input type="color" aria-label="Background pattern base" value={hex(rc(bg.background))} onChange={e=>setBg({...bg,background:e.target.value})}/></Row></>}</>}
        {bgPicker && <ImagePicker onPick={img => { replaceBg({ kind: 'image', source: { kind: 'asset', assetId: img.assetId, url: img.url }, fit: 'cover' }); setBgPicker(false) }} />}
        <Row label="Layout">
          <span className="flex items-center gap-1.5">
            <select className={field} aria-label="Layout to apply" value={layout} onChange={e => setLayout(e.target.value as LayoutId)} data-testid="apply-layout-select">{LAYOUTS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
            <button type="button" className="h-8 shrink-0 rounded-md border border-border px-2 text-xs font-medium hover:bg-muted" onClick={() => { dispatch({ type: 'applyLayout', layout }) }} data-testid="apply-layout">Change layout</button>
          </span>
        </Row>
      </section>}

      {(!professional||!slideSelected)&&<section aria-label="Element settings" className="space-y-2 border-t border-border pt-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{selected ? selected.name : 'Element'}</h3>
        {!selected && <p className="text-xs text-muted-foreground" data-testid="no-selection">Select an element on the slide to edit it, or add one below.</p>}
        <div className="flex flex-wrap gap-1.5" data-testid="add-elements">
          <button type="button" className="h-8 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted" onClick={() => dispatch({ type: 'addElement', kind: 'text' })} data-testid="add-text">+ Text</button>
          <button type="button" className="h-8 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted" onClick={() => dispatch({ type: 'addElement', kind: 'image' })} data-testid="add-image">+ Image</button>
          <button type="button" className="h-8 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted" aria-expanded={manyPicker} onClick={() => setManyPicker(v => !v)} data-testid="add-images">+ Pictures</button>
          <button type="button" className="h-8 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted" onClick={() => dispatch({ type: 'addElement', kind: 'shape' })} data-testid="add-shape">+ Shape</button>
        </div>

        {manyPicker && <ImagePicker insertionModes onPick={() => undefined} onPickMany={(imgs,mode) => { dispatch({ type: 'addImages', items: imgs,mode }); setManyPicker(false) }} />}

        {count >= 2 && (
          <div className="space-y-2 rounded-md border border-border p-2" data-testid="multi-panel">
            <p className="text-xs font-medium">{count} elements selected</p>
            {professional&&<><button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={()=>dispatch({type:'duplicateSelected'})}>Duplicate selection</button><Row label="Opacity %"><NumField label="Shared opacity" value={Math.round((page.elements.find(el=>el.id===selectedIds?.[0])?.opacity??1)*100)} onChange={v=>dispatch({type:'updateSelected',patch:{opacity:toFrac(String(v))}})}/></Row></>}
            <Row label="Align to"><select className={field} aria-label="Align relative to" value={alignTo} onChange={e => setAlignTo(e.target.value as AlignTo)} data-testid="align-to"><option value="selection">Each other</option><option value="canvas">The slide</option></select></Row>
            <div className="flex flex-wrap gap-1.5" aria-label="Align">
              {([['left', AlignStartVertical, 'Align left'], ['center', AlignCenterVertical, 'Align centres horizontally'], ['right', AlignEndVertical, 'Align right'], ['top', AlignStartHorizontal, 'Align top'], ['middle', AlignCenterHorizontal, 'Align middles vertically'], ['bottom', AlignEndHorizontal, 'Align bottom']] as [AlignMode, typeof AlignLeft, string][]).map(([mode, Icon, label]) => (
                <button key={mode} type="button" className={tbtn} title={label} aria-label={label} onClick={() => dispatch({ type: 'align', mode, to: alignTo })} data-testid={`align-${mode}`}><Icon className="h-4 w-4" /></button>
              ))}
              <button type="button" className={tbtn} title="Space evenly across" aria-label="Distribute horizontally" disabled={count < 3} onClick={() => dispatch({ type: 'distribute', axis: 'horizontal' })} data-testid="distribute-h"><AlignHorizontalSpaceBetween className="h-4 w-4" /></button>
              <button type="button" className={tbtn} title="Space evenly down" aria-label="Distribute vertically" disabled={count < 3} onClick={() => dispatch({ type: 'distribute', axis: 'vertical' })} data-testid="distribute-v"><AlignVerticalSpaceBetween className="h-4 w-4" /></button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="h-8 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted" onClick={() => dispatch({ type: 'group' })} data-testid="multi-group">Group</button>
              <button type="button" className="h-8 rounded-md border border-border px-2.5 text-xs font-medium text-destructive hover:bg-muted" onClick={() => dispatch({ type: 'deleteSelected' })} data-testid="multi-delete">Delete selected</button>
            </div>
            <p className="text-[11px] text-muted-foreground">Distribute needs three or more elements. Locked elements are never moved.</p>
          </div>
        )}

        {selected && count <= 1 && (
          <>
            <div className="flex flex-wrap gap-1.5" aria-label="Element actions">
              <button type="button" className={tbtn} title="Bring to front" aria-label="Bring to front" onClick={() => dispatch({ type: 'layer', id: selected.id, move: 'front' })}><ChevronsUp className="h-4 w-4" /></button>
              <button type="button" className={tbtn} title="Forward" aria-label="Move forward" onClick={() => dispatch({ type: 'layer', id: selected.id, move: 'forward' })}><ArrowUp className="h-4 w-4" /></button>
              <button type="button" className={tbtn} title="Backward" aria-label="Move backward" onClick={() => dispatch({ type: 'layer', id: selected.id, move: 'backward' })}><ArrowDown className="h-4 w-4" /></button>
              <button type="button" className={tbtn} title="Send to back" aria-label="Send to back" onClick={() => dispatch({ type: 'layer', id: selected.id, move: 'back' })}><ChevronsDown className="h-4 w-4" /></button>
              <button type="button" className={tbtn} title="Duplicate" aria-label="Duplicate element" onClick={() => dispatch({ type: 'duplicateElement', id: selected.id })} data-testid="el-duplicate"><Copy className="h-4 w-4" /></button>
              <button type="button" className={tbtn} title={selected.visible ? 'Hide' : 'Show'} aria-label={selected.visible ? 'Hide element' : 'Show element'} onClick={() => upd({ visible: !selected.visible })}>{selected.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
              <button type="button" className={tbtn} title={selected.locked ? 'Unlock' : 'Lock'} aria-label={selected.locked ? 'Unlock element' : 'Lock element'} onClick={() => upd({ locked: !selected.locked })}>{selected.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}</button>
              <button type="button" className={`${tbtn} text-destructive`} title="Delete" aria-label="Delete element" onClick={() => dispatch({ type: 'deleteElement', id: selected.id })} data-testid="el-delete"><Trash2 className="h-4 w-4" /></button>
            </div>

            <Row label="Name"><input className={field} aria-label="Element name" value={selected.name} onChange={e => upd({ name: e.target.value })} /></Row>

            {selected.type === 'text' && (
              <>
                <SmartContrastControl key={selected.id} element={selected} page={page} format={doc.format} update={upd}/>
                <DynamicControls el={selected} upd={upd} />
                <Row label="Text role"><select className={field} aria-label="Text role" disabled={selected.locked} value={textSlots(page).find(s=>s.id===selected.id)?.role??''} onChange={e=>{const r=TEXT_ROLES.find(r=>r[0]===e.target.value);if(r)upd({textSlot:assignTextSlot(page,selected.id,r[0])})}}><option value="" disabled>Choose role</option>{TEXT_ROLES.map(([code,label])=><option key={code} value={code}>{code} · {label}</option>)}</select></Row>
                <small>{textSlots(page).find(s=>s.id===selected.id)?.code??'No replacement code'}</small>
                <Row label="Text"><textarea className="min-h-20 w-full rounded-md border border-border bg-background p-2 text-sm" aria-label="Text content" value={selected.content} onChange={e => upd({ content: e.target.value })} data-testid="text-content" /></Row>
                <Row label="Font"><select className={field} aria-label="Font" value={typeof selected.style.fontFamily === 'object' ? `token:${selected.style.fontFamily.token}` : FONT_STACKS.find(f => f.value === selected.style.fontFamily)?.value ?? (kitFonts.map(k => fontStack(k)).find(v => v === selected.style.fontFamily) ?? (typeof selected.style.fontFamily === 'string' ? selected.style.fontFamily : FONT_STACKS[0].value))} onChange={e => { const v = e.target.value; upd({ style: { fontFamily: v.startsWith('token:') ? { token: v.slice(6), fallback: typeof selected.style.fontFamily === 'string' ? selected.style.fontFamily : selected.style.fontFamily.fallback } : v } }) }}>
                  {tokens && <optgroup label="Brand Kit"><option value={`token:${BRAND.fontHeading}`}>Brand heading font</option><option value={`token:${BRAND.fontBody}`}>Brand body font</option>{kitFonts.map(k => <option key={k} value={fontStack(k)}>{k}</option>)}</optgroup>}
                  {typeof selected.style.fontFamily === 'string' && !FONT_STACKS.some(f => f.value === selected.style.fontFamily) && !CREATIVE_FONTS.some(f=>f.stack===selected.style.fontFamily) && <option value={selected.style.fontFamily}>Custom</option>}
                  {FONT_STACKS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}<optgroup label="Creative typography">{CREATIVE_FONTS.map(f=><option key={f.name} value={f.stack} style={{fontFamily:f.stack}}>{f.name}</option>)}</optgroup></select></Row>
                <Row label={`Size (≈${Math.round(selected.style.fontSize * S)}px)`}><input type="range" aria-label="Text size" min={2} max={24} step={0.5} value={pctOf(selected.style.fontSize)} onChange={e => upd({ style: { fontSize: toFrac(e.target.value, 0.01, 0.4) } })} className="w-full" data-testid="text-size" /></Row>
                <Row label="Weight"><select className={field} aria-label="Font weight" value={selected.style.fontWeight} onChange={e => upd({ style: { fontWeight: Number(e.target.value) } })}>{[300, 400, 500, 600, 700, 800, 900].map(w => <option key={w} value={w}>{w}</option>)}</select></Row>
                <Row label="Align">
                  <span className="flex gap-1.5">
                    {(['left', 'center', 'right'] as const).map(a => {
                      const Icon = a === 'left' ? AlignLeft : a === 'center' ? AlignCenter : AlignRight
                      return <button key={a} type="button" aria-label={`Align ${a}`} aria-pressed={selected.style.align === a} className={`${tbtn} ${selected.style.align === a ? 'bg-primary text-primary-foreground hover:bg-primary' : ''}`} onClick={() => upd({ style: { align: a } })}><Icon className="h-4 w-4" /></button>
                    })}
                  </span>
                </Row>
                <Row label="Colour"><span className="flex flex-wrap items-center gap-1.5"><input type="color" aria-label="Text colour" value={hex(rc(selected.style.color))} onChange={e => upd({ style: { color: e.target.value } })} className="h-8 w-14 rounded border border-border p-0.5" data-testid="text-color" /><SwatchRow swatches={swatches} label="Brand colours for the text" onPick={ref => upd({ style: { color: ref } })} /></span></Row>
                <Row label="Line height"><input type="range" aria-label="Line height" min={0.9} max={2} step={0.05} value={selected.style.lineHeight} onChange={e => upd({ style: { lineHeight: Number(e.target.value) } })} className="w-full" /></Row>
                <TypographyExtras el={selected} upd={upd} rc={rc} />
                <Row label="Button style">
                  <span className="flex items-center gap-1.5">
                    <input type="checkbox" aria-label="Give the text a filled background" checked={!!selected.box?.fill} onChange={e => upd({ box: e.target.checked ? { fill: '#E8B04A', radius: 0.03, paddingX: 0.04, paddingY: 0.02 } : undefined, autoSize: e.target.checked ? 'auto-width' : 'auto-height' })} />
                    {selected.box?.fill && typeof selected.box.fill === 'string' && <input type="color" aria-label="Background colour of the text" value={hex(selected.box.fill)} onChange={e => upd({ box: { ...selected.box, fill: e.target.value } })} className="h-8 w-14 rounded border border-border p-0.5" />}
                  </span>
                </Row>
              </>
            )}

            {selected.type === 'image' && (
              <>
                <LogoBackgroundTools key={selected.id} element={selected} brandKitId={kitIdOf(doc)} update={upd} applyAll={logo=>dispatch({type:'commitDoc',doc:applyMatchingLogo(doc,selected,logo),activeSlideId:page.id,selectIds:[selected.id]})}/>
                <QrControls el={selected} upd={upd} />
                <Row label="Fit"><select className={field} aria-label="Image fit" value={selected.fit} onChange={e => upd({ fit: e.target.value })}><option value="cover">Fill (crop)</option><option value="contain">Fit inside</option></select></Row>
                <Row label="Alt text"><input className={field} aria-label="Image description" value={selected.alt ?? ''} placeholder="Describe the picture" onChange={e => upd({ alt: e.target.value })} /></Row>
                <Row label="Corners"><input type="range" aria-label="Corner radius" min={0} max={12} step={0.5} value={pctOf(selected.cornerRadius ?? 0)} onChange={e => upd({ cornerRadius: toFrac(e.target.value, 0, 0.5) })} className="w-full" /></Row>
                <Row label="Shape"><select className={field} aria-label="Image mask" value={selected.mask ?? 'none'} onChange={e => upd({ mask: e.target.value })} data-testid="image-mask">{IMAGE_MASKS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Row>
                <Row label="Frame background"><span className="flex items-center gap-1.5"><input type="checkbox" aria-label="Frame background enabled" checked={!!selected.frameFill} onChange={e => upd({ frameFill: e.target.checked ? '#d7c5af' : undefined })}/>{selected.frameFill && <input type="color" aria-label="Frame background colour" value={hex(rc(selected.frameFill))} onChange={e => upd({ frameFill: e.target.value })}/>}</span></Row>
                {selected.fit === 'cover' && (
                  <>
                    <Row label={`Zoom ${(selected.zoom ?? 1).toFixed(1)}x`}><input type="range" aria-label="Image zoom" min={1} max={4} step={0.1} value={selected.zoom ?? 1} onChange={e => upd({ zoom: Number(e.target.value) })} className="w-full" data-testid="image-zoom" /></Row>
                    <Row label="Pan left-right"><input type="range" aria-label="Image focus horizontal" min={0} max={100} step={1} value={Math.round((selected.focal?.x ?? 0.5) * 100)} onChange={e => upd({ focal: { x: Number(e.target.value) / 100, y: selected.focal?.y ?? 0.5 } })} className="w-full" data-testid="image-focus-x" /></Row>
                    <Row label="Pan up-down"><input type="range" aria-label="Image focus vertical" min={0} max={100} step={1} value={Math.round((selected.focal?.y ?? 0.5) * 100)} onChange={e => upd({ focal: { x: selected.focal?.x ?? 0.5, y: Number(e.target.value) / 100 } })} className="w-full" data-testid="image-focus-y" /></Row>
                  </>
                )}
                <ImageExtras el={selected} upd={upd} />
                <ImageBackgroundTools element={selected} canvasWidth={doc.format.width} canvasHeight={doc.format.height} update={upd} />
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Replace this picture</p>
                <ImagePicker onPick={img => upd({ source: { kind: 'asset', assetId: img.assetId, url: img.url }, alt: selected.alt || img.name })} />
              </>
            )}

            {selected.type === 'shape' && (
              <>
                <Row label="Shape"><ShapeSelect value={selected.shape} onChange={v => upd({ shape: v })} /></Row>
                <Row label="Fill"><span className="flex flex-wrap items-center gap-1.5"><input type="color" aria-label="Fill colour" value={hex(typeof selected.fill === 'string' ? selected.fill : selected.fill && 'token' in (selected.fill as object) ? rc(selected.fill as ColorRef) : '#1E8A55')} onChange={e => upd({ fill: e.target.value })} className="h-8 w-14 rounded border border-border p-0.5" data-testid="shape-fill" /><SwatchRow swatches={swatches} label="Brand colours for the fill" onPick={ref => upd({ fill: ref })} /></span></Row>
                <Row label="Corners"><input type="range" aria-label="Corner radius" min={0} max={20} step={0.5} value={pctOf(selected.cornerRadius ?? 0)} onChange={e => upd({ cornerRadius: toFrac(e.target.value, 0, 0.5) })} className="w-full" /></Row>
                <ShapeExtras el={selected} upd={upd} rc={rc} />
                <button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={() => { const width = Math.min(selected.width, 0.76); const height = Math.min(typeof selected.height === 'number' ? selected.height : 0.3, 0.36); upd({ x: (1 - width) / 2, y: (1 - height) / 2, width, height }) }}>Auto fit shape to canvas</button>
              </>
            )}

            <div className="grid grid-cols-2 gap-x-3 gap-y-2" aria-label="Position and size">
              <Row label="X %"><NumField label="X position percent" value={pct(selected.x)} onChange={v => upd({ x: Math.min(v/100,Math.max(0,1-actualWidth)) })} /></Row>
              <Row label="Y %"><NumField label="Y position percent" value={pct(selected.y)} onChange={v => upd({ y:Math.min(v/100,Math.max(0,1-(typeof actualHeight==='number'?actualHeight:0))) })} /></Row>
              <Row label="Width %"><NumField label="Width percent" disabled={dimensionsLocked||selected.locked} value={pct(actualWidth)} min={1} onChange={v => upd({ width: v / 100,...(professional&&selected.type==='text'&&selected.autoSize==='auto-width'?{autoSize:'auto-height'}:{}), ...(aspectLocked&&selected.height!=='auto'?{height:selected.height*v/100/selected.width}:{}) })} /></Row>
              <Row label="Height %">{selected.height === 'auto' ? <span className="text-xs text-muted-foreground">{professional&&typeof actualHeight==='number'?pct(actualHeight)+'% (auto)':'auto'}</span> : <NumField label="Height percent" disabled={dimensionsLocked||selected.locked} value={pct(selected.height)} min={1} onChange={v => upd({ height: v / 100,...(aspectLocked?{width:selected.width*v/100/(selected.height as number)}:{}) })} />}</Row>
              <Row label="Rotate °"><span className="flex items-center gap-1.5"><input type="range" aria-label="Rotation slider" min={-180} max={180} step={1} value={selected.rotation} onChange={e => upd({ rotation: Number(e.target.value) })} className="min-w-0 flex-1" data-testid="rotation" /><NumField label="Rotation degrees" value={selected.rotation} min={-180} max={180} step={1} onChange={v => upd({ rotation: v })} /></span></Row>
              <Row label={`Opacity ${Math.round(selected.opacity * 100)}%`}><input type="range" aria-label="Opacity" min={0} max={100} step={1} value={Math.round(selected.opacity * 100)} onChange={e => upd({ opacity: Number(e.target.value) / 100 })} className="w-full" data-testid="opacity" /></Row>
            </div>
            <LinkControls el={selected} upd={upd} />
          </>
        )}
      </section>}
    </div>
  )
}

