/**
 * Turns LpEvent rows into the Landing pages report.
 *
 * Every rate here is per visitor, not per row: a reader who opens the same
 * FAQ three times, or reloads the page, counts once in the numerator and once
 * in the denominator. Times are medians, not means, because a tab left open
 * over lunch would otherwise decide the average.
 *
 * What this report does not do is compare anything statistically. The ads
 * aimed at the page are bought, not randomised, so two rows in the "by ad"
 * table are two audiences as much as two creatives. Small-sample rows are
 * marked so they are not over-read, and the callouts at the top only fire
 * once there are enough visitors behind them.
 *
 * Orders come from AbOrder under the lander's key, which the order sync fills
 * from the ab_<key> cart attribute that assets/lp-track.js stamps on arrival.
 * They join to behaviour through _ab_vid, the visitor id both sides share.
 */

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { landerFor, type Lander } from "@/lib/landers";

export const TZ = "America/Chicago";

export type RangeId = "24h" | "7d" | "28d" | "launch";
export const RANGES: { id: RangeId; label: string }[] = [
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
  { id: "28d", label: "28 days" },
  { id: "launch", label: "Since launch" },
];

/** Below this many visitors, a rate is shown but not called out. */
export const MIN_VISITORS = 100;

export interface Filters {
  range: RangeId;
  src: string | null;
  device: string | null;
}

export interface SectionRow {
  key: string;
  label: string;
  headline: string;
  offer: boolean;
  /** Not in the lander's section list: the page changed and landers.ts didn't. */
  unlisted: boolean;
  reached: number;
  reachRate: number;
  /** Share of the previous section's readers lost before this one. */
  dropFromPrev: number | null;
  medianMs: number | null;
  /** Visitors whose last section on screen was this one. */
  exits: number;
  clicks: number;
}

export interface TargetRow {
  event: string;
  section: string | null;
  target: string | null;
  count: number;
  visitors: number;
  /** For video_fullscreen: mean seconds watched. */
  avgValue: number | null;
}

export interface CtaRow {
  section: string | null;
  target: string | null;
  clicks: number;
  visitors: number;
  /** Clickers over visitors who reached the section the CTA is in. */
  ctr: number | null;
}

export interface SegmentRow {
  key: string;
  visitors: number;
  reachedOffer: number;
  cta: number;
  nextPage: number;
  atc: number;
  checkout: number;
  orders: number;
  revenue: number;
  medianEngagedMs: number | null;
}

export interface DayRow {
  day: string;
  visitors: number;
  cta: number;
  atc: number;
  orders: number;
}

export interface VitalsRow {
  device: string;
  n: number;
  lcp: number | null;
  cls: number | null;
  inp: number | null;
}

export interface Callout {
  tone: "good" | "bad" | "info";
  title: string;
  body: string;
}

export interface LanderReport {
  lander: Lander;
  filters: Filters;
  from: Date;
  to: Date;
  totals: {
    visitors: number;
    pageviews: number;
    sessions: number;
    medianEngagedMs: number | null;
    medianDepth: number | null;
    /** Pageviews that never got past the first section. */
    heroOnly: number;
    reachedOffer: number;
    cta: number;
    nextPage: number;
    atc: number;
    checkout: number;
    orders: number;
    revenue: number;
    /** Orders under the lander's key whose visitor id has no event in range. */
    ordersUnmatched: number;
    medianMsToFirstCta: number | null;
  };
  depth: { mark: number; pageviews: number }[];
  sections: SectionRow[];
  ctas: CtaRow[];
  interactions: TargetRow[];
  bySource: SegmentRow[];
  byDevice: SegmentRow[];
  daily: DayRow[];
  vitals: VitalsRow[];
  sources: string[];
  callouts: Callout[];
  lastEventAt: Date | null;
}

/**
 * A JS Date as a UTC wall-clock timestamp, for comparing against Prisma's
 * DateTime columns, which are `timestamp without time zone` holding UTC.
 * Passing the Date bare makes Postgres convert it with the session's time
 * zone, which is UTC on Supabase and not on a laptop. That's a filter that is
 * right in production and hours off everywhere else, so it's pinned here.
 */
