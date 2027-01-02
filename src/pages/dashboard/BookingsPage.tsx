import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Phone } from "lucide-react";
import { EmptyState, Notice, PageHeader, Tabs } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, toast } from "../../lib/feedback";
import { supabase } from "../../lib/supabase";

interface Booking {
  id: string;
  guest_name: string;
  guest_phone: string;
  event_date: string;
  place: string;
  guest_count: number;
  notes: string;
  status: "pending" | "accepted" | "declined";
}

type Filter = "pending" | "accepted" | "declined" | "all";

export default function BookingsPage() {
  const { restaurant } = useAuth();
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");

  const load = useCallback(async () => {
    if (!restaurant) return;
    const { data, error: err } = await supabase.rpc("list_booking_requests", { p_restaurant_id: restaurant.id });
    if (err) setError(errorMessage(err));
    else setRows((data as Booking[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  const visible = useMemo(() => {
    if (!rows) return [];
    if (filter === "all") return rows;
    return rows.filter((row) => row.status === filter);
  }, [rows, filter]);

  async function setStatus(id: string, status: "accepted" | "declined") {
    const { error: err } = await supabase.rpc("set_booking_status", { p_id: id, p_status: status });
    if (err) setError(errorMessage(err));
    else {
      toast(status === "accepted" ? "Accepted" : "Declined");
      await load();
    }
  }

  if (!restaurant) return null;
  const pending = rows?.filter((row) => row.status === "pending").length ?? 0;

  return (
    <div>
      <PageHeader
        title="Bookings"
        subtitle="Requests from the public page. Turn bookings on under Public page."
        actions={
          <Link to="/app/public" className="btn-secondary">
            Public page
          </Link>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {!rows ? (
        <p className="text-sm text-smoke">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No requests yet"
          hint="Turn bookings on under Public page. When a guest asks to book the cart, it shows up here."
        />
      ) : (
        <div className="space-y-4">
          <Tabs
            label="Booking status"
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: "pending", label: pending ? `Pending (${pending})` : "Pending" },
              { id: "accepted", label: "Accepted" },
              { id: "declined", label: "Declined" },
              { id: "all", label: "All" },
            ]}
          />
          {visible.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No bookings in this list" hint="Choose another status to see the rest." />
          ) : (
            <ul className="space-y-3">
              {visible.map((row) => (
                <li key={row.id} className="card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{row.guest_name}</p>
                      <p className="mt-1 text-sm text-smoke">
                        {row.event_date} · {row.place} · {row.guest_count} guests
                      </p>
                      <a className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-ink" href={`tel:${row.guest_phone}`}>
                        <Phone size={14} /> {row.guest_phone}
                      </a>
                      {row.notes && <p className="mt-2 text-sm">{row.notes}</p>}
                    </div>
                    <p className="text-sm font-medium capitalize">{row.status}</p>
                  </div>
                  {row.status === "pending" && (
                    <div className="mt-4 flex gap-2">
                      <button type="button" className="btn-primary" onClick={() => void setStatus(row.id, "accepted")}>
                        Accept
                      </button>
                      <button type="button" className="btn-secondary" onClick={() => void setStatus(row.id, "declined")}>
                        Decline
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
