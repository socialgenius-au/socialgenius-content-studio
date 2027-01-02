import axios from 'axios'
import { uploadUrlPath } from './uploadPaths'
import { withMediaToken } from './mediaAccess'
import { activeWorkspace } from './saasContext'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '',
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  const workspace=activeWorkspace()
  if(token && workspace && !config.headers.has('X-SG-Workspace'))config.headers['X-SG-Workspace']=workspace
  return config
})

api.interceptors.response.use(
  (r) => r,
  (err) => {
    // A rejected login belongs to the login form, not session expiry.
    // Redirecting here reloads the page before its error message can render.
    if (err.response?.status === 401 && err.config?.url !== '/auth/login') {
      localStorage.removeItem('token')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  },
)

export default api

export const authApi = {
  login: (username: string, password: string) =>
    api.post('/auth/login', { username, password }),
  me: () => api.get('/auth/me'),
  changePassword: (current_password:string,new_password:string)=>api.post('/auth/change-password',{current_password,new_password}),
  // Forgot Password / email verification. These never answer 401 (the interceptor above would treat that as an expired session).
  requestPasswordReset: (identifier: string) => api.post('/auth/password-reset/request', { identifier }),
  validateResetToken: (token: string) => api.post('/auth/password-reset/validate', { token }),
  confirmPasswordReset: (token: string, new_password: string) => api.post('/auth/password-reset/confirm', { token, new_password }),
  validateEmailToken: (token: string) => api.post('/auth/email/verification/validate', { token }),   // read-only: never consumes the link
  confirmEmailVerification: (token: string) => api.post('/auth/email/verification/confirm', { token }),
  resendEmailVerification: (token: string) => api.post('/auth/email/verification/resend', { token }),
}

export const planApi = {
  create: (prompt: string, title?: string, brand_id?: number) =>
    api.post('/plan/', { prompt, title, brand_id }),
}

export const jobsApi = {
  list:         ()                          => api.get('/jobs/'),
  get:          (id: number)                => api.get(`/jobs/${id}`),
  getAssets:    (id: number)                => api.get(`/jobs/${id}/assets`),
  execute:      (id: number)                => api.post(`/jobs/${id}/execute`),
  updateStatus: (id: number, s: string)     => api.patch(`/jobs/${id}/status`, { status: s }),
}

export const transcribeApi = {
  transcribe: (assetId: number, language?: string) =>
    api.post(`/transcribe/${assetId}`, null, { params: language ? { language } : {} }),
  list: (assetId: number) => api.get(`/transcribe/asset/${assetId}`),
}

export const processApi = {
  process: (body: Record<string, unknown>) => api.post('/process/', body),
  merge:   (body: Record<string, unknown>) => api.post('/process/merge', body),
  export:  (body: Record<string, unknown>) => api.post('/process/export', body),
}

export const publishApi = {
  beehiiv: (body: Record<string, unknown>) => api.post('/publish/beehiiv', body),
  gmb:     (body: Record<string, unknown>) => api.post('/publish/gmb', body),
}

export const canvaApi = {
  createDesign:   (body: Record<string, unknown>)          => api.post('/canva/design', body),
  listTemplates:  (query?: string)                          => api.get('/canva/templates', { params: { query } }),
  exportDesign:   (designId: string, fmt = 'png')           => api.post(`/canva/export/${designId}`, null, { params: { fmt } }),
}

export const scrapeApi = {
  run: (body: Record<string, unknown>) => api.post('/scrape/', body),
}

export const pixabayApi = {
  searchImages: (q: string, imageType?: string, perPage = 20) =>
    api.get('/pixabay/search', { params: { q, image_type: imageType, per_page: perPage } }),
  searchVideos: (q: string, perPage = 20) =>
    api.get('/pixabay/search/videos', { params: { q, per_page: perPage } }),
}

export const brandsApi = {
  list:   ()                                              => api.get('/brands/'),
  get:    (id: number)                                    => api.get(`/brands/${id}`),
  create: (body: Record<string, unknown>)                 => api.post('/brands/', body),
  update: (id: number, body: Record<string, unknown>)     => api.put(`/brands/${id}`, body),
  delete: (id: number)                                    => api.delete(`/brands/${id}`),
}

export const generateApi = {
  carouselProductionStatus: async () => {
    const [legacy,focused]=await Promise.allSettled([api.get('/generate/post-creator/carousel-production/status'),api.get('/generate/creative/status')])
    const original=legacy.status==='fulfilled'?legacy.value.data:{gemini_configured:false,gemini_quota:{},image_quota:{}}
    const current=focused.status==='fulfilled'?focused.value.data:null
    return {data:{...original,openai_configured:!!current?.tools?.carousel_creator,image_enabled:!!current?.image_enabled&&!!current?.tools?.carousel_creator,image_quota:current?.quota??original.image_quota}}
  },
  carouselStoryboard: (body:{context:string;max_slides:number;selected_slide?:number}) => api.post('/generate/post-creator/carousel-storyboard',body,{timeout:100000}),
  carouselArtwork: async (body:{prompt:string;aspect:'portrait'|'square'|'landscape';approved:true;brand_kit_id?:number;topic_id?:string})=>{
    const {focusedCreative}=await import('./focusedCreative')
    const {approved,...art}=body;void approved
    return {data:await focusedCreative<{asset:{id:number;file_path:string;url:string}}>({task:'carousel_image',...art})}
  },
  brandMockup: (body:{scene:'business card'|'brochure'|'website'|'social post';colours:string[]})=>api.post('/generate/post-creator/brand-mockup',body,{timeout:180000}),
  fieldSuggestions: (body:{field:string;current:string;context:string;preference:string;max_chars:number})=>api.post('/generate/post-creator/field-suggestions',body,{timeout:100000}),
  brandIdentity: (body:{brief:string;image_ids:number[]})=>api.post('/generate/post-creator/brand-identity',body,{timeout:125000}),
  strategyProposal: (body: {task:'strategy'|'plan';brief:string;months:number;posts_per_month:number;image_ids:number[]}) => api.post('/generate/post-creator/strategy', body, {timeout:125000}),
  postCreatorStatus: () => api.get('/generate/post-creator/status'),
  createEditablePost: (body: {idea:string;brand:string;audience:string;layout:string;generate_image:boolean;aspect:string}) =>
    api.post('/generate/post-creator/create', body, { timeout: 220000 }),
  geminiEnhance: (prompt: string) => api.post('/generate/gemini-enhance', {prompt}),
  generate: (body: Record<string, unknown>) => api.post('/generate/', body),
  chat: (body: Record<string, unknown>) => api.post('/generate/chat', body),
  // Video Studio V2 AI Tools — AI Prompt Generator (first of six AI Tools cards).
  prompt: (body: Record<string, unknown>) => api.post('/generate/prompt', body),
  // Provider-neutral creative generation. No call bypasses the backend spending kill switch.
  image: (prompt: string) => api.post("/generate/image", { prompt }, { responseType: "blob" }),
  creativeTool: (body: {
    task: 'hook_generation' | 'script_generation' | 'caption_generation' | 'thumbnail_ideas' | 'reconstruction_direction'
    instruction: string
    brand_id?: number
    context?: Record<string, unknown>
  }) => api.post<{
    content: string
    provider: string
    model: string
    input_tokens: number | null
    output_tokens: number | null
    estimated_cost_usd: number | null
  }>('/generate/creative-tool', body),
}

// Short-lived media token for /uploads links (the file routes are no longer public).
export const mediaApi = {
  token: () => api.post('/media/token').then(r => r.data as { token: string; expires_in: number }),
}

// Admin-only, read-only AI spending and usage.
export const aiUsageApi = {
  usage: () => api.get('/ai/usage').then(r => r.data),
}

export const assetsApi = {
  prepareStaticLayers: (file: File, options: {regions: (Record<string, unknown>)[]; allowComplex?: boolean; separate?: boolean; method?: 'auto'|'flat'|'complex'; tolerance?: number}) => {
    const form = new FormData()
    form.append('file', file)
    form.append('options', JSON.stringify(options))
    return api.post('/assets/prepare-static-layers', form, { headers: { 'Content-Type': undefined }, responseType: 'blob', timeout: 60_000 })
  },
  separateStaticArtwork: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api.post('/assets/separate-static-artwork', form, { headers: { 'Content-Type': undefined }, responseType: 'blob', timeout: 60_000 })
  },
  analyseStaticCreative: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api.post('/assets/analyse-static-creative', form, { headers: { 'Content-Type': undefined }, timeout: 30_000 })
  },

  list:     (params?: { file_type?: string; job_id?: number }) => api.get('/assets/', { params }),
  hasAudioStream: (id: number) => api.get<{ has_audio: boolean }>(`/assets/${id}/audio-stream`),
  download: (id: number)                  => api.get(`/assets/${id}/download`, { responseType: 'blob' }),
  // Deterministic enhancement returns a new PNG blob; never overwrites the original.
  autoEnhance: (id: number) => api.post(`/assets/${id}/auto-enhance`, null, { responseType: 'blob' }),
  removeComplexBackground: (id: number, marginPercent = 8) =>
    api.post(`/assets/${id}/remove-complex-background`, null, { params: { margin_percent: marginPercent }, responseType: "blob" }),
  removeFlatBackground: (id: number, tolerance = 24) =>
    api.post(`/assets/${id}/remove-flat-background`, null, { params: { tolerance }, responseType: 'blob' }),
  delete:   (id: number)                  => api.delete(`/assets/${id}`),
  zip:      (asset_ids: number[])          => api.post('/assets/zip', { asset_ids }, { responseType: 'blob' }),
  // Unauthenticated static path for <video>/<img>/<audio> src — the /assets/:id/download
  // route requires a Bearer header that browser-native media/anchor loads never send.
  // file_path from the backend is relative (e.g. "uploads/1/x.mp4" on Linux/macOS, but
  // "uploads\1\x.mp4" on Windows — Path(...).__str__ uses the OS separator). Normalize to
  // forward slashes first so the "uploads/" strip matches on every platform; otherwise on
  // Windows it never matches and the URL doubles up into "/uploads/uploads\1\x.mp4".
  // The absolute layout the Railway preview stores ("/data/uploads/1/x.mp4") is mapped to the same route too; any other path yields '' (see uploadPaths.ts).
  previewUrl: (filePath: string)           => { const p = uploadUrlPath(filePath); return p === null ? '' : withMediaToken(`${import.meta.env.VITE_API_URL ?? ''}/uploads/${p}`) },   // media links are short-lived signed links (see mediaAccess.ts)
}

