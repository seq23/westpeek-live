"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** A submit button that cannot be tapped twice while the first tap is still on its way. */
export function SubmitOnce({ className, children }: { className: string; children: ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={`${className} disabled:opacity-60`}>{pending ? "Sending…" : children}</button>;
}
