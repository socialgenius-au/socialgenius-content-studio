/** Greedy word wrap of `content` into lines no wider than `maxWidth` (px). "\n" always breaks. A word wider than the line is split by characters. */
export function wrapText(content: string, maxWidth: number, measure: (s: string) => number, maxLines?: number): string[] {
  const out: string[] = []
  for (const para of content.split('\n')) {
    if (para === '') { out.push(''); continue }
    let line = ''
    for (const word of para.split(/(\s+)/).filter(w => w !== '')) {
      const trial = line + word
      if (line !== '' && measure(trial.trimEnd()) > maxWidth) {
        out.push(line.trimEnd()); line = word.trimStart()
      } else line = trial
      while (measure(line.trimEnd()) > maxWidth && line.trimEnd().length > 1) {        // a single over-long word (a trailing space is not part of the line's width)
        let cut = line.length - 1
        while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--
        out.push(line.slice(0, cut)); line = line.slice(cut)
      }
    }
    out.push(line.trimEnd())
  }
  return maxLines && out.length > maxLines ? out.slice(0, maxLines) : out
}