// Video Deconstructor — Stage 2 (Reference Video Ingestion) ONLY. Takes an asset_id already
// returned by uploadApi.upload — never uploads a file itself; see reference_videos.py's own
// module docstring on the backend for exact scope.
type TranscriptAlternatives = {
  alternatives: {model:string; language_hint:string | null; detected_language:string | null; text:string}[]
}

export const referenceVideosApi = {
  importPublished: (url: string) => api.post('/reference-videos/published-import', { url, rights_confirmed: true }, { timeout: 125_000 }),
  analyzeGlobalMotion: (id: number) => api.post(`/reference-videos/${id}/analyze-global-motion`, undefined, {timeout: 120000}),
  analyzeTransitionEvidence: (id: number) => api.post(`/reference-videos/${id}/analyze-transition-evidence`, undefined, {timeout: 120000}),
  technicalIntelligence: (id: number) => api.get(`/reference-videos/${id}/technical-intelligence`),
  runTechnicalIntelligence: (id: number) => api.post(`/reference-videos/${id}/technical-intelligence`, undefined, {timeout: 120000}),
  messagingIntelligence: (id: number) => api.get(`/reference-videos/${id}/messaging-intelligence`),
  runMessagingIntelligence: (id: number, context: Record<string,string>) =>
    api.post(`/reference-videos/${id}/messaging-intelligence`, context, {timeout:110000}),
  analysisHistory: (id: number) => api.get(`/reference-videos/${id}/analysis-history`),
  saveLibraryReport: (id: number, body: unknown) => api.post(`/reference-videos/${id}/library-reports`, body),
  openLibraryReport: (id: number, reportId: number) => api.get(`/reference-videos/${id}/library-reports/${reportId}`),
  analysisPdf: (id: number, body: unknown, appendix = false) => api.post(`/reference-videos/${id}/analysis-pdf`, body, {params: {appendix}, responseType: 'blob', timeout: 90000}),
  discoverabilityIntelligence: (id: number) => api.get(`/reference-videos/${id}/discoverability-intelligence`),
  runDiscoverabilityIntelligence: (id: number, market: string) =>
    api.post(`/reference-videos/${id}/discoverability-intelligence`, {market}, {timeout: 100000}),
  searchResearch: (id: number) => api.get(`/reference-videos/${id}/search-research`),
  runSearchResearch: (id: number, topic: string, dimension: string) =>
    api.post(`/reference-videos/${id}/search-research`, {topic, dimension}, {timeout: 120_000}),
  publication: (id: number) => api.get(`/reference-videos/${id}/publication`),
  createHandoff: (id: number, payload: unknown) => api.post(`/reference-videos/${id}/reconstruction-handoffs`, payload),
  handoff: (id: number, handoffId: number) => api.get(`/reference-videos/${id}/reconstruction-handoffs/${handoffId}`),
  ingest:  (asset_id: number) => api.post('/reference-videos/', { asset_id }),
  get:     (id: number)       => api.get(`/reference-videos/${id}`),
  // Restoration path (post-Stage-3 defect fix): the caller's own ReferenceVideos, newest first
  // — lets Import External restore an already-ingested reference after a reload/remount instead
  // of only ever holding it in local component state.
  list:    ()                 => api.get('/reference-videos/'),
  // Video Deconstructor — Stage 3 (Reference Video Technical Analysis) ONLY. Deterministic
  // ffmpeg-based facts, no AI — see reference_videos.py's own module docstring for exact scope.
  analyze: (id: number)       => api.post(`/reference-videos/${id}/analyze`),
  // Video Deconstructor — Stage 4 (Deterministic Shot/Cut Boundary Detection) ONLY. No semantic
  // Scene grouping, no AI — see reference_videos.py's own module docstring for exact scope.
  analyzeStructure: (id: number) => api.post(`/reference-videos/${id}/analyze-structure`),
  // Video Deconstructor — Stage 5 (Visual Evidence / Representative Frames) ONLY. Deterministic
  // ffmpeg + Pillow/numpy frame extraction, no AI/OCR/object detection — see reference_videos.py's
  // own module docstring for exact scope.
  analyzeFrames: (id: number) => api.post(`/reference-videos/${id}/analyze-frames`),
  // Video Deconstructor — Stage 6 (OCR / On-Screen Text / Captions) ONLY. Local EasyOCR, no
  // semantic classification/font ID/translation — see reference_videos.py's own module docstring
  // for exact scope.
  analyzeText: (id: number) => api.post(`/reference-videos/${id}/analyze-text`),
  transcriptAlternatives: (id: number) => api.get<TranscriptAlternatives>(`/reference-videos/${id}/transcript-alternatives`),
  runTranscriptAlternative: (id: number, language: string) => api.post<TranscriptAlternatives>(`/reference-videos/${id}/transcript-alternatives`, undefined, {params:{language:language || undefined}, timeout:180000}),
  analyzeSpeech: (id: number) => api.post(`/reference-videos/${id}/analyze-speech`),
}

