import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, ListVideo, Plus } from "lucide-react";
import { EmptyState, PageHeader, Pager, SearchBox, Skeletons } from "../../components/ui";
import TvTabs from "../../components/TvTabs";
import { usePaged } from "../../lib/paging";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import type { Playlist } from "../../lib/types";

type PlaylistWithCount = Playlist & { playlist_slides: { count: number }[] };

export default function PlaylistsPage() {
  const { restaurant } = useAuth();
  const [playlists, setPlaylists] = useState<PlaylistWithCount[] | null>(null);
  const [query, setQuery] = useState("");
  const shown = (playlists ?? []).filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const { rows, pager } = usePaged(shown, 20, query);
  const navigate = useNavigate();

  useEffect(() => {
    if (!restaurant) return;
    supabase
      .from("playlists")
      .select("*, playlist_slides(count)")
      .eq("restaurant_id", restaurant.id)
      .order("created_at")
      .then(({ data }) => setPlaylists((data as PlaylistWithCount[]) ?? []));
  }, [restaurant]);

  async function createPlaylist() {
    if (!restaurant) return;
    const { data } = await supabase
      .from("playlists")
      .insert({ restaurant_id: restaurant.id, name: "New playlist" })
      .select()
      .single();
    if (data) navigate(`/app/playlists/${data.id}`);
  }

  return (
    <div>
      <PageHeader
        title="TV screens"
        subtitle="Rotate several menus and promos on one screen."
        actions={
          <button className="btn-primary" onClick={() => void createPlaylist()}>
            <Plus size={16} /> New playlist
          </button>
        }
      />
      <TvTabs />
      {playlists === null ? (
        <div className="space-y-3">
          <Skeletons className="h-18" />
        </div>
      ) : playlists.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={ListVideo}
            title="No playlists yet"
            hint="Combine menus and promos into a rotating slideshow: breakfast, lunch specials and drinks, all on one TV."
            action={
              <button className="btn-primary" onClick={() => void createPlaylist()}>
                <Plus size={16} /> Create a playlist
              </button>
            }
          />
        </div>
      ) : (
        <>
        {playlists.length > 6 && <SearchBox className="mb-4" label="Search playlists" value={query} onChange={setQuery} />}
        {!shown.length && <p className="py-10 text-center text-sm text-smoke">No playlist is called "{query.trim()}".</p>}
        <ul className="card divide-y divide-mist overflow-hidden">
          {rows.map((p) => {
            const slides = p.playlist_slides?.[0]?.count ?? 0;
            return (
              <li key={p.id}>
                <Link
                  to={`/app/playlists/${p.id}`}
                  className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-cloud sm:px-5"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-ember">
                    <ListVideo size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block text-xs text-smoke">
                      {slides === 0 ? "No slides yet" : `${slides} slide${slides === 1 ? "" : "s"}`}
                    </span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-smoke" />
                </Link>
              </li>
            );
          })}
        </ul>
        <Pager {...pager} className="px-0" />
        </>
      )}
    </div>
  );
}
