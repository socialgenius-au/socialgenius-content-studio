import { useState } from 'react'
import { Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { Search, Bell, Sparkles, Menu } from 'lucide-react'
import { ClientSwitcher } from './ClientSwitcher'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAICompanion } from '@/contexts/AICompanionContext'
import { useWorkspaceHeaderSlot } from '@/components/navigation/UniversalHeader'

const MOCK_NOTIFICATIONS = [
  { id: 'n1', text: 'Angle B reel is awaiting your approval', time: '12m ago' },
  { id: 'n2', text: 'Positioning statement pending client sign-off', time: '2h ago' },
  { id: 'n3', text: 'Warranty claims SLA task is overdue', time: '1d ago' },
]

interface TopBarProps {
  showMenuButton?: boolean
  onOpenMenu?: () => void
  showClientSwitcher?: boolean
  showSampleNotifications?: boolean
}

/** Workspace controls live in the one universal header, while retaining their
 * ClientProvider and AICompanionProvider context through the portal. */
export function TopBar({ showMenuButton = false, onOpenMenu, showClientSwitcher = true, showSampleNotifications = true }: TopBarProps = {}) {
  const slot = useWorkspaceHeaderSlot()
  const { open: openCompanion } = useAICompanion()
  const [search, setSearch] = useState('')
  if (!slot) return null
  const notifications=showSampleNotifications?MOCK_NOTIFICATIONS:[]
  const searchField = <div className="sg-shell-search-field">
    <Search aria-hidden="true" className="h-4 w-4" />
    <Input aria-label="Search projects, templates, assets" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search projects, templates, assets…" />
  </div>
  return createPortal(
    <div className="sg-shell-tools" aria-label="Workspace controls">
      {showMenuButton && (
        <Button type="button" variant="outline" size="icon" className="sg-shell-tool-button" onClick={onOpenMenu} aria-label="Open navigation">
          <Menu className="h-5 w-5" />
        </Button>
      )}
      {showClientSwitcher?<ClientSwitcher />:<Button asChild variant="outline" className="sg-client-switcher"><Link to="/subscriptions">Workspaces</Link></Button>}
      <div className="sg-shell-search-desktop">{searchField}</div>
      <div className="sg-shell-search-compact">
        <Popover>
          <PopoverTrigger asChild><Button variant="outline" size="icon" className="sg-shell-tool-button" aria-label="Open search"><Search /></Button></PopoverTrigger>
          <PopoverContent align="end" className="w-[min(320px,90vw)] p-3">{searchField}</PopoverContent>
        </Popover>
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="icon" className="sg-shell-tool-button relative" aria-label="Notifications">
            <Bell />
            {notifications.length>0&&<span className="sg-shell-notification-count">{notifications.length}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[min(288px,90vw)] p-2">
          <p className="px-1 py-1 text-xs font-semibold text-muted-foreground">Notifications</p>
          <div className="flex flex-col gap-1">
            {!notifications.length&&<p className="p-2 text-xs text-muted-foreground">No notifications in this dashboard.</p>}
            {notifications.map(n => (
              <div key={n.id} className="rounded-md px-2 py-1.5 text-xs hover:bg-muted">
                <p className="text-foreground">{n.text}</p>
                <p className="text-[10px] text-muted-foreground">{n.time}</p>
              </div>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <Button size="sm" className="sg-shell-companion" aria-label="AI Companion" onClick={openCompanion}>
        <Sparkles /><span>AI Companion</span>
      </Button>
    </div>,slot
  )
}