// Deconstructor -> Reconstructor (backend C1-C4). Reads are side-effect free. The three POSTs below are the
// ONLY calls that can invoke a paid AI provider (and only where the operator has configured one); the UI
// always tells the user before triggering them. `buildBlueprint` must be used ONLY when the user deliberately
// asks for a NEW blueprint — an already-persisted blueprint is read with `blueprint`, never re-POSTed.
export const deconstructorApi = {
  deconstruct:       (id: number)                 => api.post(`/reference-videos/${id}/deconstruct-all`),
  deconstructStatus: (id: number)                 => api.get(`/reference-videos/${id}/deconstruct-all/status`),
  anatomy:           (id: number)                 => api.get(`/reference-videos/${id}/anatomy`),
  mechanisms:        (id: number)                 => api.get(`/reference-videos/${id}/mechanisms`),
  deriveMechanisms:  (id: number, anatomyFingerprint?: string | null) =>
    api.post(`/reference-videos/${id}/mechanisms`, null, { params: anatomyFingerprint ? { anatomy_fingerprint: anatomyFingerprint } : {} }),
  blueprint:         (id: number)                 => api.get(`/reference-videos/${id}/reconstruction-blueprint`),
  // PAID (needs AI spending switched on server-side and is capped per reference): an AI looks at selected keyframes. An unchanged re-run is answered from the stored result at no cost.
  // The reusable record of how the reference works creatively (opening, progression, structure, each mechanism with evidence/conditions). Read-only; no AI call.
  creativeIntelligence: (id: number)              => api.get(`/reference-videos/${id}/creative-intelligence`),
  readFrames:        (id: number)                 => api.post(`/reference-videos/${id}/creative-read`, null, { timeout: 300000 }),
  // FREE (local Whisper, no AI provider): a better-tuned second reading of the speech, stored beside the original.
  rereadSpeech:      (id: number)                 => api.post(`/reference-videos/${id}/transcript-alternatives`, null, { params: { model: 'small' }, timeout: 600000 }),
  buildBlueprint:    (id: number, body: Record<string, unknown>) => api.post(`/reference-videos/${id}/reconstruction-blueprint`, body),
}

