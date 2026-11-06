import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { useOpenAccess } from "@/app/openAccess";
import { usePremium } from "@/app/premium";
import { LOWEST, PAYMENTS_LIVE, PLANS, PREMIUM_INCLUDES, inr, perMonth, saving, type Plan } from "@/app/plans";
import type { CatalogEntry } from "@/content";
import { cx } from "@/ui/kit";

const BEST: Plan["id"] = "year";

const kindLabel = (e: CatalogEntry) => (e.kind === "lab" ? "Repository lab" : e.kind === "chapter" ? `Chapter ${e.number}` : "Drill");
const href = (e: CatalogEntry) => (e.kind === "lab" ? `/lab/${e.slug}` : `/m/${e.id}`);

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is this a subscription?",
    a: "No. A pass is one payment for 1, 3 or 12 months of Premium. Nothing renews or charges you again. When you want more time, buy another pass and it starts where your current one ends, so you never lose days.",
  },
  {
    q: "What happens when my pass ends?",
    a: "Your account returns to the free plan. Your code, progress, notes and checkpoints stay exactly where they are, and Premium problems simply lock again until you renew.",
  },
  {
    q: "How can I pay?",
    a: "UPI, debit and credit cards, and net banking, through Razorpay. Archmotive never sees or stores your card details, and Razorpay sends you a receipt for every payment.",
  },
  {
    q: "Can I get a refund?",
    a: "Failed and duplicate charges are refunded automatically. The full refund policy is published on its own page before passes go on sale, and it is linked from checkout.",
  },
  {
    q: "What stays free?",
    a: "With a free account: Chapters 1 and 2, two drills, one repository lab incident, every Academy foundation lesson, and the URL shortener and parking lot case studies. Progress sync is free too.",
  },
  {
    q: "How does the AI coach work?",
    a: "It reads the problem, your code and your latest run, then hints one rung at a time without writing the fix for you. Your code and run are sent to Anthropic to write each reply; Archmotive stores only how many replies you used.",
  },
  {
    q: "Are there usage limits?",
    a: "Every account has generous fair-use limits on saving, runs and loading problems. They keep Archmotive fast and protect it from bots; normal practice never comes close.",
  },
];

