import {AuthenticatedFrame} from './components/navigation/UniversalHeader'
import {NavigationSafetyProvider} from './components/navigation/navigationSafety'
import {COMMERCIAL_INTELLIGENCE_ENABLED} from './services/commercialIntelligence'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { Suspense, lazy, type ReactNode } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { selectedWorkspace } from './api/saasContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { ClientProvider } from './contexts/ClientContext'
import Login from './components/Login'
import ForgotPassword from './pages/auth/ForgotPassword'
import ResetPassword from './pages/auth/ResetPassword'
import VerifyEmail from './pages/auth/VerifyEmail'
import LegacyDashboard from './components/Dashboard'
import JobPlanner from './components/JobPlanner'
import JobDetail from './components/JobDetail'
import BrandList from './components/BrandList'
import BrandForm from './components/BrandForm'
import MediaLibraryHub from './components/MediaLibraryHub'
import Templates from './components/Templates'
import StarterDesignEditor from './components/StarterDesignEditor'
import VideoTemplateEditor from './components/VideoTemplateEditor'
import Layout from './components/Layout'
import StudioPage from './components/studio/StudioPage'
import { AppShell } from './components/shell/AppShell'
import { LoadingState } from './components/common/LoadingState'
import { LEGACY_STUDIO_ROUTE } from './config/studioRoutes'
import { legacyStudioRedirectRoutes } from './routes/studioRedirects'

