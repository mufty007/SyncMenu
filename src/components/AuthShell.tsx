import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DemoBoard, Device } from "./DemoBoard";
import Logo from "./Logo";

/** Sign-in and setup pages: the form on the left, the product under the same sky as the website on the right. */
export default function AuthShell({
  children,
  wide = false,
  title = "Change a price once. Every screen follows.",
}: {
  children: ReactNode;
  /** One centred column, for steps that need the room. */
  wide?: boolean;
  title?: string;
}) {
  return (
    <div className={`min-h-dvh bg-white ${wide ? "app-wash" : "lg:grid lg:grid-cols-2"}`}>
      <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
        <Link to="/" aria-label="SyncMenu home" className="self-start">
          <Logo size={30} />
        </Link>
        <main className="flex flex-1 items-center justify-center py-10">
          <div className={`w-full ${wide ? "max-w-3xl" : "max-w-sm"}`}>{children}</div>
        </main>
      </div>
      {!wide && (
        <aside aria-hidden className="p-3 max-lg:hidden">
          <div className="sky sky-panel sticky top-3 flex h-[calc(100dvh-1.5rem)] flex-col justify-between overflow-hidden rounded-[2rem]">
            <p className="headline max-w-[15ch] p-12 text-[clamp(2rem,3.4vw,3.25rem)]">{title}</p>
            <Device className="-mb-6 ml-12 -mr-40">
              <DemoBoard />
            </Device>
          </div>
        </aside>
      )}
    </div>
  );
}
