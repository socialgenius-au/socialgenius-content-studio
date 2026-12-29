import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'
import { Breadcrumbs } from './Breadcrumbs'
import { useClient } from '@/contexts/ClientContext'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/common/StatusBadge'
import { MOCK_CAMPAIGNS } from '@/mocks/campaigns'
import './AppShell.css'
import { EntitlementProvider } from '@/contexts/EntitlementContext'
import { AICompanionProvider } from '@/contexts/AICompanionContext'
import { AICompanionDrawer } from '@/components/ai/AICompanionDrawer'
import { useNarrowViewport } from '@/hooks/useNarrowViewport'

function WorkspaceContextStrip(){
  const {client}=useClient()
  const activeCampaign=client?.activeCampaignId?(MOCK_CAMPAIGNS[client.id]??[]).find(c=>c.id===client.activeCampaignId):null
  return <div className="sg-shell-context">
    <Breadcrumbs/>
    <div className="sg-shell-context-badges">
      {client&&<Badge variant="outline">{client.industry}</Badge>}
      {activeCampaign&&<Badge variant="accent">{activeCampaign.name}</Badge>}
      {client&&client.positioningStatus!=='not_started'&&<StatusBadge status={client.positioningStatus}/>}
    </div>
  </div>
}

export function AppShell() {
  const narrow = useNarrowViewport()
  const [navOpen, setNavOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setNavOpen(false) }, [pathname, narrow])      // a drawer never outlives the page it opened from

  return (
    <EntitlementProvider>
      <AICompanionProvider>
        <div className="flex h-screen w-full overflow-hidden sg-gold-shell sg-shared-shell">
          <Sidebar narrow={narrow} open={navOpen} onClose={() => setNavOpen(false)} />
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar showMenuButton={narrow} onOpenMenu={() => setNavOpen(true)} />
            <main className="sg-shell-main flex-1 overflow-y-auto">
              <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-5 sm:p-8">
                <WorkspaceContextStrip />
                <Outlet />
              </div>
            </main>
          </div>
        </div>
        <AICompanionDrawer />
      </AICompanionProvider>
    </EntitlementProvider>
  )
}