const utc = (d: Date) => Prisma.sql`(${d.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function rangeStart(range: RangeId, lander: Lander, now: Date): Date {
  const launch = new Date(`${lander.launchedAt}T00:00:00-06:00`);
  if (range === "launch") return launch;
  const hours = range === "24h" ? 24 : range === "7d" ? 24 * 7 : 24 * 28;
  return new Date(now.getTime() - hours * 3600e3);
}

export function parseFilters(sp: Record<string, string | undefined>): Filters {
  const range = (RANGES.some((r) => r.id === sp.range) ? sp.range : "launch") as RangeId;
  const src = sp.src && sp.src.length <= 80 ? sp.src : null;
  const device = sp.device && ["mobile", "tablet", "desktop"].includes(sp.device) ? sp.device : null;
  return { range, src, device };
}

export async function getLanderReport(
  key: string,
  filters: Filters,
): Promise<LanderReport | null> {
  const lander = landerFor(key);
  if (!lander) return null;

  const now = new Date();
  const from = rangeStart(filters.range, lander, now);
  const to = now;

  /* Rows in range for this page, narrowed by the ad and device filters. Both
     are copied onto every row by the tracker, including the after-lander rows
     on the PDP, so the filter narrows the whole funnel, not just the lander. */
  const where = Prisma.sql`
    page = ${key}
    AND "createdAt" >= ${utc(from)} AND "createdAt" < ${utc(to)}
    ${filters.src ? Prisma.sql`AND src = ${filters.src}` : Prisma.empty}
    ${filters.device ? Prisma.sql`AND device = ${filters.device}` : Prisma.empty}
  `;
  const offerKeys = lander.sections.filter((s) => s.offer).map((s) => s.key);
  const offerArr = offerKeys.length ? offerKeys : ["__none__"];

  const [
    visitorRows,
    pvSummary,
    depthRows,
    reachRows,
    dwellRows,
    exitRows,
    sectionClickRows,
    ctaRows,
    interactionRows,
    dayRows,
    vitalsRows,
    sourceList,
    lastRows,
  ] = await Promise.all([
    /* One row per visitor who saw the lander in range: where she came from,
       and how far down the funnel she got. Source is her first page view's,
       so a returning visitor on a second ad stays with the one that brought
       her. */
    db.$queryRaw<
      {
        vid: string;
        src: string | null;
        device: string | null;
        offer: boolean;
        cta: boolean;
        next: boolean;
        atc: boolean;
        co: boolean;
        engaged: number | null;
      }[]
    >`
      SELECT "visitorId" AS vid,
        (array_agg(src ORDER BY "createdAt") FILTER (WHERE event = 'page_view'))[1] AS src,
        (array_agg(device ORDER BY "createdAt") FILTER (WHERE event = 'page_view'))[1] AS device,
        bool_or(event = 'section_view' AND section = ANY(${offerArr})) AS offer,
        bool_or(event = 'cta_click') AS cta,
        bool_or(event = 'next_page_view') AS next,
        bool_or(event = 'add_to_cart') AS atc,
        bool_or(event = 'checkout_start') AS co,
        max(value) FILTER (WHERE event = 'page_exit') AS engaged
      FROM "LpEvent" WHERE ${where}
      GROUP BY "visitorId"
      HAVING bool_or(event = 'page_view')
    `,
    /* Per page view: engaged time, depth, sections seen, time to first CTA. */
    db.$queryRaw<
      {
        pageviews: bigint;
        sessions: bigint;
        med_engaged: number | null;
        med_depth: number | null;
        hero_only: bigint;
        med_first_cta: number | null;
      }[]
    >`
      WITH pv AS (
        SELECT "pageviewId", min("sessionId") AS sid,
          max(value) FILTER (WHERE event = 'page_exit') AS engaged,
          /* The exact furthest point, from the exit summary; the 25/50/75 marks
             only as a fallback for a page view whose exit never arrived. */
          coalesce(
            max((detail->>'depth')::int) FILTER (WHERE event = 'page_exit'),
            max(value) FILTER (WHERE event = 'scroll_depth')
          ) AS depth,
          count(DISTINCT section) FILTER (WHERE event = 'section_view') AS nsec,
          min(at) FILTER (WHERE event = 'cta_click') AS first_cta
        FROM "LpEvent" WHERE ${where}
        GROUP BY "pageviewId"
        HAVING bool_or(event = 'page_view')
      )
      SELECT count(*) AS pageviews,
        count(DISTINCT sid) AS sessions,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY engaged) AS med_engaged,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY coalesce(depth, 0)) AS med_depth,
        count(*) FILTER (WHERE nsec <= 1) AS hero_only,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY first_cta) AS med_first_cta
      FROM pv
    `,
    db.$queryRaw<{ mark: number; pageviews: bigint }[]>`
      SELECT value AS mark, count(DISTINCT "pageviewId") AS pageviews
      FROM "LpEvent" WHERE ${where} AND event = 'scroll_depth'
      GROUP BY value ORDER BY value
    `,
    db.$queryRaw<{ section: string; reached: bigint }[]>`
      SELECT section, count(DISTINCT "visitorId") AS reached
      FROM "LpEvent" WHERE ${where} AND event = 'section_view' AND section IS NOT NULL
      GROUP BY section
    `,
    /* Summed per page view first (the tracker sends deltas), then the median
       across page views that spent any time there. */
    db.$queryRaw<{ section: string; med: number | null }[]>`
      SELECT section, percentile_cont(0.5) WITHIN GROUP (ORDER BY t) AS med
      FROM (
        SELECT "pageviewId", section, sum(value) AS t
        FROM "LpEvent" WHERE ${where} AND event = 'section_time' AND section IS NOT NULL
        GROUP BY 1, 2
      ) x
      WHERE t > 0
      GROUP BY section
    `,
    /* The exit summary is re-sent each time the tab is hidden; the last one
       for a page view is where she actually left. Counted per visitor so a
       reload doesn't count twice. */
    db.$queryRaw<{ section: string | null; exits: bigint }[]>`
      SELECT section, count(DISTINCT vid) AS exits FROM (
        SELECT DISTINCT ON ("pageviewId") "pageviewId", "visitorId" AS vid, section
        FROM "LpEvent" WHERE ${where} AND event = 'page_exit'
        ORDER BY "pageviewId", at DESC NULLS LAST, id DESC
      ) last
      GROUP BY section
    `,
    db.$queryRaw<{ section: string; clicks: bigint }[]>`
      SELECT section, count(*) AS clicks
      FROM "LpEvent" WHERE ${where}
        AND event IN ('cta_click','click','faq_open','expand','tab_view','video_play','video_fullscreen')
        AND section IS NOT NULL
      GROUP BY section
    `,
    db.$queryRaw<{ section: string | null; target: string | null; clicks: bigint; visitors: bigint }[]>`
      SELECT section, target, count(*) AS clicks, count(DISTINCT "visitorId") AS visitors
      FROM "LpEvent" WHERE ${where} AND event = 'cta_click'
      GROUP BY 1, 2 ORDER BY visitors DESC
    `,
    db.$queryRaw<
      {
        event: string;
        section: string | null;
        target: string | null;
        count: bigint;
        visitors: bigint;
        avg_value: number | null;
      }[]
    >`
      SELECT event, section, target, count(*) AS count, count(DISTINCT "visitorId") AS visitors,
        avg(value)::float8 AS avg_value
      FROM "LpEvent" WHERE ${where}
        AND event IN ('faq_open','expand','tab_view','video_play','video_fullscreen','click','copy','dead_click','rage_click','sticky_view')
      GROUP BY 1, 2, 3
      ORDER BY visitors DESC, count DESC
      LIMIT 400
    `,
    db.$queryRaw<{ day: string; visitors: bigint; cta: bigint; atc: bigint }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS day,
        count(DISTINCT "visitorId") FILTER (WHERE event = 'page_view') AS visitors,
        count(DISTINCT "visitorId") FILTER (WHERE event = 'cta_click') AS cta,
        count(DISTINCT "visitorId") FILTER (WHERE event = 'add_to_cart') AS atc
      FROM "LpEvent" WHERE ${where}
      GROUP BY 1 ORDER BY 1
    `,
    db.$queryRaw<
      { device: string | null; n: bigint; lcp: number | null; cls: number | null; inp: number | null }[]
    >`
      SELECT device, count(*) AS n,
        percentile_cont(0.75) WITHIN GROUP (ORDER BY (detail->>'lcp')::float8) AS lcp,
        percentile_cont(0.75) WITHIN GROUP (ORDER BY (detail->>'cls')::float8) AS cls,
        percentile_cont(0.75) WITHIN GROUP (ORDER BY (detail->>'inp')::float8) AS inp
      FROM "LpEvent" WHERE ${where} AND event = 'vitals'
      GROUP BY device
    `,
    /* The ad filter's options, from the whole range regardless of the filter
       itself, so choosing one doesn't make the others disappear. */
    db.$queryRaw<{ src: string | null; visitors: bigint }[]>`
      SELECT src, count(DISTINCT "visitorId") AS visitors
      FROM "LpEvent"
      WHERE page = ${key} AND "createdAt" >= ${utc(from)} AND "createdAt" < ${utc(to)} AND event = 'page_view'
      GROUP BY src ORDER BY visitors DESC LIMIT 40
    `,
    db.$queryRaw<{ last: Date | null }[]>`
      SELECT max("createdAt") AS last FROM "LpEvent" WHERE page = ${key}
    `,
  ]);

  /* Orders under the lander's key in range. Joined to visitors in memory: the
     set is small (orders, not events), and doing it here lets an order whose
     visitor isn't in the filtered set still be counted in the unfiltered
     total, rather than vanishing. */
  const orders = await db.abOrder.findMany({
    where: { test: key, placedAt: { gte: from, lt: to } },
    select: { visitorId: true, totalPrice: true, placedAt: true },
  });

  const visitorSet = new Map(visitorRows.map((v) => [v.vid, v]));
  const orderByVisitor = new Map<string, { orders: number; revenue: number }>();
  let ordersMatched = 0;
  let revenueMatched = 0;
  let ordersUnmatched = 0;
  const ordersByDay = new Map<string, number>();
  for (const o of orders) {
    const amount = Number(o.totalPrice);
    if (o.visitorId && visitorSet.has(o.visitorId)) {
      const cur = orderByVisitor.get(o.visitorId) ?? { orders: 0, revenue: 0 };
      cur.orders += 1;
      cur.revenue += amount;
      orderByVisitor.set(o.visitorId, cur);
      ordersMatched += 1;
      revenueMatched += amount;
      const day = o.placedAt.toLocaleDateString("en-CA", { timeZone: TZ });
      ordersByDay.set(day, (ordersByDay.get(day) ?? 0) + 1);
    } else {
      ordersUnmatched += 1;
    }
  }

  /* With a filter on, only orders from visitors inside it can be counted. With
     none, every order under the key counts, matched or not. */
  const filtered = !!(filters.src || filters.device);
  const totalOrders = filtered ? ordersMatched : orders.length;
  const totalRevenue = filtered
    ? revenueMatched
    : orders.reduce((s, o) => s + Number(o.totalPrice), 0);

  const visitors = visitorRows.length;
  const pv = pvSummary[0];

  /* ── sections ─────────────────────────────────────────────────────────── */
  const reach = new Map(reachRows.map((r) => [r.section, n(r.reached)]));
  const dwell = new Map(dwellRows.map((r) => [r.section, nOrNull(r.med)]));
  const exits = new Map(exitRows.map((r) => [r.section ?? "", n(r.exits)]));
  const sClicks = new Map(sectionClickRows.map((r) => [r.section, n(r.clicks)]));

  const listed = lander.sections.map((s) => ({ ...s, unlisted: false }));
  const listedKeys = new Set(listed.map((s) => s.key));
  const extra = [...reach.keys()]
    .filter((k) => !listedKeys.has(k))
    .map((k) => ({ key: k, label: k, headline: "", offer: false, unlisted: true }));

  let prevReached: number | null = null;
  const sections: SectionRow[] = [...listed, ...extra].map((s) => {
    const reached = reach.get(s.key) ?? 0;
    const row: SectionRow = {
      key: s.key,
      label: s.label,
      headline: s.headline,
      offer: !!s.offer,
      unlisted: s.unlisted,
      reached,
      reachRate: visitors ? reached / visitors : 0,
      dropFromPrev:
        !s.unlisted && prevReached !== null && prevReached > 0
          ? Math.max(0, (prevReached - reached) / prevReached)
          : null,
      medianMs: dwell.get(s.key) ?? null,
      exits: exits.get(s.key) ?? 0,
      clicks: sClicks.get(s.key) ?? 0,
    };
    if (!s.unlisted) prevReached = reached;
    return row;
  });

  /* ── CTAs ─────────────────────────────────────────────────────────────── */
  const ctas: CtaRow[] = ctaRows.map((r) => {
    const base = r.section ? reach.get(r.section) ?? 0 : 0;
    return {
      section: r.section,
      target: r.target,
      clicks: n(r.clicks),
      visitors: n(r.visitors),
      ctr: base > 0 ? n(r.visitors) / base : null,
    };
  });

  const interactions: TargetRow[] = interactionRows.map((r) => ({
    event: r.event,
    section: r.section,
    target: r.target,
    count: n(r.count),
    visitors: n(r.visitors),
    avgValue: nOrNull(r.avg_value),
  }));

  /* ── segments ─────────────────────────────────────────────────────────── */
  function segment(keyOf: (v: (typeof visitorRows)[number]) => string): SegmentRow[] {
    const m = new Map<string, SegmentRow & { engaged: number[] }>();
    for (const v of visitorRows) {
      const k = keyOf(v);
      const row =
        m.get(k) ??
        ({
          key: k,
          visitors: 0,
          reachedOffer: 0,
          cta: 0,
          nextPage: 0,
          atc: 0,
          checkout: 0,
          orders: 0,
          revenue: 0,
          medianEngagedMs: null,
          engaged: [],
        } as SegmentRow & { engaged: number[] });
      row.visitors += 1;
      if (v.offer) row.reachedOffer += 1;
      if (v.cta) row.cta += 1;
      if (v.next) row.nextPage += 1;
      if (v.atc) row.atc += 1;
      if (v.co) row.checkout += 1;
      const o = orderByVisitor.get(v.vid);
      if (o) {
        row.orders += o.orders;
        row.revenue += o.revenue;
      }
      if (v.engaged !== null) row.engaged.push(Number(v.engaged));
      m.set(k, row);
    }
    return [...m.values()]
      .map(({ engaged, ...r }) => ({ ...r, medianEngagedMs: median(engaged) }))
      .sort((a, b) => b.visitors - a.visitors);
  }

  const bySource = segment((v) => v.src ?? "(none)");
  const byDevice = segment((v) => v.device ?? "unknown");

  const daily: DayRow[] = dayRows.map((d) => ({
    day: d.day,
    visitors: n(d.visitors),
    cta: n(d.cta),
    atc: n(d.atc),
    orders: ordersByDay.get(d.day) ?? 0,
  }));

  const vitals: VitalsRow[] = vitalsRows.map((v) => ({
    device: v.device ?? "unknown",
    n: n(v.n),
    lcp: nOrNull(v.lcp),
    cls: nOrNull(v.cls),
    inp: nOrNull(v.inp),
  }));

  const totals = {
    visitors,
    pageviews: n(pv?.pageviews),
    sessions: n(pv?.sessions),
    medianEngagedMs: nOrNull(pv?.med_engaged),
    medianDepth: nOrNull(pv?.med_depth),
    heroOnly: n(pv?.hero_only),
    reachedOffer: visitorRows.filter((v) => v.offer).length,
    cta: visitorRows.filter((v) => v.cta).length,
    nextPage: visitorRows.filter((v) => v.next).length,
    atc: visitorRows.filter((v) => v.atc).length,
    checkout: visitorRows.filter((v) => v.co).length,
    orders: totalOrders,
    revenue: totalRevenue,
    ordersUnmatched: filtered ? 0 : ordersUnmatched,
    medianMsToFirstCta: nOrNull(pv?.med_first_cta),
  };

  const report: LanderReport = {
    lander,
    filters,
    from,
    to,
    totals,
    depth: depthRows.map((d) => ({ mark: Number(d.mark), pageviews: n(d.pageviews) })),
    sections,
    ctas,
    interactions,
    bySource,
    byDevice,
    daily,
    vitals,
    sources: sourceList.map((s) => s.src ?? "(none)"),
    callouts: [],
    lastEventAt: lastRows[0]?.last ?? null,
  };
  report.callouts = callouts(report);
  return report;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const secs = (ms: number) => `${Math.round(ms / 1000)}s`;

