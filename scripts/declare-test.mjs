/**
 * Declare (or re-declare) an experiment.
 *
 *   node scripts/declare-test.mjs                 # create/update, do not start
 *   node scripts/declare-test.mjs --start         # stamp startedAt = now
 *   node scripts/declare-test.mjs --stop          # stamp stoppedAt = now
 *
 * A key may be given to pick which of the declarations below to apply; the
 * first is the default. More than one can be live at a time because they are
 * different surfaces, not different arms — the theme decides which key a page
 * belongs to (snippets/ab-assign.liquid) and a page belongs to exactly one.
 *
 *   node scripts/declare-test.mjs tof_lander_donny_1010 --start
 *
 * The row is written BEFORE any data arrives, on purpose. primaryMetric and
 * plannedDays are the stopping rule; recording them up front is what makes the
 * eventual result honest, because the alternative — picking the metric and the
 * end date once you can see which choice wins — is exactly how peeking turns a
 * coin flip into a "significant" result.
 *
 * startedAt is not a gate on ingest. Events are accepted as soon as the row
 * exists so the theme integration can be QA'd end to end; the analysis filters
 * to createdAt >= startedAt, which keeps that QA traffic out of the numbers.
 */

import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const TESTS = [
{
  key: "bf_models_1101",
  name: "Black Friday models — three pages measured side by side, not split",
  hypothesis:
    "Not an experiment. Three standalone Black Friday builds are live at once and traffic to each comes from the ad account, pointed at whichever page that campaign is selling — so the split is a media-buying decision, never balanced and never random, and no shopper was assigned to anything. Nothing here is a counterfactual for anything else: a difference between two rows describes two audiences as much as it describes two pages.\n\nWhat it records is the funnel for each, so the five numbers that were asked for sit in one table: traffic, add to cart, checkout, purchases and total sales, with the rates between them.\n\nThe three arms are the three models. 'subscription' is the home page and the longform PDP — Appstle plans, subscribe and save. 'ladder' is /pages/black-friday-bottles and its PDP — every bottle cheaper than the last, down to $25 from the fourth, one-time. 'offers' is /pages/black-friday-offers, /pages/black-friday-deal and their PDP — 25% off one bottle or buy two get the third free, one-time.\n\nAssignment is by page, not by coin: snippets/ab-assign.liquid maps the page to a model and writes the cookie on first touch, so a visitor belongs to the page that acquired her and her order is credited there rather than to whatever she browsed afterwards. Crossovers between models are recorded as an interaction rather than assumed away, and the dashboard shows the rate.\n\nPurchases and sales are reconciled from Shopify, first off the cart attribute and then, where that is missing, off the product the order contains — each model sells its own product, so an order names its page even when the cookie was lost. There is no stopping rule and no primary metric in the sense the other rows here mean it; plannedDays is the length of the sale.",
  // There is nothing to power and nothing to stop. Carried because the column
  // is not nullable, and because purchases are what the table is read for.
  primaryMetric: "purchase",
  // To the end of the sale, 2026-11-28.
  plannedDays: 28,
},
{
  key: "pdp_quiz_unlock_2310",
  name: "PDP quiz unlock — standing discount vs price earned through the quiz (rerun after the plan-strip fix)",
  hypothesis:
    "Does making the shopper earn the discount sell more than simply giving it to her? Arm A is the page as it stands: subscription plans at the discounted price, $48 / $132 / $240, with \"Save 17%\" style flags. Arm B shows the Full Price plans — $58 / $174 / $348 — and turns those flags into links into the thirteen-question quiz, which earns the price back and adds 5% more for a phone number. It is a price rise gated behind a questionnaire, so add to cart and order completion can move in opposite directions; the stopping rule is powered for order completion for exactly that reason.\n\nThird attempt at this question. The first two were lost to contamination and to the page changing underneath the test. This one is a rerun of pdp_quiz_unlock_1010 for a different and worse reason: arm B was never actually delivering what it promised. Appstle patches window.fetch and rewrote selling_plan on the quiz's add-to-cart, so a shopper who completed the quiz in a session where Appstle's widget sat on one-time — a clean browser, an incognito window — was charged $68 for a one-time bottle instead of the $48 subscription she had just earned, and her cart showed no discount at all. That was live for the whole of 1010 and for the 2708 run before it. Arm B's conversion was being measured against an arm B that was partly broken, so neither run can answer the question and both are retired rather than pooled. Fixed in the theme on 2026-10-23 (fleur-gifting-timline ef0a64e), verified live across 1-, 3- and 6-month plans before this row was declared.\n\nThe precondition is a promise, not a line of Liquid: the longform product page, its sections and its scripts do not change while this is live. Arm A's add-to-cart rose 51% during the 2708 run against arm B's 8%, almost entirely because of work improving how the discount is sold — which is the thing arm B hides until the quiz is passed.\n\nRestarted on 2026-10-23 at the clock below, nine hours into the original run, for two reasons that both made the first nine hours unreadable rather than merely thin.\n\nThe measurement was losing arm B. assets/ab-track.js stamps the arm onto the cart, which is how a purchase is attributed at all, and it posted that stamp without keepalive — so the call made from the checkout click was cancelled by the navigation it was riding. Arm A was usually already stamped at add-to-cart time and survived; arm B's add goes through a clean realm the tracker cannot see, so the checkout click was its only attempt. Of the 26 storefront orders in those nine hours, 7 carried no arm, and all three bearing arm B's Full Price plan were among them. The headline 13-to-2 purchase gap was substantially a counting artifact. The stamp now carries keepalive, the cart is stamped at exposure rather than waiting for a later request, and the four clean-realm add sites announce themselves on a fleur:cart-add event — which also repairs the arm B add-to-cart under-count carried over from 2708, and was required in any case, because routing every plan add past Appstle would otherwise have blinded the tracker on both arms.\n\nThe second-bottle offer now renders in both arms. It was arm B only, on the reasoning that the control must stay the page it was; that withheld a working upsell from half the traffic to protect a comparison it was never part of. As a constant it adds to both sides and the arms still differ only in how the price is reached — but arm A without the sheet and arm B with it are not the same experiment as both arms with it, which is the second reason the clock was reset rather than the old rows merely filtered. Its price ladder follows the plan the buy box is charging, not the quiz cookie: arm A is on the discounted plan from the first paint, so the unlock check would have quoted it the $58 ladder against a $48 subscription.\n\nRead exposure, add_to_cart, initiate_checkout and purchase from the restart forward. Everything before it is in the table and excluded by startedAt.\n\nThe TOF landers are no longer measured here or anywhere. tof_lander_donny_1010 is stopped and the lander surfaces publish no window.__ab at all, so they beacon nothing and stamp no cart attribute; compare lander variants by URL in Shopify Analytics, as LANDER_VARIANTS.md says.",
  // Order completion, not add to cart. Arm B deliberately raises the sticker
  // price and offers a way to earn it back, so the two can move in opposite
  // directions and add_to_cart on its own would read as a loss either way.
  primaryMetric: "purchase",
  plannedDays: 28,
},
{
  key: "pdp_quiz_unlock_1010",
  name: "PDP quiz unlock — standing discount vs price earned through the quiz (clean rerun)",
  hypothesis:
    "Same treatment as pdp_quiz_unlock_2708, asked again on a page that is allowed to stand still. Arm A is the page as it ships: subscription plans at the discounted price, $48 / $132 / $240, with Save flags. Arm B shows the full-price plans — $58 / $174 / $348 — and turns those flags into links into the discount quiz, which earns the price back and adds 5% more for a phone number. It is a price rise gated behind thirteen questions, so add to cart and order completion can move in opposite directions, which is why the stopping rule is powered for purchases. The previous run could not answer this and the reasons are written down rather than relitigated: (1) the product page took 74 commits during the run, most of them in the week of 2026-09-06 and almost all of them improving how the discount is sold, which arm B hides until the quiz is passed — arm A's add-to-cart rose 51% across the run while arm B's rose 8%, and the two arms stopped being a comparison on about 2026-09-07; (2) a creator ad shipped 2026-08-31 with ab3=b in its destination URL and pinned roughly 1,800 shoppers into arm B, which is where the sample-ratio mismatch from 2026-09-03 came from; (3) the order sync outgrew its timeout on 2026-09-15 and silently stopped attributing purchases, so the primary metric has no data after 2026-09-11. All three are fixed or neutralised before this run starts. The run's own precondition is the first one: no changes to the longform product page, its sections or its scripts while this is live. A page improved mid-flight is not a treatment, and the last run is the evidence.",
  // Purchases, as before — this is a price mechanism and add-to-cart cannot
  // see the trade it makes. add_to_cart and initiate_checkout are carried as
  // guardrails, and revenue per visitor is read at the end as a directional
  // number only: at this traffic it cannot reach significance and was never
  // going to, so promoting it to the decision metric afterwards would be
  // peeking with extra steps.
  primaryMetric: "purchase",
  // 28, not 21. Traffic has roughly halved since the last run — about 525 new
  // visitors per arm per day against 662 — so 21 days now resolves only a 34%
  // relative move on a 1.40% purchase baseline. 28 days gets that to 29%.
  // Neither reaches the ~8% difference the last run actually showed, and that
  // is the honest shape of this question: this run can rule a large effect in
  // or out, and nothing finer.
  plannedDays: 28,
},
{
  key: "tof_lander_donny_1010",
  name: "Donny TOF lander — standalone funnel, not split",
  hypothesis:
    "Not an experiment: a measurement. The Donny TOF lander shows one page to everyone — arm A's pricing, the discounted plans — and reports its own funnel under its own key so the lander can be judged on its own terms. Both of its surfaces are covered: the page template page.tof-lander-donny, and product.tof, which wraps the same longform-product buy box and would otherwise have been inside the PDP test by accident. Everybody lands in bucket 'a' and bucket 'b' stays empty, which is what the dashboard means by 'not split' — there is no comparison to wait for, so the numbers to read are exposures, add-to-cart, checkout, orders and revenue per visitor, against the PDP's own figures over the same window rather than against a second arm. Deliberately no arm cookie is written here: a shopper who arrives on the lander and later reaches the PDP must be randomised there, the same care the VSL template already takes. One consequence worth knowing when reading revenue: a shopper who buys after seeing both surfaces carries both cart attributes, so her order is attributed to the lander and to the PDP test. That is correct for two separate measurements and wrong if the two are ever added together.",
  primaryMetric: "purchase",
  // Matched to the PDP rerun's window so the two are read over the same days
  // and the same traffic mix, which is the only way the comparison between
  // them means anything.
  plannedDays: 28,
},
{
  key: "lander_perimenopause_1011",
  name: "Perimenopause root-cause lander — standalone funnel, not split",
  hypothesis:
    "Not an experiment: a measurement, and the first of a page per root cause. The lander is entered only from ads about perimenopausal hair loss, opens on the claim those ads make, and argues problem -> mechanism -> solution -> serum before the plans appear. Everybody sees the same page and lands in bucket 'a'; bucket 'b' stays empty, which is what the dashboard means by 'not split'. Read exposures, add-to-cart, checkout, orders and revenue per visitor against the PDP and the Donny lander over the same window rather than against a second arm. Perimenopause is the cause to start with because it is the largest segment we have and the one that monetises best: of 3,158 unique quiz takers, 1,237 (39.2%) name menopause, and inside that the perimenopausal stage is 668 takers converting at 35.9% and $32.77 per taker, ahead of menopausal (33.3%, $30.66) and postmenopausal (32.0%, $29.98). Two things the data forced us to change in the copy: 94% of these takers are already past the acute phase, so the page does not sell a temporary phase to brute-force through — it sells a window that runs years, which is the argument for something topical you can stay on; and only 7.5% have ever tried a prescription, so the objection being answered is the over-the-counter drawer, not DHT blockers. The leading indicator is not add-to-cart but rc_depth=mechanism: if readers do not reach the mechanism block the ad and the headline are mismatched, and nothing further down the page can show up in orders. Also recorded is rc_mirror_match, the combination of pattern statements ticked, which tells us whether the temple-and-front pattern the ads lead on is the one women actually recognise. One consequence worth knowing when reading revenue: a shopper who sees this lander and later the PDP carries both cart attributes, so her order is attributed to both. Correct for two separate measurements, wrong if they are ever added together.",
  primaryMetric: "purchase",
  // DECLARED BUT NOT WIRED. Do not run this with --start expecting data.
  // snippets/ab-assign.liquid excludes every template whose suffix begins
  // tof-lander- from measurement — ab_test_key is blank and ab_measured false
  // there — so window.__ab never exists on this page, __abEvent is undefined,
  // and the funnel beacons along with the lander's own depth and mirror marks
  // are all no-ops. The row is written anyway because this file's job is to
  // record the stopping rule before any data exists, and because turning
  // measurement on is then one line in ab-assign rather than a decision taken
  // after the numbers are visible.
  //
  // The same 28-day window as the other standalone surfaces, for the same
  // reason: the only comparison available to a single-armed measurement is
  // against the other surfaces over the same days and the same traffic mix.
  //
  // Worth being honest about what 28 days can settle here. This is a new page
  // on new ad spend, so the exposure count is whatever the campaign delivers
  // rather than a share of existing traffic; at anything under a few thousand
  // visitors the order rate will have a confidence interval wide enough to
  // cover both the PDP's and nothing useful in between. The numbers that will
  // be readable at this volume are the depth marks and the mirror-test
  // combinations, which is why they are instrumented.
  plannedDays: 28,
},
{
  key: "lander_thinning_1119",
  name: "Thinning lander — page behaviour and orders, not split",
  hypothesis:
    "Not an experiment, and not read on the A/B tab: its report is the Landing pages tab, built from LpEvent. This row exists for one reason, which is that the order sync only attributes orders to declared, started rows, and the lander's orders are how its behaviour is tied to money. assets/lp-track.js stamps ab_lander_thinning_1119=a and _ab_vid on the cart when the page is viewed, the sync records any order carrying it, and the dashboard joins that order back to what the same visitor did on the page. Traffic is Meta, from four ad sets launched 2026-11-19 at $200/day each, told apart by utm_content: thinning-not-shedding, growing-back-finer, hormone-always-had, lab-tested. Read the section reach and the per-ad table first: at launch volume the order rate will be too thin to separate the ads, but whether readers reach the offer, and which ad sends the ones who do, is readable within days. A shopper who reads the lander and then lands on a Black Friday model page carries both cart attributes, so her order counts in both reports. Correct for two separate measurements; wrong if they are ever summed.",
  primaryMetric: "purchase",
  // No stopping rule in the experimental sense: nothing is being decided
  // between arms. 28 days matches the other standalone surfaces so the
  // windows line up if they are ever compared.
  plannedDays: 28,
},
];

