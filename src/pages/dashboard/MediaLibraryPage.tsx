import { useEffect, useRef, useState } from "react";
import { Film, ImagePlus, Link2, Loader2, Trash2 } from "lucide-react";
import TvTabs from "../../components/TvTabs";
import { usePaged } from "../../lib/paging";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { askConfirm, errorMessage, saved } from "../../lib/feedback";
import type { MediaAsset } from "../../lib/types";
import {
  deleteMediaUrls,
  getStorageUsage,
  uploadMenuMedia,
} from "../../lib/uploadMedia";
import BlurInput from "../../components/BlurInput";
import Toggle from "../../components/Toggle";
import { EmptyState, Notice, PageHeader, Pager, SearchBox, Skeletons } from "../../components/ui";

export default function MediaLibraryPage() {
  const { restaurant } = useAuth();
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usedMb, setUsedMb] = useState(0);
  const [limitMb, setLimitMb] = useState(100);
  const [query, setQuery] = useState("");
  const shown = assets.filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase()));
  const { rows, pager } = usePaged(shown, 12, query);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!restaurant) return;
    void load();
  }, [restaurant]);

  async function loadUsage() {
    const usage = await getStorageUsage(restaurant!.id);
    if (!usage) return;
    setUsedMb(Math.ceil(usage.used_bytes / 1024 / 1024));
    setLimitMb(usage.limit_mb);
  }

  async function load() {
    if (!restaurant) return;
    setLoading(true);
    const [{ data, error: err }] = await Promise.all([
      supabase
        .from("media_assets")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("created_at", { ascending: false }),
      loadUsage(),
    ]);
    if (err) setError(errorMessage(err));
    setAssets((data as MediaAsset[]) ?? []);
    setLoading(false);
  }

  async function onUpload(file: File) {
    if (!restaurant || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadMenuMedia(restaurant.id, file);
      const baseName = file.name.replace(/\.[^.]+$/, "") || "Untitled";
      const { data, error: err } = await supabase
        .from("media_assets")
        .insert({ restaurant_id: restaurant.id, name: baseName, ...uploaded })
        .select()
        .single();
      if (err) {
        // Without its row the file can't be seen or deleted, so don't keep it.
        await deleteMediaUrls(uploaded.url, uploaded.thumbnail_url);
        throw err;
      }
      setAssets((a) => [data as MediaAsset, ...a]);
      await loadUsage();
    } catch (e) {
      setError(errorMessage(e, "Upload failed"));
    } finally {
      setUploading(false);
    }
  }

  async function patchAsset(asset: MediaAsset, patch: Partial<MediaAsset>) {
    const show = (p: Partial<MediaAsset>) => setAssets((a) => a.map((x) => (x.id === asset.id ? { ...x, ...p } : x)));
    show(patch);
    await saved(supabase.from("media_assets").update(patch).eq("id", asset.id), () => show(asset));
  }

  async function removeAsset(asset: MediaAsset) {
    if (!(await askConfirm({ title: `Delete "${asset.name}"?`, body: "Playlists using it will lose that slide.", action: "Delete", danger: true }))) return;
    if (!(await saved(supabase.from("media_assets").delete().eq("id", asset.id)))) return;
    setAssets((a) => a.filter((x) => x.id !== asset.id));
    await deleteMediaUrls(asset.url, asset.thumbnail_url);
    await loadUsage();
  }

  return (
    <div>
      <PageHeader
        title="TV screens"
        subtitle="Photos, GIFs and short videos for promo slides in your playlists."
        actions={
          <button className="btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
            {uploading ? "Uploading…" : "Upload"}
          </button>
        }
      />
      <TvTabs />
      {!loading && (
        <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-smoke">
          <div
            role="meter"
            aria-label="Storage used"
            aria-valuemin={0}
            aria-valuemax={limitMb}
            aria-valuenow={usedMb}
            className="h-2 w-40 overflow-hidden rounded-full bg-mist"
          >
            <div
              className={`h-full rounded-full ${usedMb / limitMb > 0.9 ? "bg-alert" : "bg-brand"}`}
              style={{ width: `${Math.min(100, Math.max(2, (usedMb / limitMb) * 100))}%` }}
            />
          </div>
          <span>
            {usedMb} of {limitMb} MB used
          </span>
          <span>Videos up to 30 seconds, GIFs up to 15 MB</span>
        </div>
      )}
      {error && <Notice tone="red" className="mb-6">{error}</Notice>}

      <input
        ref={fileRef}
        type="file"
        accept="image/gif,video/mp4,video/webm,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void onUpload(f);
        }}
      />

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <Skeletons className="h-80" />
        </div>
      ) : assets.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Film}
            title="No media yet"
            hint="Upload a photo, GIF or short MP4, then add it to a playlist as a promo slide."
            action={
              <button className="btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
                <ImagePlus size={16} /> Upload your first file
              </button>
            }
          />
        </div>
      ) : (
        <>
        {assets.length > 6 && <SearchBox className="mb-4" label="Search media" value={query} onChange={setQuery} />}
        {!shown.length && <p className="py-10 text-center text-sm text-smoke">No file is called "{query.trim()}".</p>}
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((asset) => (
            <li key={asset.id} className="card overflow-hidden">
              <div className="relative aspect-video bg-ink">
                {asset.kind === "video" && !asset.thumbnail_url ? (
                  <div className="flex h-full items-center justify-center text-white/60">
                    <Film size={28} />
                  </div>
                ) : (
                  <img
                    src={(asset.kind === "video" && asset.thumbnail_url) || asset.url}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute bottom-2 left-2 rounded-md bg-ink/80 px-2 py-0.5 text-xs font-medium capitalize text-white">
                  {asset.kind}
                  {asset.duration_seconds != null && ` · ${Math.round(asset.duration_seconds)}s`}
                </span>
              </div>
              <div className="space-y-3 p-4">
                <div className="flex items-center gap-1">
                  <BlurInput
                    className="-ml-2 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 font-semibold outline-none hover:border-mist focus:border-brand"
                    aria-label="Name"
                    required
                    value={asset.name}
                    onSave={(name) => void patchAsset(asset, { name: name.trim() })}
                  />
                  <span className="shrink-0 text-xs text-smoke">
                    {Math.max(1, Math.round(asset.file_size_bytes / 1024))} KB
                  </span>
                  <button
                    className="icon-btn icon-btn-danger -mr-2"
                    aria-label={`Delete ${asset.name}`}
                    title="Delete"
                    onClick={() => void removeAsset(asset)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="relative">
                  <Link2 size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-smoke" />
                  <BlurInput
                    className="input pl-9"
                    aria-label="Link"
                    placeholder="Link, like your order page"
                    value={asset.link_url ?? ""}
                    onSave={(url) => void patchAsset(asset, { link_url: url.trim() || null })}
                  />
                </div>
                <Toggle
                  label="Show the link as a QR code"
                  checked={asset.show_qr}
                  onChange={(show_qr) => void patchAsset(asset, { show_qr })}
                />
              </div>
            </li>
          ))}
        </ul>
        <Pager {...pager} className="mt-4 px-0" />
        </>
      )}
    </div>
  );
}