const GuestHome = lazy(() => import('./pages/StudioShowcase').then(module => ({ default: module.GuestHome })))
const SaaSDashboard = lazy(() => import('./pages/SaaSDashboard'))
const SubscriptionInvite = lazy(() => import('./pages/SubscriptionInvite'))
const RoleDashboard = lazy(() => import('./pages/RoleDashboard'))
const StudioHomePreview = lazy(() => import('./pages/StudioHomePreview'))
const CollageSplitter = lazy(() => import('./components/CollageSplitter'))
const VirtualAssetLibrary = lazy(() => import('./components/VirtualAssetLibrary'))
const ContentBriefPage = lazy(() => import('./pages/ContentBriefPage'))
const ContentWorkflowPages = lazy(() => import('./pages/ContentWorkflowPages'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const ClientsPage = lazy(() => import('./pages/ClientsPage'))
const NewClientPage = lazy(() => import('./pages/NewClientPage'))
const ClientOverviewPage = lazy(() => import('./pages/ClientOverviewPage'))
const CommercialIntelligencePage = lazy(() => import('./pages/CommercialIntelligencePage'))
const IntelligencePage = lazy(() => import('./pages/IntelligencePage'))
const PositioningPage = lazy(() => import('./pages/PositioningPage'))
const AuditPage = lazy(() => import('./pages/AuditPage'))
const StrategyPage = lazy(() => import('./pages/StrategyPage'))
const CampaignsPage = lazy(() => import('./pages/CampaignsPage'))
const CreateHubPage = lazy(() => import('./pages/CreateHubPage'))
const RepurposePage = lazy(() => import('./pages/RepurposePage'))
const BrandKitPage = lazy(() => import('./pages/BrandKitPage'))
const LibraryPage = lazy(() => import('./pages/LibraryPage'))
const PublishWorkspacePage = lazy(() => import('./pages/PublishWorkspacePage'))
const CalendarPage = lazy(() => import('./pages/CalendarPage'))
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage'))
const LeadsPage = lazy(() => import('./pages/LeadsPage'))
const InboxPage = lazy(() => import('./pages/InboxPage'))
const TasksPage = lazy(() => import('./pages/TasksPage'))
const ServiceConfiguratorPage = lazy(() => import('./pages/ServiceConfiguratorPage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))
const KnowledgePage = lazy(() => import('./pages/KnowledgePage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const PostCreatorV2 = lazy(() => import('./pages/post-creator-v2/PostCreatorV2'))
const VideoStudioV3 = lazy(() => import('./pages/video-studio-v3/VideoStudioV3'))
const ReelCreator = lazy(() => import('./pages/video-studio-v3/ReelCreator'))
const VideoStudioV2 = lazy(() => import('./pages/video-studio-v2/VideoStudioV2'))
const PositioningLandingPage = lazy(() => import('./pages/PositioningLandingPage'))
const DeconstructorV3 = lazy(() => import('./pages/deconstructor/DeconstructorV3'))
const DeconstructorPage = lazy(() => import('./pages/deconstructor/DeconstructorPage'))
const ReconstructorAssetFinder = lazy(() => import('./pages/deconstructor/ReconstructorAssetFinder'))
const CarouselCreatorPage = lazy(() => import('./pages/carousel-creator/CarouselCreatorPage'))

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div style={{ padding: 48, color: '#666', textAlign: 'center' }}>Loading…</div>
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function PageFallback() {
  return (
    <div className="p-6">
      <LoadingState rows={4} />
    </div>
  )
}

function AppRoutes() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const path=location.pathname.replace(/\/$/,'')
  const accountPages=['/home','/studio-home-preview','/subscriptions','/subscription-invite','/login','/verify-email','/forgot-password','/reset-password',...(COMMERCIAL_INTELLIGENCE_ENABLED?['/commercial-intelligence']:[])]
  const workspacePages=['/post-creator-v2','/carousel-creator','/reel-creator','/create-brief','/video-studio-v3','/virtual-asset-library','/home','/studio-home-preview',...(COMMERCIAL_INTELLIGENCE_ENABLED?['/commercial-intelligence']:[])]
  if(user?.saas_managed && user.role!=='admin' && !accountPages.includes(path) && (!selectedWorkspace() || !workspacePages.includes(path))) return <Navigate to="/subscriptions" replace />
  if (user?.role === 'post_creator_client' && !['/post-creator-v2','/home','/studio-home-preview','/subscriptions','/subscription-invite',...(COMMERCIAL_INTELLIGENCE_ENABLED?['/commercial-intelligence']:[])].includes(path)) return <Navigate to="/post-creator-v2" replace />

  // Public recovery routes must render even if the backend is unavailable.
  // Protected routes retain their own RequireAuth loading guard.

  return (
    <Routes>
      {COMMERCIAL_INTELLIGENCE_ENABLED&&<Route path="/commercial-intelligence" element={<RequireAuth><Suspense fallback={<PageFallback/>}><CommercialIntelligencePage/></Suspense></RequireAuth>}/>}
      <Route path="/subscriptions" element={<RequireAuth><Suspense fallback={<PageFallback/>}><SaaSDashboard/></Suspense></RequireAuth>}/>
      <Route path="/subscription-invite" element={<Suspense fallback={<PageFallback/>}><SubscriptionInvite/></Suspense>}/>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
      {/* Forgot Password / email verification: PUBLIC (no RequireAuth) — people reach these while signed out. The reset and verification
          links carry their one-time token in the URL fragment (#token=…), never in the path or query. */}
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />

      {/* Social Genius Positioning landing page — PUBLIC, unauthenticated, own full-screen chrome
          (no AppShell/RequireAuth), same convention as /studio and /video-studio-v2 below. This is
          the marketing page explaining why positioning comes before content spend — a completely
          separate experience from the authenticated, client-scoped strategist workspace at
          /clients/:clientId/positioning (PositioningPage, registered further down inside the
          AppShell route group). Do not merge these two routes/pages. */}
      <Route
        path="/positioning"
        element={
          <Suspense fallback={<PageFallback />}>
            <PositioningLandingPage />
          </Suspense>
        }
      />

      {/* The old video editor's URLs (/studio and /clients/:clientId/studio) now redirect to the approved Video Studio V2 (/video-studio-v2).
          The original editor component is preserved, unchanged, at the explicit legacy path below; nothing links to it. */}
      {legacyStudioRedirectRoutes}
      <Route
        path={LEGACY_STUDIO_ROUTE}
        element={
          <RequireAuth>
            <StudioPage />
          </RequireAuth>
        }
      />

      {/* Full-screen Post Creator editor. */}
      <Route
        path="/post-creator-v2"
        element={
          <RequireAuth>
            <Suspense fallback={<PageFallback />}>
              <PostCreatorV2 />
            </Suspense>
          </RequireAuth>
        }
      />

      {/* Video Studio V2 — six-stage workflow (Brief/Intelligence/Creative Lab/Create-Edit/Review/Learn)
          built from the approved visual reference, parallel to the existing Video Studio. Own
          full-screen chrome, not the AppShell. */}
      <Route
        path="/video-studio-v2"
        element={
          <RequireAuth>
            <Suspense fallback={<PageFallback />}>
              <VideoStudioV2 />
            </Suspense>
          </RequireAuth>
        }
      />

      <Route path="/reel-creator" element={<RequireAuth><Suspense fallback={<PageFallback />}><ReelCreator /></Suspense></RequireAuth>} />
      <Route path="/video-studio-v3" element={<RequireAuth><Suspense fallback={<PageFallback />}><VideoStudioV3 /></Suspense></RequireAuth>} />
      <Route path="/deconstructor-v3/:referenceVideoId?" element={<RequireAuth><Suspense fallback={<PageFallback />}><DeconstructorV3 /></Suspense></RequireAuth>} />
      <Route path="/reconstructor/assets" element={<RequireAuth><Suspense fallback={<PageFallback />}><ReconstructorAssetFinder /></Suspense></RequireAuth>} />
      <Route path="/create/:stage" element={<RequireAuth><Suspense fallback={<PageFallback />}><ContentWorkflowPages /></Suspense></RequireAuth>} />
      <Route path="/collage-splitter" element={<RequireAuth><Suspense fallback={<PageFallback />}><CollageSplitter /></Suspense></RequireAuth>} />
      <Route path="/virtual-asset-library" element={<RequireAuth><Suspense fallback={<PageFallback />}><VirtualAssetLibrary /></Suspense></RequireAuth>} />
      <Route path="/create-brief" element={<RequireAuth><Suspense fallback={<PageFallback />}><ContentBriefPage /></Suspense></RequireAuth>} />

      {/* The creative home and role dashboards have independent entry points. */}
      <Route path="/studio-home-preview" element={<RequireAuth><ClientProvider><Suspense fallback={<PageFallback />}><StudioHomePreview /></Suspense></ClientProvider></RequireAuth>} />
      <Route path="/dashboard" element={<RequireAuth><Suspense fallback={<PageFallback />}><RoleDashboard /></Suspense></RequireAuth>} />
      <Route path="/home" element={<RequireAuth><ClientProvider><Suspense fallback={<PageFallback />}><StudioHomePreview /></Suspense></ClientProvider></RequireAuth>} />

      {/* Creator workspace: full-width editing surface, outside the legacy application sidebar. */}
      <Route path="/carousel-creator" element={<RequireAuth><ClientProvider><Suspense fallback={<PageFallback />}><CarouselCreatorPage /></Suspense></ClientProvider></RequireAuth>} />

      {/* Unified platform shell */}
      <Route
        element={
          <RequireAuth>
            <ClientProvider>
              <AppShell />
            </ClientProvider>
          </RequireAuth>
        }
      >
        <Route
          path="/dashboard-classic"
          element={<Suspense fallback={<PageFallback />}><DashboardPage /></Suspense>}
        />
        <Route
          path="/clients"
          element={<Suspense fallback={<PageFallback />}><ClientsPage /></Suspense>}
        />
        <Route
          path="/clients/new"
          element={<Suspense fallback={<PageFallback />}><NewClientPage /></Suspense>}
        />
        <Route path="/clients/:clientId/overview" element={<Suspense fallback={<PageFallback />}><ClientOverviewPage /></Suspense>} />
        <Route path="/clients/:clientId/intelligence" element={<Suspense fallback={<PageFallback />}><IntelligencePage /></Suspense>} />
        <Route path="/clients/:clientId/positioning" element={<Suspense fallback={<PageFallback />}><PositioningPage /></Suspense>} />
        <Route path="/clients/:clientId/audit" element={<Suspense fallback={<PageFallback />}><AuditPage /></Suspense>} />
        <Route path="/clients/:clientId/strategy" element={<Suspense fallback={<PageFallback />}><StrategyPage /></Suspense>} />
        <Route path="/clients/:clientId/campaigns" element={<Suspense fallback={<PageFallback />}><CampaignsPage /></Suspense>} />
        <Route path="/clients/:clientId/campaigns/:campaignId" element={<Suspense fallback={<PageFallback />}><CampaignsPage /></Suspense>} />
        <Route path="/clients/:clientId/create" element={<Suspense fallback={<PageFallback />}><CreateHubPage /></Suspense>} />
        <Route path="/clients/:clientId/repurpose" element={<Suspense fallback={<PageFallback />}><RepurposePage /></Suspense>} />
        <Route path="/clients/:clientId/brand-kit" element={<Suspense fallback={<PageFallback />}><BrandKitPage /></Suspense>} />
        <Route path="/clients/:clientId/library" element={<Suspense fallback={<PageFallback />}><LibraryPage /></Suspense>} />
        <Route path="/clients/:clientId/publish" element={<Suspense fallback={<PageFallback />}><PublishWorkspacePage /></Suspense>} />
        <Route path="/clients/:clientId/calendar" element={<Suspense fallback={<PageFallback />}><CalendarPage /></Suspense>} />
        <Route path="/clients/:clientId/leads" element={<Suspense fallback={<PageFallback />}><LeadsPage /></Suspense>} />
        <Route path="/clients/:clientId/inbox" element={<Suspense fallback={<PageFallback />}><InboxPage /></Suspense>} />
        <Route path="/clients/:clientId/tasks" element={<Suspense fallback={<PageFallback />}><TasksPage /></Suspense>} />
        <Route path="/clients/:clientId/analytics" element={<Suspense fallback={<PageFallback />}><AnalyticsPage /></Suspense>} />
        <Route path="/clients/:clientId/service-config" element={<Suspense fallback={<PageFallback />}><ServiceConfiguratorPage /></Suspense>} />

        <Route path="/deconstructor" element={<Suspense fallback={<PageFallback />}><DeconstructorPage /></Suspense>} />
        <Route path="/deconstructor/:referenceVideoId" element={<Suspense fallback={<PageFallback />}><DeconstructorPage /></Suspense>} />
        <Route path="/connections" element={<Suspense fallback={<PageFallback />}><ConnectionsPage /></Suspense>} />
        <Route path="/knowledge" element={<Suspense fallback={<PageFallback />}><KnowledgePage /></Suspense>} />
        <Route path="/settings" element={<Suspense fallback={<PageFallback />}><SettingsPage /></Suspense>} />
      </Route>

      <Route path="/video-template-design" element={<RequireAuth><Layout><VideoTemplateEditor /></Layout></RequireAuth>} />
      <Route path="/template-design" element={<RequireAuth><Layout><StarterDesignEditor /></Layout></RequireAuth>} />

      {/* Legacy routes kept for backwards compatibility — unchanged functionality, moved off /dashboard */}
      <Route
        path="/legacy/jobs-dashboard"
        element={
          <RequireAuth>
            <Layout>
              <LegacyDashboard />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/planner"
        element={
          <RequireAuth>
            <Layout>
              <JobPlanner />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/jobs/:jobId"
        element={
          <RequireAuth>
            <Layout>
              <JobDetail />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/brands"
        element={
          <RequireAuth>
            <Layout>
              <BrandList />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/brands/new"
        element={
          <RequireAuth>
            <Layout>
              <BrandForm />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/brands/:brandId"
        element={
          <RequireAuth>
            <Layout>
              <BrandForm />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/assets"
        element={
          <RequireAuth>
            <Layout>
              <a href="/virtual-asset-library">Universal Asset Library</a><MediaLibraryHub />
            </Layout>
          </RequireAuth>
        }
      />
      <Route
        path="/templates"
        element={
          <RequireAuth>
            <Layout>
              <Templates />
            </Layout>
          </RequireAuth>
        }
      />
      <Route path="/" element={loading ? <PageFallback /> : user ? <Navigate to="/home" replace /> : <Suspense fallback={<PageFallback />}><GuestHome /></Suspense>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <NavigationSafetyProvider><AuthenticatedFrame><AppRoutes /></AuthenticatedFrame></NavigationSafetyProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
