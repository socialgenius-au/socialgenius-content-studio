import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastTextOnSwatch } from './uiContrast'

const css = readFileSync(new URL('./ui-theme.css', import.meta.url), 'utf8')
const channel = (s: string): number[] => {
  const m = /^(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)% (\d+(?:\.\d+)?)%$/.exec(s)
  if (!m) throw new Error('Expected HSL channel triplet: '+s)
  const h=Number(m[1]), sat=Number(m[2])/100, l=Number(m[3])/100
  const a=sat*Math.min(l,1-l)
  const f=(n:number)=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1))}
  return [f(0),f(8),f(4)]
}
const luminance=(rgb:number[])=>rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
const ratio=(a:number[],b:number[])=>{const l1=luminance(a),l2=luminance(b);return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05)}
const pairs: [string,string,number][] = [
  ['foreground','background',4.5],['foreground','card',4.5],['foreground','popover',4.5],
  ['foreground','secondary',4.5],['foreground','input-surface',4.5],
  ['muted-foreground','background',4.5],['muted-foreground','card',4.5],['muted-foreground','muted',4.5],['muted-foreground','input-surface',4.5],
  ['primary','background',4.5],['primary','card',4.5],['primary-foreground','primary',4.5],
  ['toolbar-foreground','toolbar',4.5],['hover-foreground','hover',4.5],['selected-foreground','selected',4.5],
  ['accent-foreground','accent',4.5],['success','success-surface',4.5],['warning','warning-surface',4.5],
  ['destructive','error-surface',4.5],['destructive-foreground','destructive',4.5],
  ['success','card',4.5],['warning','card',4.5],['destructive','card',4.5],
  ['input','input-surface',3],['input','card',3],['ring','toolbar',3],['ring','card',3],
]
for (const theme of ['light']) {
  const m = new RegExp('/\\* theme: '+theme+' \\*/[^{]+\\{([^}]+)\\}').exec(css)
  if (!m) throw new Error('Missing palette '+theme)
  const tokens=Object.fromEntries([...m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(x=>[x[1],x[2].trim()]))
  describe(theme+' semantic palette',()=>{
    for (const [fg,bg,min] of pairs) it(`${fg} / ${bg} >= ${min}`,()=>expect(ratio(channel(tokens[fg]),channel(tokens[bg]))).toBeGreaterThanOrEqual(min))
    it('keeps raw CSS color aliases separate from HSL channel tokens',()=>{
      expect(tokens['ui-border']).toBe('hsl(var(--border))')
      expect(tokens['ui-control-border']).toBe('hsl(var(--input))')
      expect(tokens['ui-toolbar']).toBe('hsl(var(--toolbar))')
      expect(tokens['ui-toolbar-text']).toBe('hsl(var(--toolbar-foreground))')
    })
  })
}
it('rejects deliberately invalid near-white foreground on white',()=>{
  expect(ratio([.933,.933,.933],[1,1,1])).toBeLessThan(4.5)
})
it('chooses readable UI initials without modifying client colours',()=>{
  expect(contrastTextOnSwatch('#C89A2E')).toBe('#000000')
  expect(contrastTextOnSwatch('#2FD8C8')).toBe('#000000')
  expect(contrastTextOnSwatch('#1E3D2A')).toBe('#ffffff')
})

it('uses only one application palette for all compatibility shells',()=>{expect(css).not.toMatch(/theme: (dark|gold)/);expect(css).not.toContain('color-scheme: dark')})
