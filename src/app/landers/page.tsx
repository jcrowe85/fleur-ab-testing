/**
 * Landing pages: what readers do on one page, top to bottom.
 *
 * Not an experiment view. Nothing here was randomised, so there is no lift and
 * no p-value. The questions it answers are: how far down the page readers get,
 * where they stop, what they click, what they ask, which ad sends readers who
 * keep going, and how much of that turns into carts and orders.
 *
 * The data comes from assets/lp-track.js on the theme via /api/lp/collect,
 * plus orders the hourly sync attributes through the lander's cart attribute.
 */

import { ViewTabs } from "../ViewTabs";
import { LANDERS } from "@/lib/landers";
import {
  getLanderReport,
  MIN_VISITORS,
  parseFilters,
  RANGES,
  TZ,
  type Callout,
  type LanderReport,
  type SegmentRow,
  type TargetRow,
} from "@/lib/lander-report";

export const dynamic = "force-dynamic";

const num = (v: number) => v.toLocaleString("en-US");
const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
const rate = (x: number, d: number) => (d > 0 ? x / d : 0);
const money = (v: number) =>
  v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const money2 = (v: number) =>
  v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const dur = (ms: number | null) => {
  if (ms === null) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};

const FILL = "rgba(42,120,214,0.16)";
const FILL_WARM = "rgba(129,34,33,0.14)";
const FILL_BAD = "rgba(214,72,42,0.18)";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-black/10 dark:border-white/15 p-4">
      <div className="text-xs uppercase tracking-wide opacity-60">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub ? <div className="mt-0.5 text-xs opacity-60">{sub}</div> : null}
    </div>
  );
}

/** A number with a bar behind it, scaled against its column's leader. */
function Bar({
  value,
  max,
  display,
  tint = FILL,
  align = "right",
}: {
  value: number;
  max: number;
  display: string;
  tint?: string;
  align?: "left" | "right";
}) {
  const w = max > 0 ? Math.max(value > 0 ? 1.5 : 0, (value / max) * 100) : 0;
  return (
    <td className={`relative py-2 px-3 tabular-nums ${align === "right" ? "text-right" : "text-left"}`}>
      <span
        aria-hidden
        className={`absolute inset-y-1 rounded ${align === "right" ? "right-1" : "left-1"}`}
        style={{ width: `calc(${w}% - 0.5rem)`, backgroundColor: tint }}
      />
      <span className="relative">{display}</span>
    </td>
  );
}

function H2({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-3">
      <h2 className="text-base font-semibold">{children}</h2>
      {sub ? <p className="mt-0.5 text-xs opacity-60 max-w-3xl leading-relaxed">{sub}</p> : null}
    </div>
  );
}

function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return (
    <th className={`py-2 px-3 font-medium text-xs uppercase tracking-wide opacity-70 ${right ? "text-right" : "text-left"}`}>
      {children}
    </th>
  );
}

function href(base: Record<string, string | null | undefined>, patch: Record<string, string | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return `/landers${s ? `?${s}` : ""}`;
}

function Chip({ on, to, children }: { on: boolean; to: string; children: React.ReactNode }) {
  return (
    <a
      href={to}
      aria-current={on ? "true" : undefined}
      className={`rounded-md border px-2.5 py-1 text-xs whitespace-nowrap ${
        on
          ? "border-black/40 dark:border-white/50 bg-black/5 dark:bg-white/10 font-medium"
          : "border-black/15 dark:border-white/20 opacity-70 hover:opacity-100"
      }`}
    >
      {children}
    </a>
  );
}

function CalloutCard({ c }: { c: Callout }) {
  const tone =
    c.tone === "good"
      ? "border-emerald-600/30 bg-emerald-500/5"
      : c.tone === "bad"
        ? "border-rose-600/30 bg-rose-500/5"
        : "border-black/10 dark:border-white/15";
  const dot =
    c.tone === "good" ? "bg-emerald-600" : c.tone === "bad" ? "bg-rose-600" : "bg-black/40 dark:bg-white/50";
  return (
    <div className={`rounded-lg border p-4 ${tone}`}>
      <div className="flex items-start gap-2">
        <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <div>
          <div className="text-sm font-medium">{c.title}</div>
          <p className="mt-1 text-xs opacity-70 leading-relaxed">{c.body}</p>
        </div>
      </div>
    </div>
  );
}

