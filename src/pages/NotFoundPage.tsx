import { Link } from "react-router-dom";
import Logo from "../components/Logo";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-cloud p-8 text-center">
      <Logo size={30} />
      <h1 className="page-title mt-8">We couldn't find that page</h1>
      <p className="mt-2 max-w-sm text-smoke">
        The link may be old or mistyped. If you scanned a code in a restaurant, ask staff for a new one.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link to="/app" className="btn-primary">Open the dashboard</Link>
        <Link to="/" className="btn-secondary">SyncMenu home</Link>
      </div>
    </main>
  );
}
