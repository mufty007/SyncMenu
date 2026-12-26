import type { ReactNode } from "react";
import MenuBoard from "../templates/MenuBoard";
import type { TemplateId } from "../lib/types";
import ScaledFrame from "./ScaledFrame";

/** Sample menu used on the public site and beside the sign-in forms. */
export function demoData(wingsPrice = 5.9) {
  const item = (id: string, name: string, description: string, price: number, sort_order: number, featured = false) => ({
    id,
    section_id: "",
    name,
    description,
    price,
    image_url: null,
    available: true,
    featured,
    sort_order,
  });
  return {
    restaurantName: "Big Bite Chicken",
    logoUrl: null,
    currency: "USD",
    menuName: "Our Menu",
    sections: [
      {
        id: "s1",
        menu_id: "demo",
        name: "Chicken",
        sort_order: 0,
        items: [
          item("i1", "6 Hot Wings", "Crispy, spicy, legendary", wingsPrice, 0, true),
          item("i2", "Fillet Burger", "Fresh lettuce & house mayo", 6.5, 1),
          item("i3", "Family Bucket", "10 pcs, 4 fries, 2 sides", 19.9, 2),
        ],
      },
      {
        id: "s2",
        menu_id: "demo",
        name: "Sides",
        sort_order: 1,
        items: [
          item("i4", "Peri Fries", "Dusted with peri-peri salt", 3.2, 0),
          item("i5", "Coleslaw", "Made fresh daily", 2.0, 1),
          item("i6", "Corn on the Cob", "Butter and smoked paprika", 2.8, 2),
        ],
      },
      {
        id: "s3",
        menu_id: "demo",
        name: "Drinks",
        sort_order: 2,
        items: [
          item("i7", "Fresh Lemonade", "Squeezed in the shop", 3.0, 0),
          item("i8", "Iced Tea", "Peach or lemon", 2.5, 1),
          item("i9", "Milkshake", "Vanilla, chocolate, strawberry", 4.5, 2),
        ],
      },
    ],
  };
}

export function DemoBoard({
  wingsPrice,
  templateId = "classic",
  accent = "#FF6B2C",
}: {
  wingsPrice?: number;
  templateId?: TemplateId;
  accent?: string;
}) {
  return (
    <ScaledFrame designWidth={1920} designHeight={1080}>
      <MenuBoard
        data={demoData(wingsPrice)}
        templateId={templateId}
        config={templateId === "bold" ? { accent, theme: "light" } : { accent }}
        orientation="landscape"
      />
    </ScaledFrame>
  );
}

/** A dark screen edge around whatever is showing. */
export function Device({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-[1.25rem] bg-ink p-2 shadow-[0_40px_80px_-30px_rgba(120,45,10,0.55),inset_0_0_0_1px_rgba(255,255,255,0.14)] sm:rounded-[2rem] sm:p-3.5 ${className}`}
    >
      <div className="overflow-hidden rounded-xl bg-white sm:rounded-[1.25rem]">{children}</div>
    </div>
  );
}
