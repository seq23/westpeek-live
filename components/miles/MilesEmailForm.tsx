"use client";

import { useActionState } from "react";

interface FormResult { ok: boolean; message: string }

/** One button that posts fixed fields to one of Miles's actions and says what happened. */
export function MilesEmailForm({ action, fields, label, solid, disabled, testId }: { action: (state: FormResult | undefined, data: FormData) => Promise<FormResult>; fields: Record<string, string>; label: string; solid?: boolean; disabled?: boolean; testId: string }) {
  const [result, submit, pending] = useActionState(action, undefined);
  return (
    <form action={submit} data-testid={testId}>
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button disabled={pending || disabled} className={`min-h-12 rounded-full px-5 text-sm font-semibold disabled:opacity-50 ${solid ? "bg-slate-950 text-white" : "border border-slate-300 text-slate-950"}`} data-testid={`${testId}-button`}>{pending ? "Working" : label}</button>
      {result ? <p role="status" className={`mt-2 text-sm ${result.ok ? "text-emerald-800" : "text-amber-900"}`} data-testid={`${testId}-result`}>{result.message}</p> : null}
    </form>
  );
}
