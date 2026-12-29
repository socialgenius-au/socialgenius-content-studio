import { useLocation, matchPath, Link } from 'react-router-dom'
import { NAV_GROUPS } from '@/config/navigation'
import { ChevronRight } from 'lucide-react'
import { useClient } from '@/contexts/ClientContext'

export function Breadcrumbs() {
  const location = useLocation()
  const { client } = useClient()

  const allItems = NAV_GROUPS.flatMap(g => g.items)
  const current = allItems.find(item => {
    const pattern = item.clientScoped ? item.path.replace('{clientId}', ':clientId') : item.path
    return matchPath(pattern, location.pathname)
  })??allItems.find(item=>item.clientScoped&&matchPath({path:item.path.replace("{clientId}",":clientId"),end:false},location.pathname))

  const fallback = location.pathname==='/clients/new'?'New client':location.pathname.endsWith('/overview')?'Overview':location.pathname==='/dashboard-classic'?'Campaigns & Growth':null
  if (!current&&!fallback) return null

  return (
    <nav aria-label="Breadcrumb" className="sg-shell-breadcrumbs flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <Link to="/home" className="font-medium text-primary hover:underline">Home</Link>
      {(current?.clientScoped||fallback==='Overview') && client && (
        <>
          <ChevronRight size={13} aria-hidden="true"/>
          <span className="text-foreground">{client.name}</span>
        </>
      )}
      <ChevronRight size={13} aria-hidden="true"/>
      <span aria-current="page" className="font-semibold text-foreground">{current?.label??fallback}</span>
    </nav>
  )
}