export function Premium() {
  const { account, cloud, openSignIn } = useApp();
  const { catalog } = useContent();
  const signedIn = !!account && !account.expired;
  const status = usePremium(signedIn ? account!.id : null);
  // Open access (migration 0021): Premium content is free for now; the passes stay on show.
  const freeNow = useOpenAccess() && !status.premium;

  const practice = useMemo(() => (catalog?.exercises ?? []).filter((e) => e.kind !== "kata").sort((a, b) => a.position - b.position), [catalog]);
  const premiumProblems = practice.filter((e) => e.premium);
  const free = (kind: CatalogEntry["kind"]) => practice.filter((e) => e.kind === kind && !e.premium).length;
  const all = (kind: CatalogEntry["kind"]) => practice.filter((e) => e.kind === kind).length;

  // Checkout arrives with payments (stage 4); until then a learner can ask to be told when passes open.
  const cta = () => {
    if (!cloud) return <p className="am-pass-note">Premium is part of the online version of Archmotive.</p>;
    if (!signedIn)
      return (
        <button type="button" className="am-pass-cta" onClick={() => openSignIn("coach")}>
          Sign in to get started
        </button>
      );
    if (status.loading) return <p className="am-pass-note">Checking your plan…</p>;
    if (status.interested) return <p className="am-pass-note" role="status">You will hear from us when passes open.</p>;
    return (
      <button type="button" className="am-pass-cta" onClick={status.registerInterest}>
        Notify me when passes open
      </button>
    );
  };

  const rows: [string, string, string][] = [
    ["Guided chapters", catalog ? `${free("chapter")} of ${all("chapter")}` : "Chapters 1–2", "All"],
    ["Drills", catalog ? `${free("drill")} of ${all("drill")}` : "2", "All"],
    ["Repository lab incidents", catalog ? `${free("lab")} of ${all("lab")}` : "1", "All"],
    ["Academy foundations", "All", "All"],
    ["Academy case studies", "URL shortener, parking lot", "All, as they are released"],
    ["Solutions and editorials", "On free problems", "On every problem"],
    ["AI coach", "—", "On every problem"],
    ["New problems every month", "—", "Included"],
    ["Progress synced across devices", "Included", "Included"],
  ];

  return (
    <div className="am-app-page am-premium-page">
      <section className="am-premium-hero" aria-labelledby="premium-title">
        <span className="am-page-eyebrow">
          <i />
          ARCHMOTIVE PREMIUM
        </span>
        <h1 id="premium-title">
          Every incident. <em>Every system.</em>
        </h1>
        <p>
          Start free and build real confidence. When you want more, Premium opens every chapter, drill and repository lab, the full Academy case studies and the AI
          coach, with new problems every month.
        </p>
        {status.premium ? (
          <p className="am-premium-active" role="status">
            Premium is active on your account{status.validUntil ? ` until ${new Date(status.validUntil).toLocaleDateString()}` : ""}.{" "}
            <Link to="/practice">Open the practice library →</Link>
          </p>
        ) : freeNow ? (
          <p className="am-premium-active" role="status">
            Premium is free for now: every chapter, drill, repository lab and case study opens with a free account, for a limited time.{" "}
            <Link to="/practice?access=premium">Try a Premium problem →</Link>
          </p>
        ) : (
          <div className="am-premium-hero-actions">
            <a href="#plans" className="am-unlock-cta">
              See plans, from {inr(LOWEST)} a month
            </a>
            <Link to="/practice?access=free" className="am-premium-secondary">
              Start with the free problems →
            </Link>
          </div>
        )}
        {catalog && (
          <dl className="am-premium-counts">
            <div>
              <dt>Problems in Premium</dt>
              <dd>{premiumProblems.length}</dd>
            </div>
            <div>
              <dt>Free to start</dt>
              <dd>{practice.length - premiumProblems.length}</dd>
            </div>
            <div>
              <dt>New problems</dt>
              <dd>Monthly</dd>
            </div>
          </dl>
        )}
      </section>

      <section id="plans" className="am-premium-plans" aria-labelledby="plans-title">
        <div className="am-premium-section-head">
          <span className="am-section-kicker">CHOOSE A PASS</span>
          <h2 id="plans-title">Pay once. Practise everything.</h2>
          <p>One-time payment. No auto-renewal. Renew only if you want to.</p>
        </div>
        <div className="am-pass-grid">
          {PLANS.map((plan) => {
            const best = plan.id === BEST;
            const off = saving(plan);
            return (
              <article key={plan.id} className={cx("am-pass", best && "is-best")} aria-labelledby={`pass-${plan.id}`}>
                {best && <span className="am-pass-flag">Best value</span>}
                <h3 id={`pass-${plan.id}`}>{plan.title}</h3>
                <p className="am-pass-price">
                  <strong>{inr(plan.rupees)}</strong>
                  <span>one-time</span>
                </p>
                <p className="am-pass-month">
                  {inr(perMonth(plan))} a month
                  {off > 0 && <span className="am-pass-save">Save {off}%</span>}
                </p>
                <ul>
                  <li>Premium for {plan.months === 1 ? "a full month" : `${plan.months} months`}</li>
                  <li>No auto-renewal, nothing to cancel</li>
                  <li>Time adds on if you renew early</li>
                </ul>
                {status.premium ? <p className="am-pass-note">Premium is active.</p> : cta()}
              </article>
            );
          })}
        </div>
        <p className="am-premium-trust">
          {PAYMENTS_LIVE ? "Payments secured by Razorpay" : "Passes open soon. Payments will run through Razorpay"} · UPI, cards and net banking
        </p>
      </section>

      <section className="am-premium-compare" aria-labelledby="compare-title">
        <div className="am-premium-section-head">
          <span className="am-section-kicker">FREE AND PREMIUM</span>
          <h2 id="compare-title">What each plan includes</h2>
        </div>
        <div className="am-compare-scroll">
          <table className="am-compare">
            <caption className="sr-only">Free and Premium plans compared</caption>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col">Free account</th>
                <th scope="col">Premium</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([feature, freeValue, premiumValue]) => (
                <tr key={feature}>
                  <th scope="row">{feature}</th>
                  <td>{freeValue}</td>
                  <td>{premiumValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="am-premium-includes">
          {PREMIUM_INCLUDES.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </section>

      {premiumProblems.length > 0 && (
        <section className="am-premium-next" aria-labelledby="next-title">
          <div className="am-premium-section-head">
            <span className="am-section-kicker">WHAT YOU WILL PRACTISE NEXT</span>
            <h2 id="next-title">{freeNow ? "Harder incidents, open now" : "Harder incidents, waiting for you"}</h2>
          </div>
          <ul>
            {premiumProblems.slice(0, 6).map((e) => (
              <li key={e.id}>
                <Link to={href(e)}>
                  <span aria-hidden="true">{freeNow ? "→" : "🔒"}</span>
                  <span>
                    <strong>{e.title}</strong>
                    <small>
                      {kindLabel(e)} · {e.minutes} min
                    </small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="am-premium-faq" aria-labelledby="faq-title">
        <div className="am-premium-section-head">
          <span className="am-section-kicker">QUESTIONS</span>
          <h2 id="faq-title">Before you decide</h2>
        </div>
        {FAQ.map(({ q, a }) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>

      {!status.premium && (
        <div className="am-premium-sticky">
          <span>
            From <strong>{inr(LOWEST)}</strong> a month
          </span>
          <a href="#plans" className="am-unlock-cta">
            See plans
          </a>
        </div>
      )}
    </div>
  );
}
