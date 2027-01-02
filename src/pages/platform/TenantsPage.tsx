import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building2 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Pager, SearchBox } from "../../components/ui";
import { EmptyState, PageHeader, StatusBadge } from "./ui";

interface TenantRow {
  id: string;
  name: string;
  status: string;
  trial_ends_at: string;
  created_at: string;
  owner_email: string;
  studio_name?: string | null;
  managed_by_studio_id?: string | null;
  plan_id: string | null;
  subscription_status: string | null;
  screen_count: number;
  menu_count: number;
}

export default function TenantsPage() {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [rows, setRows] = useState<TenantRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);

  // debounce so we don't hit the DB on every keystroke
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    void (async () => {
      const { data } = await supabase.rpc("admin_list_tenants", {
        p_search: debounced || null,
        p_limit: 25,
        p_offset: page * 25,
      });
      if (!current) return;
      const result = data as { total: number; rows: TenantRow[] };
      setTotal(result?.total ?? 0);
      setRows(result?.rows ?? []);
      setLoading(false);
    })();
    return () => {
      current = false;
    };
  }, [debounced, page]);

  function planLabel(r: TenantRow) {
    if (r.plan_id) return r.plan_id;
    return "trial";
  }

  return (
    <div>
      <PageHeader
        title="Restaurants"
        subtitle={`${total} restaurant${total === 1 ? "" : "s"} on the platform.`}
      />

      <SearchBox className="sm:max-w-md" label="Search by name or email" value={search} onChange={setSearch} />

      <div className="card mt-4 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-mist bg-cloud/50 text-xs text-smoke">
              <tr>
                <th className="px-4 py-3 font-medium">Restaurant</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Screens</th>
                <th className="px-4 py-3 text-right font-medium">Menus</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-mist last:border-0">
                    <td colSpan={6} className="px-4 py-3">
                      <div className="h-5 w-full animate-pulse rounded bg-mist/60" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={Building2}
                      title={debounced ? "No matches" : "No restaurants yet"}
                      hint={
                        debounced
                          ? "Try a different name or email."
                          : "Restaurants appear here as owners sign up."
                      }
                    />
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-mist transition-colors last:border-0 hover:bg-cloud/40"
                  >
                    <td className="px-4 py-3">
                      <Link
                        to={`/platform/tenants/${r.id}`}
                        className="font-medium text-ink hover:underline"
                      >
                        {r.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-smoke">
                      {r.owner_email || "—"}
                      {r.studio_name &&
                        (r.managed_by_studio_id ? (
                          <Link
                            to={`/platform/studios/${r.managed_by_studio_id}`}
                            className="mt-0.5 block text-xs text-brand hover:text-ember"
                          >
                            {r.studio_name}
                          </Link>
                        ) : (
                          <span className="mt-0.5 block text-xs text-smoke/80">{r.studio_name}</span>
                        ))}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-mist/60 px-2.5 py-1 text-xs font-medium capitalize text-smoke">
                        {planLabel(r)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.screen_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.menu_count}</td>
                  </tr>
                ))
              )}
            </tbody>
        </table>
        </div>
        <Pager page={page} size={25} total={total} onPage={setPage} className="border-t border-mist" />
      </div>
    </div>
  );
}
