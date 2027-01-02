import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Logo from "./Logo";

/** Sign-in and setup pages: the form on the left, the product under the same sky as the website on the right. */
export default function AuthShell({
  children,
  wide = false,
  title = "One menu. The cart and the restaurant.",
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
            <div className="p-12">
              <p className="headline max-w-[15ch] text-[clamp(2rem,3.4vw,3.25rem)]">{title}</p>
              <p className="mt-4 max-w-[36ch] text-sm leading-relaxed text-ink/80">
                A public menu guests can order from, loyalty on their phone, and a till when you need one.
              </p>
            </div>
            <div className="mx-auto mb-10 w-52 rounded-[1.75rem] bg-ink p-1.5">
              <div className="rounded-[1.4rem] bg-white p-3 text-[11px]">
                <p className="text-sm font-semibold">Big Bite Chicken</p>
                <p className="text-smoke">Order from your phone</p>
                {[
                  ["6 Hot Wings", "$5.90"],
                  ["Fillet Burger", "$6.50"],
                  ["Peri Fries", "$3.20"],
                ].map(([name, price]) => (
                  <div key={name} className="mt-2 flex items-center justify-between rounded-xl bg-cloud p-2.5">
                    <span>
                      <span className="block font-semibold">{name}</span>
                      <span className="text-smoke">{price}</span>
                    </span>
                    <span className="flex size-6 items-center justify-center rounded-full bg-brand text-sm leading-none text-white">+</span>
                  </div>
                ))}
                <p className="mt-4 rounded-full bg-ink py-2 text-center font-semibold text-white">Place order</p>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
