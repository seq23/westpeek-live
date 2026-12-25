import Link from "next/link";

export function GuideCta() {
  return (
    <div className="mt-10 rounded-2xl border border-brand-line bg-brand-ash p-6">
      <p className="text-lg font-black">Planning one?</p>
      <p className="mt-2 text-sm leading-6 text-brand-muted">
        Send us the date, the audience size and the format. We reply with where it lands in the band.
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Link href="/request-event" className="rounded-full bg-brand-black px-5 py-3 text-center text-sm font-bold text-white hover:bg-brand-charcoal">Plan an event</Link>
        <Link href="/how-it-works" className="rounded-full border border-brand-black px-5 py-3 text-center text-sm font-bold text-brand-black hover:border-brand-orange hover:text-brand-orange">How production works</Link>
      </div>
    </div>
  );
}
