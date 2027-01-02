import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Mail, MessageSquare, Phone } from "lucide-react";
import { EmptyState, Notice, PageHeader, Pager, SearchBox, Skeletons, Tabs } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, toast } from "../../lib/feedback";
import { wallClock } from "../../lib/openHours";
import { usePaged } from "../../lib/paging";
import { supabase } from "../../lib/supabase";
import { formatDay } from "../../lib/timezone";

interface Booking {
  id: string;
  guest_name: string;
  guest_phone: string;
  guest_email: string | null;
  event_date: string;
  event_time: string | null;
  reply: string;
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
  const [query, setQuery] = useState("");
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

  const found = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (rows ?? []).filter((r) => !needle || [r.guest_name, r.place, r.guest_phone, r.guest_email ?? "", r.event_date].some((t) => t.toLowerCase().includes(needle)));
  }, [rows, query]);
  const visible = filter === "all" ? found : found.filter((r) => r.status === filter);
  const { rows: shown, pager } = usePaged(visible, 10, `${filter}|${query}`);

  if (!restaurant) return null;
  const count = (status: Filter) => found.filter((r) => r.status === status).length;

  return (
    <div>
      <PageHeader
        title="Bookings"
        subtitle="Event requests from your public page. We email you when one comes in."
        actions={
          <Link to="/app/public" className="btn-secondary">
            Public page
          </Link>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {!rows ? (
        <Skeletons count={1} className="h-72" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No requests yet"
          hint="Turn on event bookings under Public page. When a guest asks for a date, it shows up here."
        />
      ) : (
        <div className="space-y-4">
          <Tabs
            label="Booking status"
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: "pending", label: "Pending", count: count("pending") },
              { id: "accepted", label: "Accepted", count: count("accepted") },
              { id: "declined", label: "Declined", count: count("declined") },
              { id: "all", label: "All" },
            ]}
          />
          {rows.length > 5 && <SearchBox label="Search name, place or date" value={query} onChange={setQuery} />}
          {visible.length === 0 ? (
            <EmptyState icon={CalendarDays} title={query ? "No matching bookings" : "No bookings in this list"} hint="Choose another status to see the rest." />
          ) : (
            <ul className="grid items-start gap-4 xl:grid-cols-2">
              {shown.map((row) => (
                <BookingCard key={row.id} row={row} onChange={load} />
              ))}
            </ul>
          )}
          <Pager {...pager} className="px-0" />
        </div>
      )}
    </div>
  );
}

function BookingCard({ row, onChange }: { row: Booking; onChange: () => Promise<void> }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  async function answer(status: "accepted" | "declined") {
    setBusy(true);
    const { error } = await supabase.rpc("set_booking_status", { p_id: row.id, p_status: status, p_reply: reply });
    if (error) {
      toast(errorMessage(error), true);
      setBusy(false);
      return;
    }
    const word = status === "accepted" ? "Accepted" : "Declined";
    if (row.guest_email) {
      const sent = await supabase.functions.invoke("booking-email", { body: { booking_id: row.id, kind: "reply" } });
      if ((sent.data as { sent?: boolean } | null)?.sent) toast(`${word}. We emailed ${row.guest_name}.`);
      else toast(`${word}, but the email didn't go out. Call or text ${row.guest_name}.`, true);
    } else toast(`${word}. Call or text ${row.guest_name} to tell them.`);
    await onChange();
    setBusy(false);
  }

  const number = row.guest_phone.replace(/[^+\d]/g, "");
  return (
    <li className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold tracking-[-0.02em]">
            {formatDay(row.event_date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
            {row.event_time && `, ${wallClock(row.event_time.slice(0, 5))}`}
          </p>
          <p className="mt-1 text-sm">{row.place} · {row.guest_count} guests</p>
          <p className="mt-1 text-sm text-smoke">{row.guest_name}</p>
        </div>
        {row.status !== "pending" && <p className={`text-sm font-semibold capitalize ${row.status === "accepted" ? "text-[#0f7a4a]" : "text-smoke"}`}>{row.status}</p>}
      </div>
      {row.notes && <p className="mt-3 whitespace-pre-line rounded-2xl bg-cloud px-4 py-3 text-sm">{row.notes}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <a className="btn-secondary min-h-11" href={`tel:${number}`}><Phone size={15} /> {row.guest_phone}</a>
        <a className="btn-secondary min-h-11" href={`sms:${number}`}><MessageSquare size={15} /> Text</a>
        {row.guest_email && <a className="btn-secondary min-h-11" href={`mailto:${row.guest_email}`}><Mail size={15} /> Email</a>}
      </div>
      {row.reply && <p className="mt-3 text-sm text-smoke">You said: {row.reply}</p>}
      {row.status === "pending" && (
        <div className="mt-5 border-t border-mist pt-4">
          {row.guest_email && (
            <label className="block text-sm font-medium">
              Message with your answer <span className="font-normal text-smoke">(optional)</span>
              <textarea className="input mt-1.5 min-h-16" maxLength={500} placeholder="We'll set up by 5. The deposit is $100." value={reply} onChange={(e) => setReply(e.target.value)} />
            </label>
          )}
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-primary min-h-11" disabled={busy} onClick={() => void answer("accepted")}>Accept</button>
            <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={() => void answer("declined")}>Decline</button>
          </div>
        </div>
      )}
    </li>
  );
}
