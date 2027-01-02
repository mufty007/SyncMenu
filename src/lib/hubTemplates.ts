import type { CSSProperties } from "react";
import { textOn } from "./color";
import type { HubLook } from "./types";

export type HubTemplateId = "classic" | "cover" | "photo" | "bold" | "night" | "pop" | "cart" | "bistro";
export type ButtonShape = "pill" | "round" | "square";
export interface HubStyle {
  cover_url?: string | null;
  shape?: ButtonShape;
  links?: { label: string; url: string }[];
}

export const HUB_TEMPLATES: { id: HubTemplateId; name: string; hint: string; photo?: boolean }[] = [
  { id: "classic", name: "Classic", hint: "Soft colour, white buttons" },
  { id: "cover", name: "Cover", hint: "A wide photo on top", photo: true },
  { id: "photo", name: "Full photo", hint: "Your food fills the screen", photo: true },
  { id: "bold", name: "Bold", hint: "Your name, very big" },
  { id: "night", name: "Night", hint: "Dark with a glow" },
  { id: "pop", name: "Pop", hint: "Bright, thick outlines" },
  { id: "cart", name: "Street cart", hint: "Striped awning, spot first" },
  { id: "bistro", name: "Bistro", hint: "Quiet, with a serif name" },
];

export const SHAPES: { id: ButtonShape; label: string; radius: string }[] = [
  { id: "pill", label: "Pill", radius: "999px" },
  { id: "round", label: "Rounded", radius: "16px" },
  { id: "square", label: "Square", radius: "3px" },
];

export interface HubTheme {
  layout: "center" | "cover" | "photo" | "block" | "awning";
  /** Light text on a dark page. */
  dark: boolean;
  page: CSSProperties;
  title: string;
  button: CSSProperties;
  primary: CSSProperties;
  /** Links drawn as plain rows with a line between them. */
  rows: boolean;
  shape: ButtonShape;
  /** How the menu below is drawn, and whether it sits on its own white panel. */
  list: HubLook;
  panel: boolean;
}

const INK = "#1f2933";
export const NIGHT = "#141b21";

export function hubTheme(id: HubTemplateId, accent: string): HubTheme {
  const fill: CSSProperties = { background: accent, color: textOn(accent) };
  const base: HubTheme = {
    layout: "center",
    dark: false,
    page: { background: "#fff", color: INK },
    title: "text-4xl font-semibold leading-[1.04] tracking-[-0.045em]",
    button: { background: "#fff", color: INK, boxShadow: "0 10px 24px -16px rgba(31,41,51,.55), 0 0 0 1px rgba(31,41,51,.06)" },
    primary: fill,
    rows: false,
    shape: "pill",
    list: "classic",
    panel: false,
  };
  const glass: CSSProperties = { background: "rgba(255,255,255,.14)", color: "#fff", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.22)" };
  switch (id) {
    case "cover":
      return { ...base, layout: "cover", shape: "round", button: { background: `color-mix(in srgb, ${accent} 11%, white)`, color: INK } };
    case "photo":
      return {
        ...base, layout: "photo", dark: true, list: "bold", page: { background: NIGHT, color: "#fff" },
        button: { ...glass, backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)" }, primary: { background: "#fff", color: INK },
      };
    case "bold":
      return {
        ...base, layout: "block", dark: true, list: "bold", shape: "round", page: { background: NIGHT, color: "#fff" },
        title: "text-[clamp(2.75rem,15cqw,4.5rem)] font-bold leading-[0.92] tracking-[-0.055em]", button: glass, primary: { background: "#fff", color: INK },
      };
    case "night":
      return {
        ...base, dark: true, list: "bold",
        page: { background: `radial-gradient(130% 460px at 50% -60px, color-mix(in srgb, ${accent} 62%, ${NIGHT}) 0%, ${NIGHT} 100%) no-repeat ${NIGHT}`, color: "#fff" },
        title: "font-[Outfit] text-[2.6rem] font-semibold leading-none tracking-[-0.03em]",
        button: { background: "rgba(20,27,33,.55)", color: "#fff", boxShadow: `inset 0 0 0 1.5px ${accent}, 0 0 22px -8px ${accent}` },
        primary: { ...fill, boxShadow: `0 0 34px -6px ${accent}` },
      };
    case "pop": {
      const edge = { border: `2.5px solid ${INK}`, boxShadow: `4px 4px 0 ${INK}` };
      return {
        ...base, shape: "round", list: "cart", panel: true, page: { background: accent, color: textOn(accent) },
        title: "font-['Bricolage_Grotesque'] text-[2.75rem] font-extrabold leading-[0.95] tracking-[-0.04em]",
        button: { background: "#fff", color: INK, ...edge }, primary: { background: INK, color: "#fff", border: `2.5px solid ${INK}`, boxShadow: "4px 4px 0 rgba(255,255,255,.85)" },
      };
    }
    case "cart":
      return {
        ...base, layout: "awning", list: "cart", panel: true, page: { background: `color-mix(in srgb, ${accent} 14%, white)`, color: INK },
        button: { background: "#fff", color: INK, boxShadow: `inset 0 0 0 2px ${accent}` },
      };
    case "bistro":
      return {
        ...base, rows: true, shape: "square", title: "font-[Fraunces] text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.03em]",
        button: { color: INK }, primary: { background: INK, color: "#fff" },
      };
    default:
      return { ...base, page: { background: `linear-gradient(180deg, color-mix(in srgb, ${accent} 34%, white) 0, #fff 30rem) no-repeat #fff`, color: INK } };
  }
}
