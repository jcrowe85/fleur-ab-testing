/**
 * POST /api/lp/collect — landing-page behaviour, in batches.
 *
 * The third public ingest, beside /api/ab/event (funnel steps, deduplicated)
 * and /api/ab/interaction (one control at a time, appended). This one takes a
 * batch, because a single visit to a long lander produces dozens of events
 * (sections entered, time in each, scroll marks, clicks, FAQ opens, the exit
 * summary) and one request per event would cost a function invocation each.
 * assets/lp-track.js queues them and flushes every few seconds and on the way
 * out.
 *
 * Same posture as the other two: called from shoppers' browsers with
 * sendBeacon, so the body is text/plain, there is no preflight, the response
 * is thrown away, and it holds no secret. A forged row skews a report and
 * grants nothing. So every field is either checked against an allowlist or
 * pattern and length-clamped, and the origin check gates the write rather than
 * decorating the response (CORS does not stop a simple request from landing).
 *
 * The response is always 204 with the outcome in X-Lp-Collect, readable from
 * curl and invisible to the beacon.
 */

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isAllowedOrigin } from "@/lib/ab";
import { LANDER_KEYS, isLpEvent } from "@/lib/landers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 24_576;
const MAX_EVENTS = 60;
const MAX_DETAIL_BYTES = 1024;

const ID = /^[a-z0-9]{6,64}$/i;
const KEY = /^[a-z0-9_-]{1,40}$/i;
const DEVICES = new Set(["mobile", "tablet", "desktop"]);

function corsHeaders(origin: string | null): Record<string, string> {
  if (!isAllowedOrigin(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin as string,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function done(outcome: string, origin: string | null) {
  return new Response(null, {
    status: 204,
    headers: { ...corsHeaders(origin), "X-Lp-Collect": outcome },
  });
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

function str(v: unknown, max: number, pattern?: RegExp): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  if (!s) return null;
  const cut = s.slice(0, max);
  if (pattern && !pattern.test(cut)) return null;
  return cut;
}

/** Bounded to Postgres int4 and to what any of these events could mean. */
function int(v: unknown, max = 86_400_000): number | null {
  const n = Number(v);
  if (v === null || v === undefined || v === "" || !Number.isFinite(n)) return null;
  return Math.max(0, Math.min(max, Math.round(n)));
}

function detailOf(v: unknown): Prisma.InputJsonValue | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  try {
    if (JSON.stringify(v).length > MAX_DETAIL_BYTES) return undefined;
  } catch {
    return undefined;
  }
  return v as Prisma.InputJsonValue;
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin)) {
    console.warn(`[lp/collect] rejected origin: ${origin ?? "(none)"}`);
    return done("origin-rejected", origin);
  }

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return done("unreadable-body", origin);
  }
  if (raw.length > MAX_BODY_BYTES) return done("too-large", origin);

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return done("not-an-object", origin);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return done("bad-json", origin);
  }

  const page = str(body.page, 64);
  if (!page || !LANDER_KEYS.has(page)) {
    // Logged: a key the theme sends that this side doesn't list is the
    // rename-on-one-side failure, and it would otherwise look like no traffic.
    console.warn(`[lp/collect] unknown page: ${String(body.page).slice(0, 64)}`);
    return done("unknown-page", origin);
  }

  const visitorId = str(body.vid, 64, ID);
  const sessionId = str(body.sid, 64, ID);
  const pageviewId = str(body.pv, 64, ID);
  if (!visitorId || !sessionId || !pageviewId) return done("missing-ids", origin);

  const src = str(body.src, 80);
  const deviceRaw = str(body.dev, 10);
  const device = deviceRaw && DEVICES.has(deviceRaw) ? deviceRaw : null;
  const path = str(body.path, 255);

  if (!Array.isArray(body.ev) || body.ev.length === 0) return done("no-events", origin);

  const rows: Prisma.LpEventCreateManyInput[] = [];
  let rejected = 0;
  for (const item of body.ev.slice(0, MAX_EVENTS)) {
    if (!item || typeof item !== "object") {
      rejected++;
      continue;
    }
    const e = item as Record<string, unknown>;
    if (!isLpEvent(e.e)) {
      rejected++;
      continue;
    }
    const detail = detailOf(e.d);
    rows.push({
      page,
      visitorId,
      sessionId,
      pageviewId,
      event: e.e,
      section: str(e.s, 40, KEY),
      target: str(e.x, 120),
      value: int(e.v),
      at: int(e.t),
      src,
      device,
      path,
      ...(detail === undefined ? {} : { detail }),
    });
  }

  if (rows.length === 0) return done("no-valid-events", origin);

  try {
    await db.lpEvent.createMany({ data: rows });
  } catch (err) {
    // Instrumentation must never be the reason a page fails, but a write that
    // fails for every batch is an outage, so it goes to the logs.
    console.error("[lp/collect] write failed", err);
    return done("write-failed", origin);
  }

  return done(rejected ? `recorded-${rows.length}-rejected-${rejected}` : `recorded-${rows.length}`, origin);
}
