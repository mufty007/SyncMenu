import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { useAuth } from "./context/AuthContext";
import { isSupabaseConfigured } from "./lib/supabase";
import { RouteTitle } from "./lib/pageTitle";
import SetupNotice from "./pages/SetupNotice";

// Route-level code splitting keeps the kiosk player bundle lean for
// low-powered smart-TV browsers (dashboard code never loads on the TV).
const Landing = lazy(() => import("./pages/Landing"));
const ForDesigners = lazy(() => import("./pages/ForDesigners"));
const Contact = lazy(() => import("./pages/Contact"));
const Privacy = lazy(() => import("./pages/legal/Privacy"));
const Terms = lazy(() => import("./pages/legal/Terms"));
const Login = lazy(() => import("./pages/auth/Login"));
const Signup = lazy(() => import("./pages/auth/Signup"));
const ForgotPassword = lazy(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword"));
const Onboarding = lazy(() => import("./pages/auth/Onboarding"));
const StudioSetup = lazy(() => import("./pages/auth/StudioSetup"));
const InvitePage = lazy(() => import("./pages/auth/InvitePage"));
const DashboardLayout = lazy(() => import("./pages/dashboard/DashboardLayout"));
const HomePage = lazy(() => import("./pages/dashboard/HomePage"));
const MenusPage = lazy(() => import("./pages/dashboard/MenusPage"));
const MenuEditorPage = lazy(() => import("./pages/dashboard/MenuEditorPage"));
const ScreensPage = lazy(() => import("./pages/dashboard/ScreensPage"));
const PlaylistsPage = lazy(() => import("./pages/dashboard/PlaylistsPage"));
const PlaylistEditorPage = lazy(() => import("./pages/dashboard/PlaylistEditorPage"));
const MediaLibraryPage = lazy(() => import("./pages/dashboard/MediaLibraryPage"));
const SettingsPage = lazy(() => import("./pages/dashboard/SettingsPage"));
const OwnerIntegrationsPage = lazy(() => import("./pages/dashboard/IntegrationsPage"));
const BillingPage = lazy(() => import("./pages/dashboard/BillingPage"));
const PairConfirmPage = lazy(() => import("./pages/dashboard/PairConfirmPage"));
const StudioPage = lazy(() => import("./pages/studio/StudioPage"));
const StudioHomePage = lazy(() => import("./pages/studio/StudioHomePage"));
const PlayerPage = lazy(() => import("./pages/player/PlayerPage"));
const PublicMenuPage = lazy(() => import("./pages/PublicMenuPage"));
const HubPage = lazy(() => import("./pages/HubPage"));
const HandlePage = lazy(() => import("./pages/HubPage").then((m) => ({ default: m.HandlePage })));
const PublicPagePage = lazy(() => import("./pages/dashboard/PublicPagePage"));
const TvSetupPage = lazy(() => import("./pages/dashboard/TvSetupPage"));
const PrintQrPage = lazy(() => import("./pages/PrintQrPage"));
const KitchenPage = lazy(() => import("./pages/dashboard/KitchenPage"));
const PosSetupPage = lazy(() => import("./pages/dashboard/PosSetupPage"));
const PairDevicePage = lazy(() => import("./pages/dashboard/PairDevicePage"));
const TerminalPage = lazy(() => import("./terminal/TerminalPage"));
const KdsPage = lazy(() => import("./terminal/KdsPage"));
const PosApp = lazy(() => import("./pos/PosApp"));
const FloorPlanPage = lazy(() => import("./pages/dashboard/FloorPlanPage"));
const OrderingSettingsPage = lazy(() => import("./pages/dashboard/OrderingSettingsPage"));
const PrintStationPage = lazy(() => import("./pages/dashboard/PrintStationPage"));
const GuestOrderPage = lazy(() => import("./pages/GuestOrderPage"));
const GuestOrderStatusPage = lazy(() => import("./pages/GuestOrderStatusPage"));
const LoyaltyCardPage = lazy(() => import("./pages/LoyaltyCardPage"));
const LoyaltyJoinPage = lazy(() => import("./pages/LoyaltyJoinPage"));
const LoyaltyRecoverPage = lazy(() => import("./pages/LoyaltyCardPage").then((m) => ({ default: m.LoyaltyRecoverPage })));
const LoyaltyPage = lazy(() => import("./pages/dashboard/LoyaltyPage"));
const InventoryPage = lazy(() => import("./pages/dashboard/InventoryPage"));
const BookingsPage = lazy(() => import("./pages/dashboard/BookingsPage"));
const ReportsPage = lazy(() => import("./pages/dashboard/ReportsPage"));
const OrdersHistoryPage = lazy(() => import("./pages/dashboard/OrdersHistoryPage"));
const PlatformLayout = lazy(() => import("./pages/platform/PlatformLayout"));
const PlatformOverviewPage = lazy(() => import("./pages/platform/PlatformOverviewPage"));
const TenantsPage = lazy(() => import("./pages/platform/TenantsPage"));
const TenantDetailPage = lazy(() => import("./pages/platform/TenantDetailPage"));
const StudiosPage = lazy(() => import("./pages/platform/StudiosPage"));
const StudioDetailPage = lazy(() => import("./pages/platform/StudioDetailPage"));
const PlatformBillingPage = lazy(() => import("./pages/platform/PlatformBillingPage"));
const EmailsPage = lazy(() => import("./pages/platform/EmailsPage"));
const PlatformIntegrationsPage = lazy(() => import("./pages/platform/IntegrationsPage"));
const PlatformSettingsPage = lazy(() => import("./pages/platform/PlatformSettingsPage"));
const AdminsPage = lazy(() => import("./pages/platform/AdminsPage"));
const AuditPage = lazy(() => import("./pages/platform/AuditPage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));
const UnsubscribePage = lazy(() => import("./pages/UnsubscribePage"));

function Spinner() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
    </div>
  );
}

function Protected({ children }: { children: ReactNode }) {
  const { session, restaurant, isPlatformAdmin, isDesigner, studio, loading } = useAuth();
  const location = useLocation();
  if (!isSupabaseConfigured) return <SetupNotice />;
  if (loading) return <Spinner />;
  if (!session) {
    const from = location.pathname + location.search;
    return <Navigate to="/login" state={{ from }} replace />;
  }

  const path = location.pathname;
  const studioArea = path === "/studio" || path.startsWith("/studio/setup");
  const canvasStudio = path.startsWith("/studio/") && path !== "/studio" && !path.startsWith("/studio/setup");

  if (isDesigner) {
    if (!studio && path !== "/studio/setup") {
      return <Navigate to="/studio/setup" replace />;
    }
    if (studio && path === "/studio/setup") {
      const invite = new URLSearchParams(location.search).get("invite");
      return <Navigate to={invite ? `/invite/${invite}` : "/studio"} replace />;
    }
    if (!restaurant && !studioArea && path.startsWith("/app")) {
      return <Navigate to="/studio" replace />;
    }
    if (!restaurant && canvasStudio) {
      return <Navigate to="/studio" replace />;
    }
    return <>{children}</>;
  }

  if (!restaurant && path !== "/onboarding") {
    if (isPlatformAdmin) {
      return <Navigate to="/platform" replace />;
    }
    const onboardingPath = path.startsWith("/app/billing")
      ? `/onboarding${location.search}`
      : "/onboarding";
    return <Navigate to={onboardingPath} replace />;
  }
  if (path === "/studio" || path.startsWith("/studio/setup")) {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
}

function DesignerOnly({ children }: { children: ReactNode }) {
  const { canDesign, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!canDesign) return <Navigate to="/app/home" replace />;
  return <>{children}</>;
}

function PlatformProtected({ children }: { children: ReactNode }) {
  const { session, isPlatformAdmin, loading } = useAuth();
  const location = useLocation();
  if (!isSupabaseConfigured) return <SetupNotice />;
  if (loading) return <Spinner />;
  if (!session) {
    const from = location.pathname + location.search;
    return <Navigate to="/login" state={{ from }} replace />;
  }
  if (!isPlatformAdmin) {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
}

/** Scrolls to #hash targets after SPA navigations (e.g. /#pricing from the footer). */
function ScrollToHash() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const el = document.querySelector(hash);
      if (el) {
        el.scrollIntoView({ behavior: "smooth" });
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <ScrollToHash />
      <RouteTitle />
      <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/for-designers" element={<ForDesigners />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route
        path="/onboarding"
        element={
          <Protected>
            <Onboarding />
          </Protected>
        }
      />
      <Route
        path="/studio/setup"
        element={
          <Protected>
            <StudioSetup />
          </Protected>
        }
      />
      <Route
        path="/studio"
        element={
          <Protected>
            <StudioHomePage />
          </Protected>
        }
      />
      <Route
        path="/studio/:menuId"
        element={
          <Protected>
            <DesignerOnly>
              <StudioPage />
            </DesignerOnly>
          </Protected>
        }
      />
      <Route
        path="/pair/:code"
        element={
          <Protected>
            <PairConfirmPage />
          </Protected>
        }
      />
      <Route
        path="/pair-device/:code"
        element={
          <Protected>
            <PairDevicePage />
          </Protected>
        }
      />
      <Route
        path="/app"
        element={
          <Protected>
            <DashboardLayout />
          </Protected>
        }
      >
        <Route index element={<Navigate to="/app/home" replace />} />
        <Route path="home" element={<HomePage />} />
        <Route path="menus" element={<MenusPage />} />
        <Route path="menus/:menuId" element={<MenuEditorPage />} />
        <Route path="screens" element={<ScreensPage />} />
        <Route
          path="playlists"
          element={
            <DesignerOnly>
              <PlaylistsPage />
            </DesignerOnly>
          }
        />
        <Route
          path="playlists/:playlistId"
          element={
            <DesignerOnly>
              <PlaylistEditorPage />
            </DesignerOnly>
          }
        />
        <Route
          path="media"
          element={
            <DesignerOnly>
              <MediaLibraryPage />
            </DesignerOnly>
          }
        />
        <Route path="public" element={<PublicPagePage />} />
        <Route path="setup-tv" element={<TvSetupPage />} />
        <Route path="pos" element={<PosSetupPage />} />
        <Route path="kitchen" element={<KitchenPage />} />
        <Route path="orders" element={<OrdersHistoryPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="loyalty" element={<LoyaltyPage />} />
        <Route path="inventory" element={<InventoryPage />} />
        <Route path="bookings" element={<BookingsPage />} />
        <Route path="floor" element={<FloorPlanPage />} />
        <Route path="ordering" element={<OrderingSettingsPage />} />
        <Route path="print-station" element={<PrintStationPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="settings/integrations"
          element={
            <DesignerOnly>
              <OwnerIntegrationsPage />
            </DesignerOnly>
          }
        />
        <Route path="billing" element={<BillingPage />} />
      </Route>
      <Route
        path="/app/print-qr/:format"
        element={
          <Protected>
            <PrintQrPage />
          </Protected>
        }
      />
      <Route path="/unsubscribe" element={<UnsubscribePage />} />
      <Route
        path="/platform"
        element={
          <PlatformProtected>
            <PlatformLayout />
          </PlatformProtected>
        }
      >
        <Route index element={<PlatformOverviewPage />} />
        <Route path="tenants" element={<TenantsPage />} />
        <Route path="tenants/:id" element={<TenantDetailPage />} />
        <Route path="studios" element={<StudiosPage />} />
        <Route path="studios/:id" element={<StudioDetailPage />} />
        <Route path="billing" element={<PlatformBillingPage />} />
        <Route path="emails" element={<EmailsPage />} />
        <Route path="integrations" element={<PlatformIntegrationsPage />} />
        <Route path="settings" element={<PlatformSettingsPage />} />
        <Route path="admins" element={<AdminsPage />} />
        <Route path="audit" element={<AuditPage />} />
      </Route>
      <Route path="/play" element={<PlayerPage />} />
      <Route path="/pos/*" element={isSupabaseConfigured ? <PosApp /> : <SetupNotice />} />
      <Route path="/terminal" element={isSupabaseConfigured ? <TerminalPage /> : <SetupNotice />} />
      <Route path="/kds" element={isSupabaseConfigured ? <KdsPage /> : <SetupNotice />} />
      <Route path="/m/:menuId" element={<PublicMenuPage />} />
      <Route path="/r/:restaurantId" element={<HubPage />} />
      <Route path="/t/:token" element={<GuestOrderPage />} />
      <Route path="/order" element={<GuestOrderPage />} />
      <Route path="/order-status/:orderId" element={<GuestOrderStatusPage />} />
      <Route path="/order-status" element={<GuestOrderStatusPage />} />
      <Route path="/loyalty/recover" element={<LoyaltyRecoverPage />} />
      <Route path="/loyalty/join" element={<LoyaltyJoinPage />} />
      <Route path="/loyalty/:token" element={<LoyaltyCardPage />} />
      {/* /@name. Anything else here is a page that does not exist. */}
      <Route path="/:handle" element={<HandlePage />} />
      <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
