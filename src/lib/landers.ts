/**
 * The landing pages whose behaviour is recorded, and the shape of each.
 *
 * Declared in code rather than in a table for the same reason TEST_ARMS is:
 * the theme has to agree with it exactly. snippets/rc-surface.liquid maps a
 * template suffix to one of these keys, assets/lp-track.js sends it, and
 * /api/lp/collect rejects any key not listed here. A rename on one side alone
 * means every batch is dropped as "unknown-page", which on the dashboard looks
 * the same as nobody visiting. Change one, change all three.
 *
 * The section list is the page's order from top to bottom, using the section
 * keys in templates/page.<suffix>.json (the part after `__` in the
 * shopify-section id). It is what turns "visitors who reached `offer`" into a
 * funnel: without the order, a drop-off between two sections can't be computed.
 * When the page is rearranged, rearrange this. A section the tracker reports
 * that isn't listed still shows up on the dashboard, flagged as unlisted, so
 * an out-of-date list is visible rather than silent.
 */

export interface LanderSection {
  /** The template's section key, e.g. "offer". */
  key: string;
  /** Short name for the dashboard. */
  label: string;
  /** The headline on the page, so a row can be matched to what the reader saw. */
  headline: string;
  /** Marks the sections a shopper can buy from, for "reached an offer". */
  offer?: boolean;
}

export interface Lander {
  /** Also the AbTest key its orders are attributed under (ab_<key> cart attribute). */
  key: string;
  name: string;
  /** Where it lives, for the open-in-a-tab link. */
  url: string;
  /** The day paid traffic started. The dashboard's "since launch" range starts here. */
  launchedAt: string;
  sections: LanderSection[];
}

export const LANDERS: Lander[] = [
  {
    key: "lander_thinning_1119",
    name: "Thinning lander (hormonal thinning, DHT)",
    url: "https://tryfleur.com/pages/hair-shedding-delay?view=tof-lander-thinning",
    launchedAt: "2026-11-19",
    sections: [
      { key: "hero", label: "Hero", headline: "Cut Off Hormonal Thinning at the Root" },
      { key: "compounds", label: "It's a hormone", headline: "It's Not You Getting Older. It's a Hormone." },
      { key: "chain", label: "DHT mechanism", headline: "That Hormone Is DHT. Here's What It Does at the Root." },
      { key: "fixes", label: "Why not HRT / blockers", headline: "So Why Not Just Raise Estrogen, or Block DHT?" },
      { key: "drawer", label: "Why biotin, oils failed", headline: "Why Biotin, Shampoos and Oils Didn't Work" },
      { key: "how", label: "How peptides work", headline: "DHT Doesn't Thin Hair on Its Own. It Flips a Switch in the Follicle." },
      { key: "choice", label: "Peptides + product", headline: "So How Do You Get Peptides to the Follicle?" },
      { key: "ugc", label: "Creator videos", headline: "Why Women Are Switching to Peptides" },
      { key: "chart", label: "Results chart (line)", headline: "What 12 Weeks on Fleur Looks Like" },
      { key: "offer", label: "Offer", headline: "29% Off + 6 Free Gifts", offer: true },
      { key: "compare", label: "Comparison table", headline: "How Fleur Compares" },
      { key: "buy", label: "Buy box", headline: "Peptide Hair + Scalp Serum", offer: true },
      { key: "expect", label: "Timeline + short FAQ", headline: "What Happens After You Start Fleur" },
      { key: "lab", label: "Lab results", headline: "Every Peptide, Tested Before It Goes In" },
      { key: "proof", label: "Results chart (dots)", headline: "9 in 10 Reported Stronger, Thicker Hair" },
      { key: "results", label: "Before & afters", headline: "See how women are getting fuller-looking hair" },
      { key: "diff", label: "Fleur difference", headline: "The Fleur Difference" },
      { key: "kit", label: "Free gifts", headline: "Your first 6 months include" },
      { key: "faq", label: "FAQ", headline: "Frequently asked questions" },
      { key: "reviews", label: "Customer reviews", headline: "Customer reviews" },
      { key: "foot", label: "Footer", headline: "" },
    ],
  },
];

export const LANDER_KEYS = new Set(LANDERS.map((l) => l.key));

export function landerFor(key: string | undefined | null): Lander | null {
  return LANDERS.find((l) => l.key === key) ?? null;
}

/**
 * Every event the tracker may send. The ingest rejects anything else, and the
 * dashboard reads only these, so an event added to lp-track.js and not here is
 * dropped at the door, the same failure the interaction ingest has hit twice.
 * Keep it in step with assets/lp-track.js.
 */
export const LP_EVENTS = [
  // On the lander
  "page_view", // detail: utm_*, referrer, viewport. value: ms to first byte
  "section_view", // first time a section is properly on screen
  "section_time", // value: ms the section spent on screen while the tab was visible
  "scroll_depth", // value: 25 | 50 | 75 | 90 | 100
  "cta_click", // a link or button that leads to buying
  "click", // any other control: arrows, tabs, thumbs, "read more"
  "faq_open", // target: the question
  "expand", // a <details> that isn't a FAQ: ingredients, gift months, lab notes
  "tab_view", // target: the tab's label
  "video_play", // a reader started or unmuted a video (not autoplay)
  "video_fullscreen", // value: seconds watched before closing
  "dead_click", // a click on something that isn't interactive: what she expected to work
  "rage_click", // 3+ fast clicks in one spot: something isn't responding
  "copy", // target: the copied text. Ingredient names here mean she's checking us
  "sticky_view", // the sticky buy bar appeared
  "page_exit", // value: engaged ms. section: last section on screen. detail: max depth
  "vitals", // value: LCP ms. detail: { lcp, cls, inp }
  // After the lander, while the visitor is still attributed to it
  "next_page_view", // a later page on the site, path says which
  "add_to_cart",
  "checkout_start",
] as const;

export type LpEventName = (typeof LP_EVENTS)[number];

export function isLpEvent(v: unknown): v is LpEventName {
  return typeof v === "string" && (LP_EVENTS as readonly string[]).includes(v);
}
