import type { ReactNode } from "react";
import { SiteFooter, SiteHeader } from "../../components/SiteChrome";

export default function LegalLayout({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <div className="marketing-shell app-wash">
      <SiteHeader />
      <article className="mx-auto max-w-3xl px-6 pb-24 pt-16">
        <h1 className="headline text-4xl sm:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-smoke">Last updated: {updated}</p>
        <div className="prose-legal mt-10 space-y-8">{children}</div>
      </article>
      <SiteFooter />
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-medium tracking-[-0.02em]">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-smoke">{children}</div>
    </section>
  );
}
