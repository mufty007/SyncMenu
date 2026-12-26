import { useEffect, useRef, useState } from "react";
import { Film, ImagePlus, Link2, Loader2, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { trialDaysLeft } from "../../lib/format";
import type { MediaAsset } from "../../lib/types";
import {
  deleteMediaUrls,
  getStorageUsedBytes,
  storageLimitMb,
  uploadMenuMedia,
} from "../../lib/uploadMedia";
import Toggle from "../../components/Toggle";
import { EmptyState, Notice, PageHeader, Skeletons } from "../../components/ui";

export default function MediaLibraryPage() {
  const { restaurant } = useAuth();
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usedMb, setUsedMb] = useState(0);
  const [limitMb, setLimitMb] = useState(100);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!restaurant) return;
    void load();
  }, [restaurant]);

  async function load() {
    if (!restaurant) return;
    setLoading(true);
    const [{ data }, subRes] = await Promise.all([
      supabase
        .from("media_assets")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("subscriptions")
        .select("status, plan_id")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle(),
    ]);
    setAssets((data as MediaAsset[]) ?? []);
    const used = await getStorageUsedBytes(restaurant.id);
    setUsedMb(Math.round(used / 1024 / 1024));
    const subscribed =
      subRes.data?.status === "active" || subRes.data?.status === "trialing";
    const onTrial = trialDaysLeft(restaurant.trial_ends_at) > 0 && !subscribed;
    setLimitMb(storageLimitMb(subRes.data?.plan_id, onTrial));
    setLoading(false);
  }

  async function onUpload(file: File) {
    if (!restaurant || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const subRes = await supabase
        .from("subscriptions")
        .select("status, plan_id")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle();
      const subscribed =
        subRes.data?.status === "active" || subRes.data?.status === "trialing";
      const onTrial = trialDaysLeft(restaurant.trial_ends_at) > 0 && !subscribed;
      const uploaded = await uploadMenuMedia(
        restaurant.id,
        file,
        subRes.data?.plan_id,
        onTrial
      );
      const baseName = file.name.replace(/\.[^.]+$/, "") || "Untitled";
      const { data, error: err } = await supabase
        .from("media_assets")
        .insert({
          restaurant_id: restaurant.id,
          name: baseName,
          kind: uploaded.kind,
          url: uploaded.url,
          mime_type: uploaded.mime_type,
          file_size_bytes: uploaded.file_size_bytes,
          duration_seconds: uploaded.duration_seconds,
          thumbnail_url: uploaded.thumbnail_url,
        })
        .select()
        .single();
      if (err) throw new Error(err.message);
      setAssets((a) => [data as MediaAsset, ...a]);
      const used = await getStorageUsedBytes(restaurant.id);
      setUsedMb(Math.round(used / 1024 / 1024));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function patchAsset(id: string, patch: Partial<MediaAsset>) {
    setAssets((a) => a.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    await supabase.from("media_assets").update(patch).eq("id", id);
  }

  async function removeAsset(asset: MediaAsset) {
    if (!confirm(`Delete "${asset.name}"? Playlists using it will lose that slide.`)) return;
    await deleteMediaUrls(asset.url, asset.thumbnail_url);
    await supabase.from("media_assets").delete().eq("id", asset.id);
    setAssets((a) => a.filter((x) => x.id !== asset.id));
    if (restaurant) {
      const used = await getStorageUsedBytes(restaurant.id);
      setUsedMb(Math.round(used / 1024 / 1024));
    }
  }

  return (
    <div>
      <PageHeader
        title="Media"
        subtitle="Photos, GIFs and short videos for promo slides in your playlists."
        actions={
          <button className="btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
            {uploading ? "Uploading…" : "Upload"}
          </button>
        }
      />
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
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {assets.map((asset) => (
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
                  <input
                    className="-ml-2 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 font-semibold outline-none hover:border-mist focus:border-brand"
                    aria-label="Name"
                    value={asset.name}
                    onChange={(e) => patchAsset(asset.id, { name: e.target.value })}
                    onBlur={(e) => void patchAsset(asset.id, { name: e.target.value.trim() || "Untitled" })}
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
                  <input
                    className="input pl-9"
                    aria-label="Link"
                    placeholder="Link, like your order page"
                    value={asset.link_url ?? ""}
                    onChange={(e) => patchAsset(asset.id, { link_url: e.target.value || null })}
                  />
                </div>
                <Toggle
                  label="Show the link as a QR code"
                  checked={asset.show_qr}
                  onChange={(show_qr) => void patchAsset(asset.id, { show_qr })}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
