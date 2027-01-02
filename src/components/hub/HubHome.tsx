import type { ComponentType, CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { textOn } from "../../lib/color";
import { hubTheme, NIGHT, SHAPES, type HubStyle, type HubTemplateId } from "../../lib/hubTemplates";
import type { PageToday } from "../../lib/openHours";
import Today from "./Today";

type Icon = ComponentType<{ size?: number | string; className?: string }>;

export interface HubLink {
  id: string;
  label: string;
  href: string;
  icon?: Icon;
  /** A coloured dot, for delivery apps. */
  dot?: string;
  primary?: boolean;
  onClick?: () => void;
}

export interface HubHomeProps {
  template: HubTemplateId;
  accent: string;
  name: string;
  logo?: string | null;
  about?: string;
  style?: HubStyle;
  /** Used when the owner has not added a cover photo. */
  fallbackPhoto?: string | null;
  today?: PageToday;
  links: HubLink[];
  socials: (HubLink & { icon: Icon })[];
  hint?: string | null;
  /** A picture of the page: nothing can be tapped. */
  preview?: boolean;
}

function Anchor({ link, preview, className, style, children }: { link: HubLink; preview?: boolean; className: string; style?: CSSProperties; children: ReactNode }) {
  if (preview) return <span className={className} style={style}>{children}</span>;
  return (
    <a
      href={link.href}
      onClick={link.onClick}
      {...(/^https?:/i.test(link.href) ? { target: "_blank", rel: "noreferrer" } : {})}
      className={`${className} transition-transform active:scale-[0.98]`}
      style={style}
    >
      {children}
    </a>
  );
}

/** The top of a public page: who, where, and one button for each thing a guest can do. */
export default function HubHome(p: HubHomeProps) {
  const t = hubTheme(p.template, p.accent);
  const photo = p.style?.cover_url || p.fallbackPhoto || null;
  const radius = SHAPES.find((s) => s.id === (p.style?.shape ?? t.shape))!.radius;
  const left = t.layout === "block";
  const Name = p.preview ? "p" : "h1";

  const avatar = (size: string, extra = "") =>
    p.logo ? (
      <img src={p.logo} alt="" className={`${size} shrink-0 bg-white object-contain ${extra}`} />
    ) : (
      <span
        aria-hidden
        className={`${size} flex shrink-0 items-center justify-center text-3xl font-semibold ${extra}`}
        style={p.template === "pop" ? { background: "#fff", color: "#1f2933" } : { background: p.accent, color: textOn(p.accent) }}
      >
        {p.name.trim().charAt(0).toUpperCase()}
      </span>
    );

  const title = (
    <>
      <Name className={`text-balance break-words ${t.title}`}>{p.name}</Name>
      {p.about && <p className={`mt-3 max-w-[36ch] text-pretty text-[0.95rem] leading-snug ${left ? "" : "mx-auto"}`}>{p.about}</p>}
    </>
  );

  const socials = p.socials.length > 0 && (
    <div className={`flex flex-wrap gap-1 ${left ? "-ml-3" : "justify-center"}`}>
      {p.socials.map((s) => (
        <Anchor preview={p.preview} key={s.id} link={s} className="flex size-11 items-center justify-center rounded-full">
          <s.icon size={21} />
          <span className="sr-only">{s.label}</span>
        </Anchor>
      ))}
    </div>
  );

  const buttons = (
    <ul className={t.rows ? "" : "space-y-3"}>
      {p.links.map((link) => {
        const row = t.rows && !link.primary;
        return (
          <li key={link.id} className={t.rows ? (link.primary ? "mb-3" : "border-b border-ink/15") : ""}>
            <Anchor
              preview={p.preview}
              link={link}
              className={`flex min-h-14 w-full items-center gap-3 py-2 font-semibold ${row ? "px-1" : "px-4"} ${link.primary ? "text-lg" : "text-[0.95rem]"}`}
              style={{ ...(link.primary ? t.primary : t.button), borderRadius: row ? 0 : radius }}
            >
              <span className="flex w-6 shrink-0 justify-center" aria-hidden>
                {link.dot ? <span className="size-3 rounded-full ring-2 ring-white/70" style={{ background: link.dot }} /> : link.icon && <link.icon size={20} />}
              </span>
              <span className={`min-w-0 flex-1 text-balance leading-tight ${row ? "text-left" : "text-center"}`}>{link.label}</span>
              <span className="flex w-6 shrink-0 justify-center opacity-60" aria-hidden>
                {link.href.startsWith("#") ? link.primary && <ArrowDown size={19} /> : <ArrowUpRight size={17} />}
              </span>
            </Anchor>
          </li>
        );
      })}
    </ul>
  );

  const rest = (
    <>
      <Today today={p.today} dark={t.dark} big={t.layout === "awning"} preview={p.preview}
        frame={p.template === "pop" ? "border-[2.5px] border-ink shadow-[4px_4px_0_#1f2933]" : p.template === "bistro" ? "border-y border-ink/15 !rounded-none !px-1 !shadow-none" : ""} />
      {buttons}
      {p.hint && <p className={`text-sm ${left ? "" : "text-center"} ${t.dark ? "text-white/80" : ""}`}>{p.hint}</p>}
    </>
  );

  if (t.layout === "photo") {
    return (
      <header className="relative isolate flex flex-col justify-end overflow-hidden" style={{ minHeight: p.preview ? 780 : "min(100svh, 56rem)" }}>
        {photo ? <img src={photo} alt="" className="absolute inset-0 -z-20 size-full object-cover" /> : <div className="absolute inset-0 -z-20" style={{ background: p.accent }} />}
        <div className="absolute inset-0 -z-10" style={{ background: `linear-gradient(180deg, rgba(20,27,33,.25) 0%, rgba(20,27,33,.5) 38%, rgba(20,27,33,.9) 72%, ${NIGHT} 100%)` }} />
        <div className="space-y-5 px-5 pb-8 pt-28">
          <div className="text-center">
            {p.logo && <div className="mb-4 flex justify-center">{avatar("size-20", "rounded-full")}</div>}
            {title}
          </div>
          {socials}
          {rest}
        </div>
      </header>
    );
  }

  if (t.layout === "cover") {
    return (
      <header className="pb-7">
        {photo ? <img src={photo} alt="" className="h-60 w-full rounded-b-[2rem] object-cover" /> : <div className="h-44 rounded-b-[2rem]" style={{ background: p.accent }} />}
        <div className="relative -mt-12 flex justify-center">{avatar("size-24", "rounded-full border-4 border-white shadow-[0_12px_28px_-14px_rgba(31,41,51,.5)]")}</div>
        <div className="space-y-5 px-5 pt-4">
          <div className="text-center">{title}</div>
          {socials}
          {rest}
        </div>
      </header>
    );
  }

  if (t.layout === "block") {
    return (
      <header style={{ containerType: "inline-size" }}>
        <div className="rounded-b-[2.5rem] px-5 pb-6 pt-10" style={{ background: p.accent, color: textOn(p.accent) }}>
          {p.logo && <div className="mb-7">{avatar("size-16", "rounded-2xl")}</div>}
          {title}
          <div className="mt-4">{socials}</div>
        </div>
        <div className="space-y-4 px-5 py-5">{rest}</div>
      </header>
    );
  }

  return (
    <header>
      {t.layout === "awning" && (
        <div aria-hidden className="flex h-20 drop-shadow-[0_8px_10px_rgba(31,41,51,0.16)]">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="flex-1 rounded-b-full" style={{ background: i % 2 ? "#fff" : p.accent }} />
          ))}
        </div>
      )}
      <div className={`space-y-5 px-5 pb-8 ${t.layout === "awning" ? "pt-6" : "pt-12"}`}>
        <div className="text-center">
          <div className="mb-4 flex justify-center">
            {avatar("size-24", p.template === "pop" ? "rounded-3xl border-[2.5px] border-ink shadow-[4px_4px_0_#1f2933]" : "rounded-full shadow-[0_12px_28px_-14px_rgba(31,41,51,.5)]")}
          </div>
          {title}
        </div>
        {socials}
        {rest}
      </div>
    </header>
  );
}
