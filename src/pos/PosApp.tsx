import { Navigate, useLocation } from "react-router-dom";
import SetupNotice from "../pages/SetupNotice";
import { isSupabaseConfigured } from "../lib/supabase";
import KdsPage from "../terminal/KdsPage";
import TerminalPage from "../terminal/TerminalPage";
import PosShell from "./PosShell";

/** Standalone POS and kitchen app used by Capacitor and the /pos entry. */
export default function PosApp() {
  const { pathname } = useLocation();
  const kitchen = /(?:^|\/)(kds|kitchen)(?:\/|$)/.test(pathname);

  if (!isSupabaseConfigured) {
    return (
      <PosShell>
        <SetupNotice />
      </PosShell>
    );
  }

  if (pathname === "/" || pathname === "/pos" || pathname === "/pos/") {
    return <Navigate to={pathname.startsWith("/pos") ? "/pos/terminal" : "/terminal"} replace />;
  }

  return (
    <PosShell>
      {kitchen ? <KdsPage embedded /> : <TerminalPage embedded />}
    </PosShell>
  );
}