export const templatesApi = {
  list:   ()                                                  => api.get('/templates/'),
  get:    (id: number)                                        => api.get(`/templates/${id}`),
  create: (body: { name: string; description?: string; prompt: string; job_id?: number; plan_json?: unknown }) =>
    api.post('/templates/', body),
  update: (id: number, body: Record<string, unknown>)         => api.put(`/templates/${id}`, body),
  delete: (id: number)                                        => api.delete(`/templates/${id}`),
}

// Step 7.9: durable "Save Draft" / "My Drafts" storage for Video Studio V2 — a project_json
// blob (opaque to the backend, shaped entirely by the frontend) plus a name/timestamps.
export const videoStudioDraftsApi = {
  reviewReel: (id:number,revision:number,action:"review"|"approve") => api.post(`/video-studio-drafts/${id}/reel-review`, {revision,action}),
  listReels: () => api.get('/video-studio-drafts/reels'),
  reelCalendarOptions: () => api.get('/video-studio-drafts/reel-calendar-options'),
  openOrCreateReel: (body: Record<string, unknown>) => api.post('/video-studio-drafts/reel', body),
  list:   ()                                                    => api.get('/video-studio-drafts/'),
  get:    (id: number)                                          => api.get(`/video-studio-drafts/${id}`),
  create: (body: { name: string; project_json: unknown })       => api.post('/video-studio-drafts/', body),
  update: (id: number, body: { name: string; project_json: unknown; expected_reel_revision?: number }) => api.put(`/video-studio-drafts/${id}`, body),
  delete: (id: number)                                          => api.delete(`/video-studio-drafts/${id}`),
}

