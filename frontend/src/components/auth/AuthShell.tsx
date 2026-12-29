import type { ReactNode } from 'react'
import { s } from './authStyles'
import {StudioBrandMark} from '../navigation/StudioBrand'

/** The page + card + logo block shared by every sign-in-family screen: identical to the structure of components/Login.tsx. */
export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div style={s.page}>
      <div style={s.card}>
        <div style={s.logoWrap}>
          <StudioBrandMark alt="Social Genius" className="sg-auth-logo"/>
          <h1 style={s.logoName}>Social Genius</h1>
          <p style={s.logoSub}>Content Studio</p><p style={{color:'hsl(var(--muted-foreground))',fontSize:12,marginTop:6}}>The Positioning People</p>
        </div>
        {children}
      </div>
    </div>
  )
}
