import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react'
import type { PostDocument, PostPage } from '../../../lib/postDocument'
import { LAYOUTS, type LayoutId } from '../../../lib/carousel/layouts'
import { cn } from '@/lib/utils'
import SlideView from './SlideView'

export interface FilmstripProps {
  doc: PostDocument
  activeId: string
  onSelect: (id: string) => void
  onAdd: (layout: LayoutId) => void
  onDuplicate: (id: string) => void
  onPaste: (afterId: string, source: PostPage) => void
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
  onDelete: (id: string) => void
  onMove: (id: string, toIndex: number) => void
}

/**
 * A slide thumbnail that is only drawn while it is near the visible part of the strip. A carousel of hundreds of slides therefore keeps a handful of real thumbnails
 * in the page and a cheap, correctly sized placeholder for the rest. Without IntersectionObserver (old browsers, server rendering) every thumbnail is drawn.
 */
function LazyThumb({ doc, pageId }: { doc: PostDocument; pageId: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => { for (const e of entries) setNear(e.isIntersecting) }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} className="pointer-events-none overflow-hidden rounded border border-border shadow-sm" data-thumb={near ? 'drawn' : 'placeholder'}>
      {near ? <SlideView doc={doc} pageId={pageId} /> : <div style={{ width: '100%', aspectRatio: `${doc.format.width} / ${doc.format.height}`, background: 'var(--muted, #eee)' }} />}
    </div>
  )
}

const btn = 'inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40'