// Learn stage: the person's decisions about the recommendations made for a saved draft, and the lessons they accepted on other videos. No analytics are stored here.
export const learningApi = {
  forDraft: (draftId: number) => api.get(`/learning/drafts/${draftId}`),
  setStatus: (draftId: number, key: string, body: Record<string, unknown>) => api.put(`/learning/drafts/${draftId}/recommendations/${encodeURIComponent(key)}`, body),
  // The person's accepted lessons ranked for a NEW brief (read-only; nothing is applied until they are selected for a blueprint).
  relevant: (brief: object) => api.post('/learning/relevant', brief),
  accepted: (excludeDraftId?: number) => api.get('/learning/accepted', { params: excludeDraftId != null ? { exclude_draft_id: excludeDraftId } : {} }),
}

// STEP 7.15F: real Video Studio V2 export/render — POSTs the current project (see
// ReviewTab.tsx's buildExportRequest) and gets the actual rendered MP4 back as a blob, the
// exact same responseType: 'blob' pattern assetsApi.download/zip already use for real
// downloads elsewhere in this app.
export const videoExportApi = {
  exportProject: (body: Record<string, unknown>) =>
    api.post('/video-export/export', body, { responseType: 'blob' }),
}

// Carousel Creator: authenticated, per-user server storage (see backend/app/routers/carousels.py). Nothing here touches browser storage.
export const carouselsApi = {
  list:      ()                                            => api.get('/carousels/'),
  get:       (docId: string)                               => api.get(`/carousels/${encodeURIComponent(docId)}`),
  create:    (body: Record<string, unknown>)               => api.post('/carousels/', body),
  update:    (docId: string, body: Record<string, unknown>) => api.put(`/carousels/${encodeURIComponent(docId)}`, body),
  duplicate: (docId: string)                               => api.post(`/carousels/${encodeURIComponent(docId)}/duplicate`),
  delete:    (docId: string)                               => api.delete(`/carousels/${encodeURIComponent(docId)}`),
}

