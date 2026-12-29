import { Component, type ErrorInfo, type ReactNode } from "react";

/** Screens nobody may be standing next to, so they recover by themselves. */
const UNATTENDED = /^\/(play|terminal|kds)(\/|$)/;
const TRIES_KEY = "syncmenu.crash-tries";
const CHUNK_KEY = "syncmenu.chunk-reload";
const CHUNK_ERROR = /dynamically imported module|importing a module script failed|unable to preload css/i;

function read(key: string) {
  try {
    return Number(sessionStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}
/** False when the browser can't remember, so callers don't reload forever. */
function write(key: string, value: number) {
  try {
    sessionStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

/** 5s, 10s, 20s and so on, up to 5 minutes. */
export const retryDelay = (tries: number) => Math.min(5000 * 2 ** tries, 300_000);

export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private timer = 0;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidMount() {
    // Five good minutes means the next crash is a new problem.
    this.timer = window.setTimeout(() => write(TRIES_KEY, 0), 300_000);
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page crashed", error, info.componentStack);
    clearTimeout(this.timer);
    // A new version was deployed and this page's files are gone: load it once.
    if (CHUNK_ERROR.test(error.message) && Date.now() - read(CHUNK_KEY) > 60_000 && write(CHUNK_KEY, Date.now())) {
      window.location.reload();
      return;
    }
    if (UNATTENDED.test(window.location.pathname)) {
      const tries = read(TRIES_KEY);
      const delay = write(TRIES_KEY, tries + 1) ? retryDelay(tries) : 60_000;
      this.timer = window.setTimeout(() => window.location.reload(), delay);
    }
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="flex min-h-dvh flex-col items-center justify-center bg-cloud p-8 text-center">
        <h1 className="page-title">This page stopped working</h1>
        <p className="mt-2 max-w-sm text-smoke">
          {UNATTENDED.test(window.location.pathname)
            ? "It will reload by itself in a moment."
            : "Reload to carry on. Changes you hadn't saved may be lost."}
        </p>
        <button type="button" className="btn-primary mt-6 min-h-12 px-6" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
