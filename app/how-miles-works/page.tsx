import Link from "next/link";
import { WestPeekProductionsLogoHomeLink } from "@/components/brand/WestPeekProductionsLogo";
import { LegalFooter } from "@/components/legal/LegalFooter";
import { geminiKeySet } from "@/services/miles/chatModels";
import { MILES_BUTTONS, MILES_STANDING_LINE } from "@/services/miles/voice";
import type { MilesButton } from "@/types/miles";

/** Unlisted: no link leads here, it is not in the sitemap, and search engines are asked to stay out. */
export const metadata = {
  title: "How Miles works | West Peek Live",
  description: "What Miles, our AI show helper, does, what it can't do, and when you get a person.",
  robots: { index: false, follow: false },
};

const BUTTON_ANSWERS: Record<MilesButton, string> = {
  start_time: "The start time of your event.",
  join: "The way in to your event.",
  package: "For sponsors and clients. It reads your signed package or confirmed scope, word for word. Anything about money goes to a person.",
  person: "Sends your question to a named person and shows a reply-by time.",
};

function Section({ title, id, children }: { title: string; id: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 border-t border-brand-line pt-6" aria-labelledby={id}>
      <h2 id={id} className="text-2xl font-black tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 text-base leading-7">{children}</div>
    </section>
  );
}

export default function HowMilesWorksPage() {
  const googleOn = geminiKeySet();
  return (
    <>
      <main className="min-h-screen bg-brand-ash px-4 py-10 text-brand-black sm:px-8 lg:px-12" data-testid="how-miles-works">
        <article className="mx-auto max-w-2xl rounded-[2rem] border border-brand-line bg-white p-5 shadow-brand sm:p-10">
          <WestPeekProductionsLogoHomeLink size="md" />
          <p className="mt-6 text-xs font-black uppercase tracking-[0.35em] text-brand-orange">Miles · AI producer</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight">How Miles works</h1>
          <p className="mt-4 text-lg leading-8">Miles is our AI show helper. It is not a person. People run the show. Miles answers the simple things and gets you a person for the rest.</p>

          <Section id="speaking" title="Speaking soon? Start here.">
            <p><strong>Your time</strong> is under &ldquo;Your slot&rdquo; on your speaker page.</p>
            <p><strong>Where to go:</strong> the green room on that page. Crew and speakers see and hear each other there.</p>
            <p><strong>Is a real person there?</strong> Yes, a real crew runs the show. When it is your moment, the crew brings you to the stage.</p>
          </Section>

          <Section id="buttons" title="Four buttons">
            <p>Attendees, sponsors and clients can tap these. No AI is used to answer them.</p>
            <dl className="space-y-3">
              {MILES_BUTTONS.map(({ button, label }) => (
                <div key={button} className="rounded-2xl border border-brand-line p-4">
                  <dt className="font-black">{label}</dt>
                  <dd className="mt-1">{BUTTON_ANSWERS[button]}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="person" title="Talk to a person">
            <p>Attendees reach the event&rsquo;s host. Sponsors and clients reach Scooter or Sequoia. Legal, press and recording questions go to Sequoia.</p>
            <p>You see a reply-by time when you ask. Around show time it is about 10 to 15 minutes. At other times it is usually the next weekday by noon, sooner when your event is close.</p>
            <p>The reply shows up in the same place you asked.</p>
          </Section>

          <Section id="limits" title="What Miles can't do">
            <p>{MILES_STANDING_LINE}</p>
            <p>Miles never listens to you and never records audio.</p>
          </Section>

          <Section id="typing" title="Typing a question">
            <p><strong>Not open to guests yet.</strong> We are testing it on test events only.</p>
            <p>In the test, free AI picks which of the event&rsquo;s own facts answer the question. A second AI check reads that pick. Our code writes the reply. If it is not sure, you get a person.</p>
            <p>The AI is Cloudflare&rsquo;s. Cloudflare says it does not use this content to train AI models.</p>
            <p data-testid="how-miles-google">
              {googleOn ? "Google's free AI is the backup." : "Google's free AI is built as a backup. It is switched off today."} Names are swapped for labels before anything goes to Google. Google may keep that text, have people review it and use it to improve its products.
            </p>
          </Section>

          <Section id="control" title="Who can stop it">
            <p>Anyone on the show team can stop Miles&rsquo;s AI with one button. The four buttons keep working, because they use no AI.</p>
            <p>Miles uses no paid AI. Its paid AI budget is $0.</p>
            <p>
              <Link prefetch={false} className="inline-flex min-h-[44px] items-center font-bold underline underline-offset-4" href="/privacy">Read how we handle your data</Link>
            </p>
          </Section>
        </article>
      </main>
      <LegalFooter />
    </>
  );
}
