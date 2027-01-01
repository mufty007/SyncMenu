import { useCallback, useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { EmptyState, Notice, PageHeader } from "../../components/ui";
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

export default function BookingsPage() {
  const { restaurant } = useAuth();
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
    const { data, error: err } = await supabase.rpc("list_booking_requests", { p_restaurant_id: restaurant.id });
    if (err) setError(errorMessage(err));
    else setRows((data as Booking[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(id: string, status: "accepted" | "declined") {
    const { error: err } = await supabase.rpc("set_booking_status", { p_id: id, p_status: status });
    if (err) setError(errorMessage(err));
    else {
      toast(status === "accepted" ? "Accepted" : "Declined");
      await load();
    }
  }

  if (!restaurant) return null;
  return (
    <div>
      <PageHeader
        title="Bookings"
        subtitle="Requests from the public page. Turn bookings on under Public page."
      />
      {error && <Notice tone="red">{error}</Notice>}
      {!rows ? (
        <p className="text-sm text-smoke">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No requests yet" hint="When a guest asks to book the cart, it shows up here." />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{row.guest_name}</p>
                  <p className="mt-1 text-sm text-smoke">
                    {row.event_date} · {row.place} · {row.guest_count} guests
                  </p>
                  <p className="mt-1 text-sm text-smoke">{row.guest_phone}</p>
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
  );
}
