import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Panel } from "@/ui/kit";
import { PageHeader } from "@/ui/PageHeader";

const UPDATED = "28 October 2026";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel className="p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-2 space-y-2 text-sm text-muted [&_li]:ml-5 [&_li]:list-disc">{children}</div>
    </Panel>
  );
}

/** Plain-language privacy policy. Describes what the code actually does; keep it in step with it. */
export function Privacy() {
  return (
    <div className="am-app-page mx-auto max-w-4xl space-y-4">
      <PageHeader eyebrow="PRIVACY" title={<>What we keep, <em>and why.</em></>} description={`How Archmotive handles your data. Last updated ${UPDATED}.`} art={false} />

      <Section title="In short">
        <ul>
          <li>Reading exercises and editing code needs no account. Until you sign in, your work stays in this browser.</li>
          <li>Signing in with Google or GitHub gives us your name and email, and stores your code and progress so they sync across your devices.</li>
          <li>We do not sell your data, show ads or use advertising cookies. You can export or delete everything from Settings.</li>
        </ul>
      </Section>

      <Section title="When you sign in">
        <p>
          Google or GitHub tells us your account id, name, email address and profile picture link. We use them only to sign you in, show your name, and keep
          your work under your account. We never get access to your repositories, mail, contacts or files. If your Google and GitHub accounts share a
          verified email address, they sign in to the same Archmotive account.
        </p>
      </Section>

      <Section title="Your practice work">
        <p>
          Your code, notes, checkpoints, run summaries and progress are stored in your browser and, once you sign in, in your account so they sync. Each
          workspace keeps its newest 50 runs and 30 automatic checkpoints. Code runs in your browser; it is never executed on our servers.
        </p>
        <p className="mt-2">
          When you open a solution, we record which exercise, when, and whether you had already solved it, because that decides whether the exercise
          still awards points. Inside a workspace, a faint watermark shows a short code from your account id and the date. It is drawn on your screen
          only; nothing about it is sent or stored.
        </p>
      </Section>

      <Section title="Premium and the AI coach">
        <p>
          If you ask to join Premium early access, we record that you asked. If you have Premium and use the AI coach, your code, a summary of your latest
          run and your question are sent to Anthropic to write the reply. We store only how many replies you used and what they cost, never your code or
          questions. Anthropic processes this under its commercial terms.
        </p>
      </Section>

      <Section title="Visitor counts">
        <p>When switched on, the site counts visits to understand how many people use it:</p>
        <ul>
          <li>A random identifier is kept in this browser and turned into a one-way code on our server before it is stored. It is not linked to your account.</li>
          <li>We record which kind of page was viewed (for example "practice library") and when. Not your IP address, email, code or full web address.</li>
          <li>Daily counts are kept for 30 days; individual page-view events for 2 days.</li>
          <li>
            Your browser's Do Not Track or Global Privacy Control signal turns this off, and you can turn it off yourself in{" "}
            <Link to="/settings#visitor-privacy" className="text-accent underline">
              Settings
            </Link>
            .
          </li>
        </ul>
      </Section>

      <Section title="Who processes data for us">
        <ul>
          <li>Supabase: sign-in and the database for accounts, synced work, Premium and visitor counts.</li>
          <li>Cloudflare: hosts the website. Like any web host, it may keep short-lived technical logs, including IP addresses, for security.</li>
          <li>Google and GitHub: sign-in, only if you choose them.</li>
          <li>Anthropic: the AI coach, only if you use it.</li>
        </ul>
      </Section>

      <Section title="Storage in your browser">
        <p>
          We use your browser's local storage for your drafts, preferences (such as the colour theme), your sign-in session and, when visitor counts are on,
          the random identifier described above. Clearing your browser's site data removes them.
        </p>
      </Section>

      <Section title="Your choices">
        <ul>
          <li>Export your work, or delete this browser's copy, from Settings.</li>
          <li>Delete your account from Settings: your account and everything stored with it are deleted.</li>
          <li>Turn visitor counts off for this browser from Settings.</li>
        </ul>
      </Section>

      <Section title="Who it is for">
        <p>Archmotive is built for working software engineers and is not directed at children.</p>
      </Section>

      <Section title="Changes and contact">
        <p>
          If this policy changes, the date at the top changes too. For questions or requests about your data, contact the operator through{" "}
          <a href="https://github.com/ChiradeepDhar" className="text-accent underline" rel="noopener noreferrer">
            github.com/ChiradeepDhar
          </a>
          .
        </p>
      </Section>
    </div>
  );
}
