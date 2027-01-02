import type { ReactNode } from "react";
import { IonContent, IonPage } from "@ionic/react";

/** Full-height Ionic page used by pairing, lock, till, and kitchen screens. */
export default function PosPage({
  children,
  scroll = false,
  className,
}: {
  children: ReactNode;
  scroll?: boolean;
  className?: string;
}) {
  return (
    <IonPage className={className}>
      <IonContent scrollY={scroll} fullscreen>
        <div className="pos-fill">{children}</div>
      </IonContent>
    </IonPage>
  );
}
