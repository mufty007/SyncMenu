import { useEffect, type ReactNode } from "react";
import { IonApp, setupIonicReact } from "@ionic/react";
import "@ionic/react/css/core.css";
import "@ionic/react/css/structure.css";
import "./pos.css";

setupIonicReact({ mode: "md", rippleEffect: false });

/** Wraps the till and kitchen in Ionic so those screens run as a POS app. */
export default function PosShell({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.classList.add("pos-shell");
    return () => document.documentElement.classList.remove("pos-shell");
  }, []);

  return <IonApp className="pos-app">{children}</IonApp>;
}
