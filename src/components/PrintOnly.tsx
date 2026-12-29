import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** Printed in place of the page, on whatever paper the printer uses. */
export default function PrintOnly({ children }: { children: ReactNode }) {
  return createPortal(
    <div className="print-only">
      <style>{"@media print { @page { size: auto; margin: 3mm } }"}</style>
      {children}
    </div>,
    document.body
  );
}
