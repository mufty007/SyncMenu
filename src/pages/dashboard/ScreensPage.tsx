import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ListVideo, MonitorPlay, MonitorX, Plus, Trash2 } from "lucide-react";
import MenuThumb, { MENU_WITH_SECTIONS, type MenuWithSections } from "../../components/MenuThumb";
import { EmptyState, Notice, PageHeader, Pill, Skeletons } from "../../components/ui";
import TvTabs from "../../components/TvTabs";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { usePlanLimits } from "../../lib/usePlanLimits";
import type { Playlist, Screen } from "../../lib/types";
import { askConfirm, saved } from "../../lib/feedback";
import { isScreenOnline, timeAgo } from "../../lib/format";

export default function ScreensPage() {
  const { restaurant } = useAuth();
  const [screens, setScreens] = useState<Screen[] | null>(null);
  const [menus, setMenus] = useState<MenuWithSections[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState("");
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase
      .from("screens")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .order("paired_at");
    setScreens((data as Screen[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
    const interval = setInterval(() => void load(), 20_000);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!restaurant) return;
    void Promise.all([
      supabase.from("menus").select(MENU_WITH_SECTIONS).eq("restaurant_id", restaurant.id).order("name"),
      supabase.from("playlists").select("*").eq("restaurant_id", restaurant.id).order("name"),
    ]).then(([{ data: m }, { data: p }]) => {
      setMenus((m as MenuWithSections[]) ?? []);
      setPlaylists((p as Playlist[]) ?? []);
    });
  }, [restaurant]);

  async function assign(screen: Screen, value: string) {
    const patch =
      value === ""
        ? { assigned_menu_id: null, assigned_playlist_id: null }
        : value.startsWith("menu:")
          ? { assigned_menu_id: value.slice(5), assigned_playlist_id: null }
          : { assigned_menu_id: null, assigned_playlist_id: value.slice(9) };
    setScreens((s) => s!.map((x) => (x.id === screen.id ? { ...x, ...patch } : x)));
    await saved(supabase.from("screens").update(patch).eq("id", screen.id), () => void load());
  }

  async function rename(screen: Screen, name: string) {
    setScreens((s) => s!.map((x) => (x.id === screen.id ? { ...x, name } : x)));
    await saved(supabase.from("screens").update({ name }).eq("id", screen.id), () => void load());
  }

  async function removeScreen(screen: Screen) {
    if (!(await askConfirm({ title: `Remove "${screen.name}"?`, body: "The TV stops showing your menu. You can pair it again later.", action: "Remove screen", danger: true }))) return;
    setScreens((s) => s!.filter((x) => x.id !== screen.id));
    await saved(supabase.from("screens").delete().eq("id", screen.id), () => void load());
  }

  function submitCode(e: FormEvent) {
    e.preventDefault();
    if (code.trim()) navigate(`/pair/${code.trim().toUpperCase()}`);
  }

  const playerUrl = `${window.location.origin}/play`;
  const { screens: screenLimit } = usePlanLimits();
  const atLimit = (screens?.length ?? 0) >= screenLimit;

  return (
    <div>
      <PageHeader
        title="TV screens"
        subtitle="Every TV, tablet or display running your menus."
        actions={
          <button className="btn-primary" onClick={() => setShowAdd((v) => !v)} disabled={atLimit} aria-expanded={showAdd}>
            <Plus size={16} /> Add screen
          </button>
        }
      />
      <TvTabs />
      {atLimit && (
        <Notice className="mb-6">
          {screenLimit === 0
            ? "TV boards need a restaurant plan and the TV add-on."
            : `This account can run up to ${screenLimit} screen${screenLimit === 1 ? "" : "s"}.`}{" "}
          <Link to="/app/billing" className="font-semibold text-ink underline underline-offset-2">
            See plans
          </Link>
        </Notice>
      )}

      {showAdd && !atLimit && (
        <div className="card mb-6 p-5 sm:p-6">
          <h2 className="text-base font-semibold">Pair a new screen</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-smoke marker:font-semibold marker:text-ink">
            <li>
              On the TV, tablet or display, open the browser and go to{" "}
              <code className="rounded bg-cloud px-1.5 py-0.5 font-medium text-ink">{playerUrl}</code>
            </li>
            <li>Scan the QR code it shows with your phone.</li>
            <li>Can't scan? Type the 6-letter code here.</li>
          </ol>
          <form onSubmit={submitCode} className="mt-4 flex max-w-xs gap-2">
            <input
              className="input font-mono uppercase tracking-widest"
              aria-label="Code on the screen"
              autoComplete="off"
              placeholder="ABC123"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button type="submit" className="btn-primary shrink-0">
              Pair
            </button>
          </form>
          <p className="mt-4 text-sm leading-relaxed text-smoke">
            For everyday use, a streaming stick in kiosk mode works best: true full screen, and it starts with the TV.{" "}
            <Link to="/app/setup-tv" className="font-medium text-rust underline underline-offset-2">
              TV setup guide
            </Link>
          </p>
        </div>
      )}

      {screens === null || !restaurant ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <Skeletons className="h-80" />
        </div>
      ) : screens.length === 0 ? (
        !showAdd && (
          <div className="card">
            <EmptyState
              icon={MonitorPlay}
              title="No screens yet"
              hint="Any TV or tablet with a browser works. Add one and you're live in minutes."
              action={
                <>
                  <button className="btn-primary" onClick={() => setShowAdd(true)}>
                    <Plus size={16} /> Add your first screen
                  </button>
                  <Link to="/app/setup-tv" className="btn-secondary">
                    TV setup guide
                  </Link>
                </>
              }
            />
          </div>
        )
      ) : (
        <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {screens.map((screen) => {
            const online = isScreenOnline(screen.last_seen_at);
            const menu = menus.find((m) => m.id === screen.assigned_menu_id);
            const playlist = playlists.find((p) => p.id === screen.assigned_playlist_id);
            const assignedValue = screen.assigned_menu_id
              ? `menu:${screen.assigned_menu_id}`
              : screen.assigned_playlist_id
                ? `playlist:${screen.assigned_playlist_id}`
                : "";
            return (
              <li key={screen.id} className="card overflow-hidden">
                <div className="relative border-b border-mist">
                  {menu ? (
                    <MenuThumb menu={menu} restaurant={restaurant} />
                  ) : (
                    <div className="flex aspect-video flex-col items-center justify-center gap-2 bg-ink text-sm font-medium text-white/75">
                      {playlist ? <ListVideo size={26} /> : <MonitorX size={26} />}
                      {playlist ? playlist.name : "Nothing on this screen"}
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <div className="flex items-center gap-2">
                    <input
                      className="-ml-2 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-base font-semibold outline-none hover:border-mist focus:border-brand"
                      aria-label="Screen name"
                      defaultValue={screen.name}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v && v !== screen.name) void rename(screen, v);
                      }}
                    />
                    <Pill tone={online ? "green" : "red"}>{online ? "Online" : "Offline"}</Pill>
                  </div>
                  <p className="mt-0.5 text-xs text-smoke">
                    <span className="capitalize">{screen.orientation}</span> · Last seen {timeAgo(screen.last_seen_at)}
                  </p>
                  <div className="mt-4 flex items-end gap-1">
                    <label className="min-w-0 flex-1 text-sm font-medium">
                      Showing
                      <select
                        className="input mt-1.5"
                        value={assignedValue}
                        onChange={(e) => void assign(screen, e.target.value)}
                      >
                        <option value="">Nothing</option>
                        {menus.length > 0 && (
                          <optgroup label="Menus">
                            {menus.map((m) => (
                              <option key={m.id} value={`menu:${m.id}`}>
                                {m.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {playlists.length > 0 && (
                          <optgroup label="Playlists">
                            {playlists.map((p) => (
                              <option key={p.id} value={`playlist:${p.id}`}>
                                {p.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>
                    <button
                      className="icon-btn icon-btn-danger"
                      onClick={() => void removeScreen(screen)}
                      aria-label={`Remove ${screen.name}`}
                      title="Remove screen"
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
