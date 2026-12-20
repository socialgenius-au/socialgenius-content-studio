/** For UI initials on arbitrary client swatches only; never edits a saved colour. */
export function contrastTextOnSwatch(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return 'currentColor'
  const rgb = m[1].match(/../g)!.map(x => parseInt(x,16)/255)
  const L = rgb.map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
    .reduce((sum,v,i) => sum + v*[.2126,.7152,.0722][i],0)
  return (L+.05)/.05 >= 1.05/(L+.05) ? '#000000' : '#ffffff'
}