const db = new PrismaClient();
const arg = process.argv.slice(2);
const wanted = arg.find((a) => !a.startsWith("--"));
const TEST = wanted ? TESTS.find((t) => t.key === wanted) : TESTS[0];
if (!TEST) {
  console.error(`No declaration for "${wanted}". Declared here:`);
  for (const t of TESTS) console.error(`  ${t.key}`);
  process.exit(1);
}

const now = new Date();
const start = arg.includes("--start");
const stop = arg.includes("--stop");

const endsAt = start
  ? new Date(now.getTime() + TEST.plannedDays * 864e5)
  : undefined;

const row = await db.abTest.upsert({
  where: { key: TEST.key },
  create: {
    ...TEST,
    ...(start ? { startedAt: now, endsAt } : {}),
    ...(stop ? { stoppedAt: now } : {}),
  },
  update: {
    name: TEST.name,
    hypothesis: TEST.hypothesis,
    primaryMetric: TEST.primaryMetric,
    plannedDays: TEST.plannedDays,
    ...(start ? { startedAt: now, endsAt, stoppedAt: null } : {}),
    ...(stop ? { stoppedAt: now } : {}),
  },
});

const fmt = (d) => (d ? new Date(d).toISOString().replace(".000Z", "Z") : "—");
console.log(`test        ${row.key}`);
console.log(`metric      ${row.primaryMetric}  (powered for ${row.plannedDays} days)`);
console.log(`startedAt   ${fmt(row.startedAt)}`);
console.log(`endsAt      ${fmt(row.endsAt)}`);
console.log(`stoppedAt   ${fmt(row.stoppedAt)}`);
console.log(
  row.startedAt
    ? "\nRunning. Events after startedAt count toward the result."
    : "\nDeclared but NOT started — ingest is live for QA, nothing counts yet.\nRun with --start when both arms are deployed."
);

await db.$disconnect();
