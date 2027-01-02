import { useAuth } from "../context/AuthContext";
import { NavTabs } from "./ui";

/** Settings is several pages. These tabs join them up. */
export default function SettingsTabs() {
  const { canDesign } = useAuth();
  return (
    <NavTabs
      label="Settings"
      tabs={[
        { to: "/app/settings", label: "Business", end: true },
        { to: "/app/ordering", label: "Ordering and printers" },
        { to: "/app/billing", label: "Billing" },
        ...(canDesign ? [{ to: "/app/settings/integrations", label: "Integrations" }] : []),
      ]}
    />
  );
}
