import type { CSSProperties } from 'react'

// Shared SG-UI-03 authentication chrome; authenticating and token handling are unchanged.
export const s: Record<string, CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'hsl(var(--background))',
    padding: 16,
  },
  card: {
    background: 'hsl(var(--card))',
    border: '1px solid var(--ui-border)',
    borderRadius: 16,
    padding: 'clamp(24px, 7vw, 44px)',
    width: '100%',
    maxWidth: 420,
    boxShadow: '0 16px 48px hsl(var(--foreground)/.10)',
  },
  logoWrap: { textAlign: 'center', marginBottom: 36 },
  logoName: { margin: 0, color: 'hsl(var(--primary))', fontSize: 30, fontWeight: 800, letterSpacing: '-0.5px' },
  logoSub: { margin: '6px 0 0', color: 'hsl(var(--primary))', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 3 },
  form: { display: 'flex', flexDirection: 'column', gap: 14 },
  input: {
    padding: '13px 16px',
    border: '2px solid var(--ui-control-border)',
    borderRadius: 8,
    fontSize: 15,
    background: 'hsl(var(--card))',
    color: 'hsl(var(--foreground))',
    transition: 'border-color 0.2s',
  },
  error: { margin: 0, color: 'hsl(var(--destructive))', fontSize: 13 },
  btn: {
    marginTop: 6,
    padding: '14px',
    background: 'hsl(var(--primary))',
    color: 'hsl(var(--primary-foreground))',
    border: 'none',
    borderRadius: 8,
    fontSize: 15,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'background 0.2s',
  },

  passwordWrap: { position: 'relative' },
  passwordInput: { width: '100%', boxSizing: 'border-box', paddingRight: 76 },
  passwordToggle: { position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 0, color: 'hsl(var(--primary))', fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: '8px', minHeight: 36 },
  hint: { marginTop: 24, textAlign: 'center', color: 'hsl(var(--muted-foreground))', fontSize: 12 },
  forgot: { display:'block', marginTop:18,textAlign:'center',color:'hsl(var(--primary))',fontSize:13,fontWeight:600,textDecoration:'underline' },
  // ── additions for the Forgot Password screens ──
  title: { margin: '0 0 8px', color: 'hsl(var(--primary))', fontSize: 22, fontWeight: 800, letterSpacing: '-0.3px', textAlign: 'center' },
  body: { margin: '0 0 22px', color: 'hsl(var(--muted-foreground))', fontSize: 14, lineHeight: 1.55, textAlign: 'center' },
  note: { margin: 0, color: 'hsl(var(--muted-foreground))', fontSize: 12.5 },
  link: { display: 'block', marginTop: 18, textAlign: 'center', color: 'hsl(var(--primary))', fontSize: 13, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' },
  badge: {
    width: 52, height: 52, borderRadius: '50%', background: 'hsl(var(--primary))', color: 'hsl(var(--primary-foreground))',
    display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 18px', fontSize: 26, fontWeight: 700,
  },
  // A button that is really a navigation link: same look as `btn`, without the top margin used inside forms.
  btnLink: {
    display: 'block', boxSizing: 'border-box', width: '100%', textAlign: 'center', textDecoration: 'none',
    padding: '14px', background: 'hsl(var(--primary))', color: 'hsl(var(--primary-foreground))', border: 'none', borderRadius: 8, fontSize: 15, fontWeight: 700, cursor: 'pointer',
  },
  btnFlush: { marginTop: 0 },
  fieldWrap: { position: 'relative' },
  inputWithToggle: { paddingRight: 68, width: '100%', boxSizing: 'border-box' },
  toggle: {
    position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none',
    color: 'hsl(var(--primary))', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: '8px', fontFamily: 'inherit',
  },
}
