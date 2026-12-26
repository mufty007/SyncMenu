import type { Menu, MenuItem, MenuSection, Restaurant } from "../lib/types";
import MenuBoard, { boardDimensions } from "../templates/MenuBoard";
import ScaledFrame from "./ScaledFrame";

export type MenuWithSections = Menu & { sections: (MenuSection & { items: MenuItem[] })[] };
export const MENU_WITH_SECTIONS = "*, sections:menu_sections(*, items:menu_items(*))";

/** The real board, small. Portrait boards stand in the middle of the frame. */
export default function MenuThumb({ menu, restaurant }: { menu: MenuWithSections; restaurant: Restaurant }) {
  const { width, height } = boardDimensions(menu.orientation);
  return (
    <div aria-hidden className="pointer-events-none flex aspect-video select-none justify-center overflow-hidden bg-mist/60">
      <ScaledFrame
        designWidth={width}
        designHeight={height}
        className={menu.orientation === "portrait" ? "w-[31.64%] shadow-md" : "w-full"}
      >
        <MenuBoard
          data={{
            restaurantName: restaurant.name,
            logoUrl: restaurant.logo_url,
            currency: restaurant.currency,
            menuName: menu.name,
            sections: menu.sections ?? [],
          }}
          templateId={menu.template_id}
          config={{ ...menu.template_config, backgroundVideo: null, footerTicker: false }}
          orientation={menu.orientation}
        />
      </ScaledFrame>
    </div>
  );
}