/**
 * The plain-English read at the top of the page. Each one is a rule with a
 * floor: nothing is said about a section, CTA or ad with too few visitors
 * behind it, because at launch volume a 2-in-9 rate is noise that reads like
 * a finding.
 */
function callouts(r: LanderReport): Callout[] {
  const out: Callout[] = [];
  const { totals, sections } = r;
  if (totals.visitors < MIN_VISITORS) {
    out.push({
      tone: "info",
      title: `${totals.visitors} visitors so far`,
      body: `The callouts below need at least ${MIN_VISITORS} visitors in range before they say anything. The tables are live; read them as early signal, not results.`,
    });
    return out;
  }

  // Biggest leak in the section-to-section funnel.
  const leaks = sections
    .filter((s) => s.dropFromPrev !== null && !s.unlisted)
    .sort((a, b) => (b.dropFromPrev ?? 0) - (a.dropFromPrev ?? 0));
  const worst = leaks[0];
  if (worst && (worst.dropFromPrev ?? 0) >= 0.12) {
    const idx = sections.findIndex((s) => s.key === worst.key);
    const prev = sections[idx - 1];
    out.push({
      tone: "bad",
      title: `Biggest drop: ${prev?.label ?? "previous"} → ${worst.label}`,
      body: `${pct(worst.dropFromPrev!)} of readers who reached “${prev?.label}” never reached “${worst.label}”. That's the section to rework or cut first.`,
    });
  }

  // How many reach the offer at all.
  const offerReach = totals.visitors ? totals.reachedOffer / totals.visitors : 0;
  out.push({
    tone: offerReach >= 0.4 ? "good" : "bad",
    title: `${pct(offerReach)} of visitors reach an offer`,
    body:
      offerReach >= 0.4
        ? "Most readers get as far as a price. If orders lag, the problem is at or after the offer, not above it."
        : "Most readers never see a price. The first offer sits several sections down; a CTA or offer bar above the fold would show whether that's the leak.",
  });

  // First-screen bounce.
  const heroOnly = totals.pageviews ? totals.heroOnly / totals.pageviews : 0;
  if (heroOnly >= 0.3) {
    out.push({
      tone: "bad",
      title: `${pct(heroOnly)} leave from the first screen`,
      body: "They never scrolled into section 2. Check the ad-to-hero match in the by-ad table: one ad with a much higher rate than the others is a mismatch, not a page problem.",
    });
  }

  // Best and worst ad by reaching the offer, with a floor.
  const ads = r.bySource.filter((s) => s.visitors >= 50);
  if (ads.length >= 2) {
    const rate = (s: SegmentRow) => s.reachedOffer / s.visitors;
    const sorted = [...ads].sort((a, b) => rate(b) - rate(a));
    const best = sorted[0];
    const worstAd = sorted[sorted.length - 1];
    if (rate(best) - rate(worstAd) >= 0.08) {
      out.push({
        tone: "info",
        title: `Ad “${best.key}” sends the readiest readers`,
        body: `${pct(rate(best))} of its visitors reach an offer, against ${pct(rate(worstAd))} for “${worstAd.key}”. Same page, so the difference is the promise the ad made.`,
      });
    }
  }

  // Most-opened question = the live objection.
  const faqs = r.interactions.filter((i) => i.event === "faq_open").sort((a, b) => b.visitors - a.visitors);
  if (faqs[0] && faqs[0].visitors >= 10) {
    out.push({
      tone: "info",
      title: `Top question: “${faqs[0].target}”`,
      body: `Opened by ${faqs[0].visitors} visitors${faqs[1] ? `, then “${faqs[1].target}” (${faqs[1].visitors})` : ""}. An objection this common belongs in the body copy, before the offer, not in the FAQ.`,
    });
  }

  // Frustration.
  const frustration = r.interactions
    .filter((i) => i.event === "rage_click" || i.event === "dead_click")
    .sort((a, b) => b.visitors - a.visitors)[0];
  if (frustration && frustration.visitors >= 10) {
    out.push({
      tone: "bad",
      title: `Readers keep tapping “${frustration.target}”`,
      body: `${frustration.visitors} visitors ${frustration.event === "rage_click" ? "rage-tapped" : "tapped"} it in ${frustration.section ?? "the page"} and nothing happened. They expect it to do something. Make it a link or make it look less like one.`,
    });
  }

  // Strongest CTA.
  const bestCta = r.ctas.filter((c) => c.ctr !== null && c.visitors >= 10).sort((a, b) => (b.ctr ?? 0) - (a.ctr ?? 0))[0];
  if (bestCta) {
    out.push({
      tone: "good",
      title: `Best CTA: ${bestCta.target} in ${bestCta.section}`,
      body: `${pct(bestCta.ctr!)} of readers who reached that section clicked it.`,
    });
  }

  if (totals.medianMsToFirstCta !== null) {
    out.push({
      tone: "info",
      title: `Clickers take ${secs(totals.medianMsToFirstCta)} to first click a CTA`,
      body: "Median across page views that clicked one. Long times mean the readers who buy are reading the whole argument; short ones mean they came ready and the copy above the offer is in their way.",
    });
  }

  return out;
}
