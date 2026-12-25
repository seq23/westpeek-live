import { WestPeekProductionsLogoHomeLink } from "@/components/brand/WestPeekProductionsLogo";

export function BrandedSetupError({
  title,
  message,
  missingVariables = [],
  defaultValues = [],
  returnHref = "/production-access",
}: {
  title: string;
  message: string;
  missingVariables?: string[];
  defaultValues?: string[];
  returnHref?: string;
}) {
  return (
    <main className="min-h-screen bg-brand-ash px-5 py-10 text-brand-black sm:px-8 lg:px-12">
      <section className="mx-auto max-w-3xl rounded-[2rem] border border-brand-line bg-white p-6 shadow-brand sm:p-10">
        <WestPeekProductionsLogoHomeLink size="md" />
        <h1 className="mt-6 text-4xl font-black tracking-tight">This page is not ready yet</h1>
        <p className="mt-4 text-sm leading-6 text-brand-muted">Our setup is not finished, so this page cannot open. Nothing you did caused it. Please tell your producer.</p>
        <details className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <summary className="cursor-pointer py-3 text-sm font-black text-slate-950">For the person who runs this site</summary>
          <p className="mt-3 text-sm font-black text-slate-950">{title}</p>
          <p className="mt-2 text-sm leading-6 text-brand-muted">{message}</p>
          {missingVariables.length ? (
            <>
              <p className="mt-4 text-sm font-black text-slate-950">Missing variable{missingVariables.length > 1 ? "s" : ""}</p>
              <ul className="mt-2 space-y-2 text-sm font-mono text-amber-900 [overflow-wrap:anywhere]">
                {missingVariables.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </>
          ) : null}
          {defaultValues.length ? (
            <>
              <p className="mt-4 text-sm font-black text-slate-950">What each one looks like</p>
              <ul className="mt-2 space-y-2 text-sm font-mono text-slate-700 [overflow-wrap:anywhere]">
                {defaultValues.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </>
          ) : null}
          <p className="mt-4 text-sm leading-6 text-brand-muted">Add them to the Cloudflare Worker environment variables, or to <span className="font-mono">.env.local</span> on a local developer machine.</p>
        </details>
        <a href={returnHref} className="mt-6 inline-flex rounded-full bg-brand-black px-6 py-3 text-sm font-bold text-white">Back to production access</a>
      </section>
    </main>
  );
}