/** The slide strip: a vertical column on desktop, a horizontal scroller on phones. Reorder by dragging a thumbnail, or with the move buttons (which also work by touch and keyboard). */
export default function Filmstrip({ doc, activeId, onSelect, onAdd, onDuplicate, onPaste, onDelete, onMove, onUndo, onRedo, canUndo, canRedo }: FilmstripProps) {
  const [dragId, setDragId] = useState<string | null>(null)
  const dragSource = useRef<string | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [layout, setLayout] = useState<LayoutId>('title_body')
  const activeIndex = doc.pages.findIndex(p => p.id === activeId)
  const only = doc.pages.length <= 1

  // Clipboard snapshots belong to the thumbnail panel, not to the element or native text
  // clipboards. They survive deletion of the source and can be pasted repeatedly.
  const [clipboard, setClipboard] = useState<PostPage | null>(null)
  const [feedback, setFeedback] = useState('')
  const [menu, setMenu] = useState<{id:string;x:number;y:number} | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const thumbs = useRef(new Map<string, HTMLButtonElement>())
  const pendingFocus = useRef(false)

  const focusThumb = (id: string) => thumbs.current.get(id)?.focus()
  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    focusThumb(activeId)
  }, [activeId, doc.pages])
  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const dismiss = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(null) }
    window.addEventListener('pointerdown', dismiss)
    return () => window.removeEventListener('pointerdown', dismiss)
  }, [menu])

  const activate = (id: string) => { onSelect(id); focusThumb(id) }
  const finish = (id: string, action: () => void) => {
    setMenu(null)
    focusThumb(id)
    pendingFocus.current = true
    action()
  }
  const copy = (id: string, cut = false) => {
    const at = doc.pages.findIndex(p => p.id === id)
    if (at < 0 || (cut && only)) return
    if (cut && !window.confirm(`Cut slide ${at + 1}? It will be removed from the carousel, but you can paste it or use Undo.`)) {
      setMenu(null); focusThumb(id); return
    }
    setClipboard(JSON.parse(JSON.stringify(doc.pages[at])) as PostPage)
    setFeedback(`${cut ? 'Cut' : 'Copied'} slide ${at + 1}`)
    if (cut) finish(id, () => onDelete(id))
    else { setMenu(null); focusThumb(id) }
  }
  const remove = (id: string) => {
    const at = doc.pages.findIndex(p => p.id === id)
    if (at < 0 || only) return
    if (window.confirm(`Delete slide ${at + 1}? You can restore it with Undo.`)) {
      setFeedback(`Deleted slide ${at + 1}`)
      finish(id, () => onDelete(id))
    } else { setMenu(null); focusThumb(id) }
  }
  const duplicate = (id: string) => finish(id, () => onDuplicate(id))
  const paste = (id: string) => { if (clipboard) finish(id, () => onPaste(id, clipboard)) }
  const move = (id: string, index: number) => finish(id, () => onMove(id, index))
  const openMenu = (id: string, x: number, y: number) => {
    onSelect(id)
    setMenu({id,x:Math.max(8,Math.min(x,window.innerWidth-204)),y:Math.max(8,Math.min(y,window.innerHeight-275))})
  }
  // A thumbnail must actually have keyboard focus. The canvas retains its own element
  // keyboard handling, and input/textarea/contenteditable events are never intercepted here.
  const handleThumbKey = (e: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (e.target !== e.currentTarget || e.altKey || e.nativeEvent.isComposing) return
    const mod=e.metaKey||e.ctrlKey, key=e.key.toLowerCase()
    const at=doc.pages.findIndex(p=>p.id===id)
    if ((mod && key==='d') || (!mod && key==='enter')) {e.preventDefault();duplicate(id)}
    else if (mod && key==='c') {e.preventDefault();copy(id)}
    else if (mod && key==='x') {e.preventDefault();copy(id,true)}
    else if (mod && key==='v') {e.preventDefault();paste(id)}
    else if (mod && key==='z') {e.preventDefault();if(e.shiftKey?canRedo:canUndo)finish(id,e.shiftKey?onRedo:onUndo)}
    else if (mod && key==='y') {e.preventDefault();if(canRedo)finish(id,onRedo)}
    else if (!mod && (key==='delete'||key==='backspace')) {e.preventDefault();if(!e.repeat)remove(id)}
    else if (!mod && (key==='arrowup'||key==='arrowdown')) {
      e.preventDefault()
      const next=doc.pages[at+(key==='arrowup'?-1:1)]
      if(next)activate(next.id)
    }
    else if (key==='contextmenu'||(e.shiftKey&&key==='f10')) {
      e.preventDefault();const r=e.currentTarget.getBoundingClientRect();openMenu(id,r.left,r.bottom)
    }
  }
  const menuIndex=menu?doc.pages.findIndex(p=>p.id===menu.id):-1
  const menuItems=menu?[
    {label:'Duplicate Slide',shortcut:'Enter',action:()=>duplicate(menu.id)},
    {label:'Copy Slide',shortcut:'⌘/Ctrl+C',action:()=>copy(menu.id)},
    {label:'Cut Slide',shortcut:'⌘/Ctrl+X',disabled:only,action:()=>copy(menu.id,true)},
    {label:'Paste Slide',shortcut:'⌘/Ctrl+V',disabled:!clipboard,action:()=>paste(menu.id)},
    {label:'Delete Slide',shortcut:'Delete',disabled:only,action:()=>remove(menu.id)},
    {label:'Move Up',disabled:menuIndex<=0,action:()=>move(menu.id,menuIndex-1)},
    {label:'Move Down',disabled:menuIndex>=doc.pages.length-1,action:()=>move(menu.id,menuIndex+1)},
  ]:[]

  return (
    <section aria-label="Slides" data-testid="filmstrip" className="flex min-h-0 flex-col gap-2 rounded-lg border border-border bg-card p-2 xl:flex-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Slides <span data-testid="slide-count">{doc.pages.length}</span></h2>
        <div className="flex items-center gap-1">
          <button type="button" className={btn} aria-label="Move slide earlier" title="Move earlier" disabled={activeIndex <= 0} onClick={() => move(activeId, activeIndex - 1)} data-testid="slide-move-earlier"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" className={btn} aria-label="Move slide later" title="Move later" disabled={activeIndex < 0 || activeIndex >= doc.pages.length - 1} onClick={() => move(activeId, activeIndex + 1)} data-testid="slide-move-later"><ChevronRight className="h-4 w-4" /></button>
          <button type="button" className={btn} aria-label="Duplicate slide" title="Duplicate slide" onClick={() => duplicate(activeId)} data-testid="slide-duplicate"><Copy className="h-4 w-4" /></button>
          <button type="button" className={btn} aria-label="Delete slide" title={only ? 'A carousel needs at least one slide' : 'Delete slide'} disabled={only} onClick={() => remove(activeId)} data-testid="slide-delete"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>

      <ol className="flex min-h-0 flex-1 gap-2 overflow-x-auto pb-1 xl:flex-col xl:overflow-x-hidden xl:overflow-y-auto xl:overscroll-contain xl:pb-0" data-testid="slide-list">
        {doc.pages.map((p, i) => (
          <li
            key={p.id}
            draggable
            data-testid="slide-item"
            data-slide-id={p.id}
            data-active={p.id === activeId ? 'true' : undefined}
            onDragStart={e => { dragSource.current=p.id;setDragId(p.id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-sg-carousel-slide',p.id) }}
            onDragOver={e => { if (dragSource.current) { e.preventDefault();e.dataTransfer.dropEffect='move';setOverIndex(i) } }}
            onDragLeave={() => setOverIndex(cur => (cur === i ? null : cur))}
            onDrop={e => { const source=dragSource.current;if(!source)return;e.preventDefault();if(source!==p.id)move(source,i);dragSource.current=null;setDragId(null);setOverIndex(null) }}
            onDragEnd={() => { dragSource.current=null;setDragId(null);setOverIndex(null) }}
            onContextMenu={e=>{e.preventDefault();openMenu(p.id,e.clientX,e.clientY)}}
            className={cn('w-24 shrink-0 cursor-pointer rounded-md border-2 p-1 xl:w-full', p.id === activeId ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted', overIndex === i && dragId !== p.id && 'ring-2 ring-primary/60', dragId === p.id && 'opacity-50')}
          >
            <button type="button" draggable ref={el=>{if(el)thumbs.current.set(p.id,el);else thumbs.current.delete(p.id)}} data-slide-thumb
              onFocus={()=>onSelect(p.id)} onClick={()=>activate(p.id)} onKeyDown={e=>handleThumbKey(e,p.id)}
              className="block w-full rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Open slide ${i + 1}${p.name ? `: ${p.name}` : ''}`} aria-current={p.id === activeId ? 'true' : undefined}>
              <LazyThumb doc={doc} pageId={p.id} />
              <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><span className="font-semibold text-foreground" data-testid="slide-number">{i + 1}</span><span className="truncate">{p.name?.replace(/^\d+\.\s*/, '') ?? 'Slide'}</span></div>
            </button>
            <button type="button" draggable={false} disabled={only} aria-label={`Delete slide ${i+1}`} title={only?'A carousel needs at least one slide':'Delete Slide'}
              className="mt-1 flex w-full items-center justify-center gap-1 rounded border border-border px-1 py-1 text-[11px] text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
              onClick={()=>{onSelect(p.id);remove(p.id)}} data-testid="thumbnail-delete"><Trash2 size={12}/>Delete Slide</button>
          </li>
        ))}
      </ol>

      <div className="flex items-center gap-1.5">
        <select aria-label="Layout for the new slide" value={layout} onChange={e => setLayout(e.target.value as LayoutId)} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs" data-testid="new-slide-layout">
          {LAYOUTS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
        <button type="button" onClick={() => finish(activeId,()=>onAdd(layout))} className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50" data-testid="slide-add"><Plus className="h-3.5 w-3.5" />Add</button>
      </div>
      <span role="status" aria-live="polite" className="sr-only">{feedback}</span>
      {menu&&menuIndex>=0&&<div ref={menuRef} role="menu" aria-label="Slide actions" data-testid="slide-context-menu"
        className="fixed z-[100] min-w-[196px] rounded-lg border border-border bg-card p-1 text-foreground shadow-lg"
        style={{left:menu.x,top:menu.y,maxHeight:'calc(100dvh - 16px)',overflowY:'auto'}}
        onKeyDown={e=>{
          if(e.key==='Escape'){e.preventDefault();setMenu(null);focusThumb(menu.id);return}
          const items=Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[])
          const i=items.indexOf(e.target as HTMLButtonElement)
          if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus()}
          if(e.key==='Tab'){setMenu(null);focusThumb(menu.id)}
        }}>
        {menuItems.map(item=><button key={item.label} role="menuitem" type="button" disabled={item.disabled} onClick={item.action}
          className="flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left text-xs hover:bg-muted focus:bg-muted disabled:cursor-not-allowed disabled:opacity-40"><span>{item.label}</span>{item.shortcut&&<span className="text-muted-foreground">{item.shortcut}</span>}</button>)}
      </div>}
    </section>
  )
}
