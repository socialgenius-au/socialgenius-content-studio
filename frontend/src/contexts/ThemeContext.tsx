import {
  createContext, useContext, useLayoutEffect, type ReactNode,
} from 'react'

export type ThemeMode = 'light' | 'dark' | 'auto'
type ResolvedTheme = 'light' | 'dark'

interface ThemeState {
  mode: ThemeMode
  resolvedTheme: ResolvedTheme
  setMode: (m: ThemeMode) => void
}

const ThemeCtx = createContext<ThemeState | null>(null)

// Application identity is fixed. Legacy mode callers remain source-compatible.
export function ThemeProvider({ children }: { children: ReactNode }) {
  useLayoutEffect(() => { document.documentElement.setAttribute('data-theme', 'light') }, [])
  return <ThemeCtx.Provider value={{mode:'light', resolvedTheme:'light',setMode:()=>{}}}>{children}</ThemeCtx.Provider>
}
export function useTheme(): ThemeState {
  const ctx = useContext(ThemeCtx)
  if (!ctx) throw new Error('useTheme must be inside ThemeProvider')
  return ctx
}
