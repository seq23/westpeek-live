import { MILES_NAME, MILES_ROLE } from "@/services/miles/voice";

/**
 * The avatar and the label, always together: "Miles · AI producer", never "Miles" alone. The mark is
 * a letter on a disc, not a face, so nobody reads him as a person. The ring separates the black disc
 * from a dark page.
 */
export function MilesLabel({ as: Tag = "p" }: { as?: "p" | "h2" }) {
  return (
    <div className="flex min-w-0 items-center gap-3" data-testid="miles-label">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size SVG mark, nothing to optimise */}
      <img src="/brand/miles-avatar.svg" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full ring-2 ring-brand-line" />
      <Tag className="min-w-0 text-base text-slate-950"><span className="font-semibold">{MILES_NAME}</span><span className="font-normal text-brand-muted"> · {MILES_ROLE}</span></Tag>
    </div>
  );
}