// Carousel Creator: the design library (reusable elements and backgrounds saved by the user).
export const libraryItemsApi = {
  list:   ()                                          => api.get('/library-items/'),
  get:    (id: number)                                => api.get(`/library-items/${id}`),
  create: (body: Record<string, unknown>)             => api.post('/library-items/', body),
  rename: (id: number, name: string)                  => api.put(`/library-items/${id}`, { name }),
  delete: (id: number)                                => api.delete(`/library-items/${id}`),
}

// Carousel Creator: animated video export. The browser renders every frame; the server encodes them with FFmpeg (see backend/app/routers/carousel_video.py).
export const carouselVideoApi = {
  createJob:  (body: Record<string, unknown>) => api.post('/carousel-video/jobs', body),
  putFrames:  (jobId: string, start: number, data: ArrayBuffer) => api.put(`/carousel-video/jobs/${jobId}/frames`, data, { params: { start }, headers: { 'Content-Type': 'application/octet-stream' }, maxBodyLength: Infinity }),
  render:     (jobId: string) => api.post(`/carousel-video/jobs/${jobId}/render`, null, { timeout: 15 * 60 * 1000 }),
  download:   (jobId: string) => api.get(`/carousel-video/jobs/${jobId}/download`, { responseType: 'arraybuffer', timeout: 5 * 60 * 1000 }),
  delete:     (jobId: string) => api.delete(`/carousel-video/jobs/${jobId}`),
}

// Carousel Creator: Brand Kits (account-owned brand names, colours, logos, fonts, assets) and reusable carousel templates. Pictures and fonts live in the existing media storage.
export const brandKitsApi = {
  list:      ()                                              => api.get('/brand-kits/'),
  get:       (id: number)                                    => api.get(`/brand-kits/${id}`),
  create:    (body: Record<string, unknown>)                 => api.post('/brand-kits/', body),
  update:    (id: number, body: Record<string, unknown>)     => api.put(`/brand-kits/${id}`, body),
  duplicate: (id: number)                                    => api.post(`/brand-kits/${id}/duplicate`),
  delete:    (id: number)                                    => api.delete(`/brand-kits/${id}`),
  uploadFont: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api.post('/brand-kits/fonts', form, { headers: { 'Content-Type': undefined as unknown as string } })
  },
}

export const carouselTemplatesApi = {
  list:      (params?: { offset?: number; limit?: number; q?: string; related?: string; library?: 'all'|'personal'|'professional'; profession?:string; industry?:string; purpose?:string; style?:string; collection?:string; prefer?:string; single_page?:boolean }) => api.get('/carousel-templates/', { params }),
  get:       (id: number)                                    => api.get(`/carousel-templates/${id}`),
  create:    (body: Record<string, unknown>)                 => api.post('/carousel-templates/', body),
  update:    (id: number, body: Record<string, unknown>)     => api.put(`/carousel-templates/${id}`, body),
  duplicate: (id: number)                                    => api.post(`/carousel-templates/${id}/duplicate`),
  delete:    (id: number)                                    => api.delete(`/carousel-templates/${id}`),
}

export const creativeCollectionsApi = {
  capabilities: () => api.get('/creative-collections/capabilities'),
  list: () => api.get('/creative-collections/'),
  validate: (form: FormData, signal?: AbortSignal) => api.post('/creative-collections/validate', form, { signal, headers: { 'Content-Type': undefined }, onUploadProgress: undefined }),
  import: (form: FormData, progress: (percent:number)=>void) => api.post('/creative-collections/import', form, { headers: { 'Content-Type': undefined }, onUploadProgress:e=>{if(e.total)progress(Math.round(100*e.loaded/e.total))} }),
  edit: (id:number, body:Record<string,unknown>) => api.patch(`/creative-collections/${id}`, body),
  status: (id:number, action:'publish'|'archive') => api.post(`/creative-collections/${id}/status`, {action,confirm:true}),
  template: (id:number, templateId:number) => api.get(`/creative-collections/${id}/templates/${templateId}`),
  export: (id:number) => api.get<Blob>(`/creative-collections/${id}/export`, { responseType:'blob' }),
}

export const uploadApi = {
  upload: (file: File, job_id?: number) => {
    const form = new FormData()
    form.append('file', file)
    const url = job_id ? `/upload/?job_id=${job_id}` : '/upload/'
    // Instance default forces Content-Type: application/json — clearing it here lets the
    // browser set multipart/form-data with the correct boundary for FormData bodies.
    return api.post(url, form, { headers: { 'Content-Type': undefined } })
  },
}
