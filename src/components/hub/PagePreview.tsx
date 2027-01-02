import { hubTheme } from "../../lib/hubTemplates";
import type { MenuItem } from "../../lib/types";
import ScaledFrame from "../ScaledFrame";
import HubHome, { type HubHomeProps } from "./HubHome";
import PopularRow from "./PopularRow";

/** The real page at phone size, shrunk to fit. A picture only: nothing in it can be tapped. */
export default function PagePreview({ items = [], currency = "USD", height = 800, className = "", ...home }: HubHomeProps & {
  items?: MenuItem[];
  currency?: string;
  height?: number;
  className?: string;
}) {
  const theme = hubTheme(home.template, home.accent);
  return (
    <ScaledFrame designWidth={390} designHeight={height} className={className}>
      <div aria-hidden className="pointer-events-none h-full select-none overflow-hidden" style={theme.page}>
        <HubHome {...home} preview />
        <PopularRow items={items} title="Popular" accent={home.accent} currency={currency} dark={theme.dark} />
      </div>
    </ScaledFrame>
  );
}

export function Phone({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-[2.6rem] bg-[#11171c] p-[7px] shadow-[0_40px_70px_-36px_rgba(31,41,51,0.7),inset_0_0_0_1.5px_rgba(255,255,255,0.18)] ${className}`}>
      <div className="overflow-hidden rounded-[2.2rem] bg-white">{children}</div>
    </div>
  );
}
