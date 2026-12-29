import {readFileSync} from 'node:fs'
import {describe,expect,it} from 'vitest'
import {s} from './authStyles'
const login=readFileSync(new URL('../Login.tsx',import.meta.url),'utf8')
const shell=readFileSync(new URL('./AuthShell.tsx',import.meta.url),'utf8')
describe('SG-UI-03 shared authentication identity',()=>{
 it('renders login in the exact same shell as recovery screens',()=>{expect(login).toContain('<AuthShell>');expect(login).not.toContain('const s:');expect(shell).toContain('StudioBrandMark')})
 it('uses central approved semantic surfaces and actions',()=>{expect(s.page.background).toBe('hsl(var(--background))');expect(s.card.background).toBe('hsl(var(--card))');expect(s.btn.background).toBe('hsl(var(--primary))');expect(s.input.border).toContain('var(--ui-control-border)')})
 it('preserves login fields, show/hide, recovery link and development-only hint',()=>{
  expect(login).toContain('placeholder="Username"');expect(login).toContain('placeholder="Password"');expect(login).toContain('aria-pressed={showPassword}');expect(login).toContain("{loading ? 'Signing in…' : 'Sign In'}");expect(login).toContain('<Link to="/forgot-password"');expect(login).toContain('{import.meta.env.DEV &&');expect(s.forgot.textDecoration).toBe('underline')
 })
})
