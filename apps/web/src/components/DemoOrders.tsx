import { Link, useRouterState } from "@tanstack/react-router";
import { hc } from "hono/client";
import type { InferResponseType } from "hono/client";
import { useEffect, useState } from "react";

import type { AppType } from "../../../server/src/index";
import { MOVE_PACKAGES, isPackageKey } from "../lib/bundles";
import type { PackageKey } from "../lib/bundles";

const { api } = hc<AppType>(
  import.meta.env.VITE_SERVER_URL || "http://localhost:3000",
  {
    headers: () => {
      let token = localStorage.getItem("arkbins.demo.session");
      if (!token) {
        token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
          v.toString(16).padStart(2, "0")
        ).join("");
        localStorage.setItem("arkbins.demo.session", token);
      }
      return { Authorization: `Bearer ${token}` };
    },
  }
);
type Orders = InferResponseType<typeof api.orders.$get, 200>;
export function DemoOrders() {
  const search = useRouterState({ select: (s) => s.location.search });
  const initial = "package" in search ? search.package : null;
  const [pkg, setPkg] = useState<PackageKey>(
    isPackageKey(initial) ? initial : "mini"
  );
  const [customer, setCustomer] = useState<"Alex" | "Sam">("Alex");
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [date, setDate] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [profiles, setProfiles] =
    useState<InferResponseType<typeof api.customers.$get, 200>>();
  const [orders, setOrders] = useState<Orders>([]);
  const [available, setAvailable] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setAvailable(undefined);
    if (date) {
      Promise.all([
        api.orders.$get(),
        api.customers.$get(),
        api.availability[":date"].$get({ param: { date } }),
      ])
        .then(async ([list, people, stock]) => {
          if (!list.ok || !people.ok || stock.status !== 200) {
            throw new Error("Demo API unavailable");
          }
          const profilesData = await people.json();
          const rows = await list.json();
          const counts = await stock.json();
          if (current) {
            setProfiles(profilesData);
            setOrders(rows);
            setAvailable(counts.available);
          }
        })
        .catch(() => {
          if (current) {
            setError("Could not load demo availability. Try refreshing.");
          }
        });
    }
    return () => {
      current = false;
    };
  }, [date, version]);
  async function change(action?: "advance" | "cancel", id = "") {
    setBusy(true);
    setError("");
    try {
      const response = action
        ? await api.orders[":id"].$patch({ param: { id }, json: { action } })
        : await api.orders.$post({
            json: { start: date, customer, package: pkg },
          });
      if (!response.ok) {
        setError("Could not save. Check the dates and available bins.");
      }
    } catch {
      setError("Connection interrupted. Refresh to check your order.");
    } finally {
      setVersion((v) => v + 1);
      setBusy(false);
    }
  }
  return (
    <section className="demo-orders">
      <Link to="/">← ArkBins</Link>
      <h1>Try a demo rental</h1>
      <p>
        Sample customers only. This browser has its own demo bins. No charges,
        messages or deliveries.
      </p>
      <label>
        Sample customer
        <select
          value={customer}
          onChange={(e) =>
            setCustomer(e.target.value === "Sam" ? "Sam" : "Alex")
          }
        >
          <option>Alex</option>
          <option>Sam</option>
        </select>
      </label>
      {profiles && (
        <small>
          {profiles[customer].address}, {profiles[customer].city}, AR ·{" "}
          {profiles[customer].email}
        </small>
      )}
      <label>
        Package
        <select
          value={pkg}
          onChange={(e) => {
            if (isPackageKey(e.target.value)) {
              setPkg(e.target.value);
            }
          }}
        >
          {Object.values(MOVE_PACKAGES).map((p) => (
            <option key={p.key} value={p.key}>
              {p.name} · {p.bins} bins
            </option>
          ))}
        </select>
      </label>
      <label>
        Delivery date
        <input
          type="date"
          min={today}
          value={date}
          onChange={(e) => {
            setError("");
            setDate(e.target.value);
          }}
        />
      </label>
      <p aria-live="polite">{available ?? "—"} bins available for two weeks</p>
      <button
        type="button"
        className="btn btn-primary"
        disabled={
          busy || available === undefined || available < MOVE_PACKAGES[pkg].bins
        }
        onClick={() => change()}
      >
        Book demo rental
      </button>
      {error && <p role="alert">{error}</p>}
      <h2>Track demo orders</h2>
      {orders.map((o) => (
        <article key={o.id}>
          <strong>
            {o.customer} · {o.bins} bins · {o.status}
          </strong>
          <div>
            {o.details.city} · {o.details.email}
          </div>
          <p>
            {o.start} to {o.end}
          </p>
          {o.status !== "Cancelled" && o.status !== "Returned" && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-primary"
              onClick={() => change("advance", o.id)}
            >
              {
                {
                  Booked: "Mark loaded",
                  Loaded: "Mark delivered",
                  Delivered: "Mark returned",
                }[o.status]
              }
            </button>
          )}
          {o.status === "Booked" && (
            <button
              type="button"
              className="btn"
              style={{ marginLeft: 8 }}
              disabled={busy}
              onClick={() => change("cancel", o.id)}
            >
              Cancel rental
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
