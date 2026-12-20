import { VirtualAssetPicker, type Provider } from '../../../components/VirtualAssetLibrary'
import { useEffect, useRef, useState } from 'react'
import { Loader2, Upload } from 'lucide-react'
import { assetsApi, uploadApi } from '../../../api/client'
import type {ImageMode} from '../../../lib/postDocument'
import { stripMediaToken } from '../../../api/mediaAccess'
import type { Asset } from '../../../types'

export interface PickedImage { assetId: number; url: string; name: string; provider?: string; source?: string; creator?: string; licence?: string; licenceUrl?: string }

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const ALLOWED = /^image\/(png|jpe?g|webp|gif)$/i

/** The stable (token-free) URL stored in a slide for an asset; the current media token is added when it is drawn. */
export const storedUrlFor = (a: Pick<Asset, 'file_path'>): string => stripMediaToken(assetsApi.previewUrl(a.file_path))

export function validateImageFile(file: { type: string; size: number; name: string }): string | null {
  if (!ALLOWED.test(file.type)) return `"${file.name}" is not a PNG, JPEG, WebP or GIF image.`
  if (file.size > MAX_IMAGE_BYTES) return `"${file.name}" is larger than 15 MB. Use a smaller image.`
  return null
}

/**
 * Upload a picture or choose one already in the library. Calls onPick with the asset; the slide stores the asset id and a token-free URL.
 * With `onPickMany` it works in multi mode instead: several files can be uploaded at once and several library pictures ticked, then added together.
 */
export default function ImagePicker({ onPick, onPickMany, initialQuery, initialProvider, insertionModes=false }: { onPick: (img: PickedImage, mode?:ImageMode) => void; onPickMany?: (imgs: PickedImage[],mode?:ImageMode) => void; initialQuery?:string; initialProvider?:Provider; insertionModes?:boolean }) {
  const multi = !!onPickMany
  const [insertionMode,setInsertionMode]=useState<ImageMode>('independent')
  const [ticked, setTicked] = useState<PickedImage[]>([])
  const [assets, setAssets] = useState<Asset[] | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    assetsApi.list({ file_type: 'image' }).then(r => { if (live) setAssets((r.data as Asset[])) }).catch(() => { if (live) { setAssets([]); setError('Could not load your library.') } })
    return () => { live = false }
  }, [])

  const upload = async (files: FileList | File[] | undefined) => {
    const list = files ? Array.from(files) : []
    if (list.length === 0) return
    if(insertionModes&&insertionMode==='background'&&list.length!==1){setError('Choose one photograph for the slide background.');return}
    for (const f of list) { const problem = validateImageFile(f); if (problem) { setError(problem); return } }
    setBusy(true); setError(null)
    try {
      const done: PickedImage[] = []
      for (const file of list) {                                            // one at a time: each upload is validated and owned by the account on its own
        const res = await uploadApi.upload(file)
        const a = res.data as Asset
        setAssets(cur => [a, ...(cur ?? [])])
        done.push({ assetId: a.id, url: storedUrlFor(a), name: a.original_filename })
      }
      if (onPickMany) onPickMany(done,insertionModes?insertionMode:undefined); else onPick(done[0],insertionModes?insertionMode:undefined)
    } catch { setError('The upload failed. Check your connection and try again.') }
    finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  const toggle = (img: PickedImage) => setTicked(cur => (cur.some(t => t.assetId === img.assetId) ? cur.filter(t => t.assetId !== img.assetId) : insertionModes&&insertionMode==='background'?[img]:[...cur, img]))

  return (
    <div className="space-y-2" data-testid="image-picker">
      {insertionModes&&<label className="block text-xs">Insert image as<select aria-label="Image insertion mode" className="w-full rounded border border-border bg-background px-2 py-1 text-foreground" value={insertionMode} onChange={e=>{const mode=e.target.value as ImageMode;setInsertionMode(mode);if(mode==='background')setTicked(v=>v.slice(0,1))}}><option value="independent">Independent image</option><option value="shape">Image with shape</option><option value="background">Slide background</option></select></label>}
      <VirtualAssetPicker kind="image" initialQuery={initialQuery} initialProvider={initialProvider} onMedia={(asset, stock) => {
        const item = { assetId: asset.id, url: storedUrlFor(asset), name: asset.original_filename, provider:stock.provider, source:stock.source, creator:stock.creator, licence:stock.licence, licenceUrl:stock.licence_url }
        if (multi) toggle(item)
        else onPick(item,insertionModes?insertionMode:undefined)
      }} />
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple={multi&&(!insertionModes||insertionMode!=='background')} className="hidden" onChange={e => upload(e.target.files ?? undefined)} data-testid="image-file-input" />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-dashed border-border text-sm font-medium hover:bg-muted disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {multi ? 'Upload pictures' : 'Upload a picture'}
      </button>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {assets === null && <p className="text-xs text-muted-foreground">Loading your library…</p>}
      {assets && assets.length > 0 && (
        <>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Or choose from your library</p>
          <input aria-label="Search your media library" placeholder="Search saved images…" value={query} onChange={e=>setQuery(e.target.value)} className="w-full rounded border border-border bg-background p-2 text-sm text-foreground" />
          <div className="grid max-h-64 grid-cols-4 gap-1.5 overflow-y-auto">
            {assets.filter(a=>a.original_filename.toLowerCase().includes(query.toLowerCase())).map(a => (
              <button key={a.id} type="button" title={a.original_filename} aria-pressed={multi ? ticked.some(t => t.assetId === a.id) : undefined} onClick={() => { const img = { assetId: a.id, url: storedUrlFor(a), name: a.original_filename }; if (multi) toggle(img); else onPick(img,insertionModes?insertionMode:undefined) }} className={`aspect-square overflow-hidden rounded border bg-muted hover:ring-2 hover:ring-primary ${ticked.some(t => t.assetId === a.id) ? 'border-primary ring-2 ring-primary' : 'border-border'}`} data-testid="library-image">
                <img src={assetsApi.previewUrl(a.file_path)} alt={a.original_filename} className="h-full w-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
          {multi && <button type="button" disabled={ticked.length === 0} onClick={() => { onPickMany?.(ticked,insertionModes?insertionMode:undefined); setTicked([]) }} className="inline-flex h-9 w-full items-center justify-center rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50" data-testid="add-ticked">{ticked.length === 0 ? 'Tick pictures to add' : `Add ${ticked.length} picture${ticked.length === 1 ? '' : 's'}`}</button>}
        </>
      )}
    </div>
  )
}
