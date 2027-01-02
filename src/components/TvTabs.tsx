import { useAuth } from "../context/AuthContext";
import { NavTabs } from "./ui";

/** Everything for the TVs on the wall: the screens, what rotates on them, and the files. */
export default function TvTabs() {
  const { canDesign } = useAuth();
  if (!canDesign) return null;
  return (
    <NavTabs
      label="TV screens"
      tabs={[
        { to: "/app/screens", label: "Screens" },
        { to: "/app/playlists", label: "Playlists" },
        { to: "/app/media", label: "Media" },
      ]}
    />
  );
}