/* ── the funnel strip ─────────────────────────────────────────────────── */
function Funnel({ r }: { r: LanderReport }) {
  const t = r.totals;
  const steps = [
    { label: "Visitors", v: t.visitors, note: "saw the lander" },
    { label: "Reached an offer", v: t.reachedOffer, note: "offer or buy box on screen" },
    { label: "Clicked a CTA", v: t.cta, note: "any buy link or button" },
    { label: "Added to cart", v: t.atc, note: "on the lander or anywhere after it" },
    { label: "Checkout", v: t.checkout, note: "left for Shopify checkout" },
    { label: "Orders", v: t.orders, note: "from Shopify, via cart attribute" },
  ];
  const max = Math.max(1, t.visitors);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse min-w-[640px]">
        <thead>
          <tr className="border-b border-black/15 dark:border-white/20">
            <Th>Step</Th>
            <Th right>Visitors</Th>
            <Th right>Of all</Th>
            <Th right>Of previous</Th>
          </tr>
        </thead>
        <tbody>
          {steps.map((s, i) => {
            const prev = i > 0 ? steps[i - 1].v : null;
            const stepRate = prev ? rate(s.v, prev) : null;
            return (
              <tr key={s.label} className="border-b border-black/5 dark:border-white/10">
                <td className="py-2 pr-3">
                  <div>{s.label}</div>
                  <div className="text-[11px] opacity-50">{s.note}</div>
                </td>
                <Bar value={s.v} max={max} display={num(s.v)} tint={i >= 3 ? FILL_WARM : FILL} />
                <td className="py-2 px-3 text-right tabular-nums text-xs opacity-70">
                  {i === 0 ? "—" : pct(rate(s.v, t.visitors))}
                </td>
                <td
                  className={`py-2 px-3 text-right tabular-nums text-xs ${
                    stepRate !== null && stepRate < 0.3 ? "text-rose-700 dark:text-rose-400" : "opacity-70"
                  }`}
                >
                  {stepRate === null ? "—" : pct(stepRate)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* Not a step: since 2026-12-04 the lander's buy buttons add to the cart in
          place, so a buyer need never load another page. Kept as a side count. */}
      <p className="mt-2 text-[11px] opacity-50">
        {num(t.nextPage)} went on to another page on the site (the PDP or elsewhere). Not a funnel
        step: the buy buttons add to the cart on the lander itself.
      </p>
      {t.ordersUnmatched > 0 ? (
        <p className="mt-2 text-[11px] opacity-50">
          {num(t.ordersUnmatched)} of the orders carry the lander&apos;s cart attribute but no visitor
          event in this range (an earlier visit, or a blocked tracker). They count in the total and
          in revenue, and not in the by-ad or by-device rows.
        </p>
      ) : null}
    </div>
  );
}

/* ── sections ─────────────────────────────────────────────────────────── */
function Sections({ r }: { r: LanderReport }) {
  const rows = r.sections;
  const maxReach = Math.max(1, ...rows.map((s) => s.reached));
  const maxDwell = Math.max(1, ...rows.map((s) => s.medianMs ?? 0));
  const maxExit = Math.max(1, ...rows.map((s) => s.exits));
  const maxClicks = Math.max(1, ...rows.map((s) => s.clicks));
  const worstDrop = Math.max(0, ...rows.map((s) => s.dropFromPrev ?? 0));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse min-w-[900px]">
        <thead>
          <tr className="border-b border-black/15 dark:border-white/20">
            <Th>#</Th>
            <Th>Section</Th>
            <Th right>Reached</Th>
            <Th right>Lost since previous</Th>
            <Th right>Median time on screen</Th>
            <Th right>Left the page here</Th>
            <Th right>Interactions</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => (
            <tr key={s.key} className="border-b border-black/5 dark:border-white/10 align-top">
              <td className="py-2 pl-1 pr-2 text-xs opacity-50 tabular-nums">{s.unlisted ? "?" : i + 1}</td>
              <td className="py-2 pr-3">
                <div className="font-medium">
                  {s.label}
                  {s.offer ? (
                    <span className="ml-2 rounded bg-black/8 dark:bg-white/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                      offer
                    </span>
                  ) : null}
                  {s.unlisted ? (
                    <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                      not in landers.ts
                    </span>
                  ) : null}
                </div>
                {s.headline ? <div className="text-[11px] opacity-50 max-w-xs">{s.headline}</div> : null}
              </td>
              <Bar value={s.reached} max={maxReach} display={`${num(s.reached)} · ${pct(s.reachRate, 0)}`} />
              <td
                className={`py-2 px-3 text-right tabular-nums text-xs ${
                  s.dropFromPrev !== null && s.dropFromPrev === worstDrop && worstDrop >= 0.1
                    ? "font-semibold text-rose-700 dark:text-rose-400"
                    : s.dropFromPrev !== null && s.dropFromPrev >= 0.15
                      ? "text-rose-700 dark:text-rose-400"
                      : "opacity-70"
                }`}
              >
                {s.dropFromPrev === null ? "—" : `−${pct(s.dropFromPrev, 0)}`}
              </td>
              <Bar value={s.medianMs ?? 0} max={maxDwell} display={dur(s.medianMs)} tint={FILL_WARM} />
              <Bar value={s.exits} max={maxExit} display={num(s.exits)} tint={FILL_BAD} />
              <Bar value={s.clicks} max={maxClicks} display={num(s.clicks)} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Depth({ r }: { r: LanderReport }) {
  const marks = [25, 50, 75, 90, 100];
  const by = new Map(r.depth.map((d) => [d.mark, d.pageviews]));
  const pv = Math.max(1, r.totals.pageviews);
  return (
    <div className="grid grid-cols-5 gap-2">
      {marks.map((m) => {
        const v = by.get(m) ?? 0;
        return (
          <div key={m} className="rounded-lg border border-black/10 dark:border-white/15 p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-60">{m}% down</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{pct(rate(v, pv), 0)}</div>
            <div className="mt-2 h-1.5 rounded bg-black/5 dark:bg-white/10">
              <div className="h-1.5 rounded" style={{ width: `${rate(v, pv) * 100}%`, backgroundColor: "rgba(42,120,214,0.6)" }} />
            </div>
            <div className="mt-1 text-[11px] opacity-50 tabular-nums">{num(v)} views</div>
          </div>
        );
      })}
    </div>
  );
}

/* ── CTAs ─────────────────────────────────────────────────────────────── */
function Ctas({ r }: { r: LanderReport }) {
  if (!r.ctas.length) return <Empty>No CTA clicks yet.</Empty>;
  const label = (k: string | null) => r.sections.find((s) => s.key === k)?.label ?? k ?? "—";
  const max = Math.max(1, ...r.ctas.map((c) => c.visitors));
  return (
    <table className="w-full text-sm border-collapse">
      <thead>
        <tr className="border-b border-black/15 dark:border-white/20">
          <Th>CTA</Th>
          <Th>Section</Th>
          <Th right>Clickers</Th>
          <Th right>Clicks</Th>
          <Th right>Of readers there</Th>
        </tr>
      </thead>
      <tbody>
        {r.ctas.map((c) => (
          <tr key={`${c.section}-${c.target}`} className="border-b border-black/5 dark:border-white/10">
            <td className="py-2 pr-3 font-medium">{c.target ?? "—"}</td>
            <td className="py-2 px-3 text-xs opacity-70">{label(c.section)}</td>
            <Bar value={c.visitors} max={max} display={num(c.visitors)} />
            <td className="py-2 px-3 text-right tabular-nums text-xs opacity-70">{num(c.clicks)}</td>
            <td className="py-2 px-3 text-right tabular-nums">{c.ctr === null ? "—" : pct(c.ctr)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ── segments ─────────────────────────────────────────────────────────── */
function Segments({ rows, label, linkKey, r }: { rows: SegmentRow[]; label: string; linkKey: "src" | "device"; r: LanderReport }) {
  if (!rows.length) return <Empty>No visitors in range.</Empty>;
  const maxV = Math.max(1, ...rows.map((s) => s.visitors));
  const base = { range: r.filters.range, src: r.filters.src, device: r.filters.device };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse min-w-[900px]">
        <thead>
          <tr className="border-b border-black/15 dark:border-white/20">
            <Th>{label}</Th>
            <Th right>Visitors</Th>
            <Th right>Median engaged</Th>
            <Th right>Reached offer</Th>
            <Th right>Clicked CTA</Th>
            <Th right>Added to cart</Th>
            <Th right>Checkout</Th>
            <Th right>Orders</Th>
            <Th right>Rev / visitor</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const thin = s.visitors < MIN_VISITORS;
            return (
              <tr key={s.key} className="border-b border-black/5 dark:border-white/10">
                <td className="py-2 pr-3">
                  <a
                    href={href(base, { [linkKey]: s.key === "(none)" || s.key === "unknown" ? null : s.key })}
                    className="font-medium underline decoration-dotted underline-offset-2"
                  >
                    {s.key}
                  </a>
                  {thin ? <span className="ml-2 text-[10px] uppercase tracking-wide opacity-50">thin</span> : null}
                </td>
                <Bar value={s.visitors} max={maxV} display={num(s.visitors)} />
                <td className="py-2 px-3 text-right tabular-nums text-xs">{dur(s.medianEngagedMs)}</td>
                <td className="py-2 px-3 text-right tabular-nums">{pct(rate(s.reachedOffer, s.visitors), 0)}</td>
                <td className="py-2 px-3 text-right tabular-nums">{pct(rate(s.cta, s.visitors))}</td>
                <td className="py-2 px-3 text-right tabular-nums">{pct(rate(s.atc, s.visitors))}</td>
                <td className="py-2 px-3 text-right tabular-nums">{pct(rate(s.checkout, s.visitors))}</td>
                <td className="py-2 px-3 text-right tabular-nums">
                  {num(s.orders)}
                  <span className="ml-1 text-xs opacity-60">{pct(rate(s.orders, s.visitors), 2)}</span>
                </td>
                <td className="py-2 pl-3 text-right tabular-nums">{money2(rate(s.revenue, s.visitors))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ── interactions ─────────────────────────────────────────────────────── */
function TargetList({
  rows,
  r,
  empty,
  showAvg,
  limit = 12,
}: {
  rows: TargetRow[];
  r: LanderReport;
  empty: string;
  showAvg?: string;
  limit?: number;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const label = (k: string | null) => r.sections.find((s) => s.key === k)?.label ?? k ?? "—";
  const shown = rows.slice(0, limit);
  const max = Math.max(1, ...shown.map((x) => x.visitors));
  return (
    <table className="w-full text-sm border-collapse">
      <tbody>
        {shown.map((x) => (
          <tr key={`${x.event}-${x.section}-${x.target}`} className="border-b border-black/5 dark:border-white/10 align-top">
            <td className="py-1.5 pr-3">
              <div className="leading-snug">{x.target ?? "—"}</div>
              <div className="text-[11px] opacity-50">{label(x.section)}</div>
            </td>
            <Bar value={x.visitors} max={max} display={num(x.visitors)} />
            {showAvg ? (
              <td className="py-1.5 pl-2 text-right text-xs tabular-nums opacity-70 whitespace-nowrap">
                {x.avgValue === null ? "—" : `${Math.round(x.avgValue)}${showAvg}`}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-black/10 dark:border-white/15 p-4">
      <div className="mb-2">
        <div className="text-sm font-medium">{title}</div>
        {sub ? <div className="text-[11px] opacity-55 leading-snug">{sub}</div> : null}
      </div>
      {children}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-xs opacity-50 py-2">{children}</p>;
}

function Daily({ r }: { r: LanderReport }) {
  if (!r.daily.length) return <Empty>No days in range yet.</Empty>;
  const max = Math.max(1, ...r.daily.map((d) => d.visitors));
  return (
    <table className="w-full text-sm border-collapse">
      <thead>
        <tr className="border-b border-black/15 dark:border-white/20">
          <Th>Day ({TZ.split("/")[1].replace("_", " ")})</Th>
          <Th right>Visitors</Th>
          <Th right>CTA rate</Th>
          <Th right>ATC rate</Th>
          <Th right>Orders</Th>
        </tr>
      </thead>
      <tbody>
        {r.daily.map((d) => (
          <tr key={d.day} className="border-b border-black/5 dark:border-white/10">
            <td className="py-1.5 pr-3 tabular-nums">{d.day}</td>
            <Bar value={d.visitors} max={max} display={num(d.visitors)} />
            <td className="py-1.5 px-3 text-right tabular-nums">{pct(rate(d.cta, d.visitors))}</td>
            <td className="py-1.5 px-3 text-right tabular-nums">{pct(rate(d.atc, d.visitors))}</td>
            <td className="py-1.5 pl-3 text-right tabular-nums">{num(d.orders)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Vitals({ r }: { r: LanderReport }) {
  if (!r.vitals.length) return <Empty>No speed readings yet.</Empty>;
  const grade = (v: number | null, good: number, poor: number) =>
    v === null ? "opacity-50" : v <= good ? "text-emerald-700 dark:text-emerald-400" : v > poor ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400";
  return (
    <table className="w-full text-sm border-collapse">
      <thead>
        <tr className="border-b border-black/15 dark:border-white/20">
          <Th>Device</Th>
          <Th right>Views</Th>
          <Th right>LCP p75</Th>
          <Th right>CLS p75</Th>
          <Th right>INP p75</Th>
        </tr>
      </thead>
      <tbody>
        {r.vitals.map((v) => (
          <tr key={v.device} className="border-b border-black/5 dark:border-white/10">
            <td className="py-1.5 pr-3">{v.device}</td>
            <td className="py-1.5 px-3 text-right tabular-nums opacity-70">{num(v.n)}</td>
            <td className={`py-1.5 px-3 text-right tabular-nums ${grade(v.lcp, 2500, 4000)}`}>
              {v.lcp === null ? "—" : `${(v.lcp / 1000).toFixed(2)}s`}
            </td>
            <td className={`py-1.5 px-3 text-right tabular-nums ${grade(v.cls, 0.1, 0.25)}`}>
              {v.cls === null ? "—" : v.cls.toFixed(3)}
            </td>
            <td className={`py-1.5 pl-3 text-right tabular-nums ${grade(v.inp, 200, 500)}`}>
              {v.inp === null ? "—" : `${Math.round(v.inp)}ms`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function LandersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; range?: string; src?: string; device?: string }>;
}) {
  const sp = await searchParams;
  const lander = LANDERS.find((l) => l.key === sp.page) ?? LANDERS[0];
  const filters = parseFilters(sp);
  const r = await getLanderReport(lander.key, filters);

  if (!r) {
    return (
      <main className="mx-auto max-w-6xl p-6 sm:p-10">
        <ViewTabs active="landers" />
        <p className="mt-6 text-sm opacity-70">No lander is declared in src/lib/landers.ts.</p>
      </main>
    );
  }

  const t = r.totals;
  const base = { page: sp.page ?? null, range: filters.range, src: filters.src, device: filters.device };
  const by = (ev: string) => r.interactions.filter((i) => i.event === ev);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <main className="mx-auto max-w-[88rem] p-6 sm:p-10">
      <ViewTabs active="landers" />

      <header className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{r.lander.name}</h1>
          <p className="mt-1 text-sm opacity-60">
            <span className="font-mono">{r.lander.key}</span> ·{" "}
            <a href={r.lander.url} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2">
              open the page
            </a>{" "}
            · last event {r.lastEventAt ? fmt.format(r.lastEventAt) : "never"}
          </p>
        </div>
        {LANDERS.length > 1 ? (
          <nav className="flex flex-wrap gap-2">
            {LANDERS.map((l) => (
              <Chip key={l.key} on={l.key === r.lander.key} to={href({}, { page: l.key })}>
                {l.key}
              </Chip>
            ))}
          </nav>
        ) : null}
      </header>

      <section className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wide opacity-50 mr-1">Range</span>
          {RANGES.map((x) => (
            <Chip key={x.id} on={filters.range === x.id} to={href(base, { range: x.id })}>
              {x.label}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wide opacity-50 mr-1">Device</span>
          <Chip on={!filters.device} to={href(base, { device: null })}>All</Chip>
          {["mobile", "desktop", "tablet"].map((d) => (
            <Chip key={d} on={filters.device === d} to={href(base, { device: d })}>
              {d}
            </Chip>
          ))}
        </div>
        {r.sources.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wide opacity-50 mr-1">Ad</span>
            <Chip on={!filters.src} to={href(base, { src: null })}>All</Chip>
            {r.sources.slice(0, 10).map((s) => (
              <Chip key={s} on={filters.src === s} to={href(base, { src: s === "(none)" ? null : s })}>
                {s}
              </Chip>
            ))}
          </div>
        ) : null}
      </section>

      {t.visitors === 0 ? (
        <p className="mt-6 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <strong>No visitors recorded in this range.</strong> If the page has traffic, check that
          the theme renders <code>window.__lp</code> on it (snippets/rc-surface.liquid has a key for
          its template), that <code>assets/lp-track.js</code> loads, and that the storefront origin is in{" "}
          <code>ALLOWED_EVENT_ORIGINS</code>. Rejected batches are logged as{" "}
          <code>[lp/collect]</code> in the function logs.
        </p>
      ) : null}

      <section className="mt-6 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Stat label="Visitors" value={num(t.visitors)} sub={`${num(t.pageviews)} page views`} />
        <Stat label="Median engaged" value={dur(t.medianEngagedMs)} sub="tab visible, per page view" />
        <Stat label="Median depth" value={t.medianDepth === null ? "—" : `${Math.round(t.medianDepth)}%`} sub="of page height scrolled" />
        <Stat label="Reached offer" value={pct(rate(t.reachedOffer, t.visitors), 0)} sub={`${num(t.reachedOffer)} visitors`} />
        <Stat label="Clicked a CTA" value={pct(rate(t.cta, t.visitors))} sub={`${num(t.cta)} visitors`} />
        <Stat
          label="Orders"
          value={num(t.orders)}
          sub={`${money(t.revenue)} · ${money2(rate(t.revenue, t.visitors))}/visitor`}
        />
      </section>

      {r.callouts.length ? (
        <section className="mt-8">
          <H2 sub="Computed from the tables below. Each one has a minimum sample behind it and stays quiet until it's met.">
            What&apos;s working, what isn&apos;t
          </H2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {r.callouts.map((c, i) => (
              <CalloutCard key={i} c={c} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <H2 sub="Per visitor. The buy buttons add to the cart on the lander; the tracker also follows a visitor around the site for 7 days.">
            Funnel
          </H2>
          <Funnel r={r} />
        </div>
        <div>
          <H2 sub="Share of page views that scrolled at least this far.">Scroll depth</H2>
          <Depth r={r} />
          <div className="mt-6">
            <H2 sub="Clickers over visitors who reached the section the CTA sits in.">Calls to action</H2>
            <Ctas r={r} />
          </div>
        </div>
      </section>

      <section className="mt-10">
        <H2
          sub={
            <>
              Top to bottom in page order. <strong>Reached</strong>: visitors who had the section on
              screen. <strong>Lost since previous</strong>: the share of the section above&apos;s readers
              who never got here; the worst one is in bold. <strong>Time on screen</strong> counts only
              while the tab is visible. <strong>Left the page here</strong>: the last section on screen
              when they closed or switched away.
            </>
          }
        >
          Section by section
        </H2>
        <Sections r={r} />
      </section>

      <section className="mt-10">
        <H2 sub="Which ad brought them, by utm_content. Same page for all, so differences here are the ad's promise meeting the page. 'thin' rows have under 100 visitors.">
          By ad
        </H2>
        <Segments rows={r.bySource} label="Ad (utm_content)" linkKey="src" r={r} />
      </section>

      <section className="mt-10">
        <H2>By device</H2>
        <Segments rows={r.byDevice} label="Device" linkKey="device" r={r} />
      </section>

      <section className="mt-10">
        <H2 sub="Unique visitors per item. The questions people open are the objections the page hasn't answered yet.">
          What readers engage with
        </H2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel title="FAQ questions opened">
            <TargetList rows={by("faq_open")} r={r} empty="No FAQ opens yet." />
          </Panel>
          <Panel title="Expanded and tabs" sub="Ingredients, gift months, lab notes, the timeline tabs">
            <TargetList rows={[...by("expand"), ...by("tab_view")].sort((a, b) => b.visitors - a.visitors)} r={r} empty="Nothing expanded yet." />
          </Panel>
          <Panel title="Video" sub="Fullscreen opens, with mean seconds watched">
            <TargetList
              rows={[...by("video_fullscreen"), ...by("video_play")].sort((a, b) => b.visitors - a.visitors)}
              r={r}
              empty="No video interactions yet."
              showAvg="s"
            />
          </Panel>
          <Panel title="Other controls" sub="Carousel arrows, thumbnails, review sort and load-more">
            <TargetList rows={by("click")} r={r} empty="No other clicks yet." />
          </Panel>
          <Panel title="Copied text" sub="What readers select and copy, often to search it">
            <TargetList rows={by("copy")} r={r} empty="Nothing copied yet." />
          </Panel>
          <Panel title="Sticky buy bar" sub="Visitors who had it appear">
            <TargetList rows={by("sticky_view")} r={r} empty="Sticky bar hasn't shown yet." />
          </Panel>
        </div>
      </section>

      <section className="mt-10 grid gap-4 md:grid-cols-2">
        <Panel
          title="Dead clicks"
          sub="Taps on things that aren't links or buttons. A pattern here is a reader expecting something to work."
        >
          <TargetList rows={by("dead_click")} r={r} empty="No dead clicks recorded." limit={15} />
        </Panel>
        <Panel title="Rage clicks" sub="Three or more fast taps in one spot. Something isn't responding.">
          <TargetList rows={by("rage_click")} r={r} empty="No rage clicks recorded." limit={15} />
        </Panel>
      </section>

      <section className="mt-10 grid gap-8 lg:grid-cols-2">
        <div>
          <H2>Day by day</H2>
          <Daily r={r} />
        </div>
        <div>
          <H2 sub="75th percentile, from real visitors. Green is Google's 'good' threshold, red is 'poor'.">
            Page speed
          </H2>
          <Vitals r={r} />
        </div>
      </section>

      <footer className="mt-12 text-xs opacity-50 leading-relaxed max-w-3xl">
        Behaviour comes from <code>assets/lp-track.js</code> on the theme, batched to{" "}
        <code>/api/lp/collect</code>. Orders come from Shopify through the{" "}
        <code>ab_{r.lander.key}</code> cart attribute the tracker stamps on arrival, joined to behaviour
        by the shared <code>_ab_vid</code> visitor id. Nothing here is randomised: differences between ads
        or devices describe different audiences as much as anything the page did.
      </footer>
    </main>
  );
}
