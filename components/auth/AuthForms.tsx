import type { InputHTMLAttributes } from "react";
import { completePasswordReset, loginWithPassword, requestPasswordReset, signupWithPassword } from "@/lib/auth/actions";

const FIELD = "w-full rounded-xl border border-slate-200 px-3 py-2";
const LABEL = "block text-sm font-medium text-slate-700";

/** A label tied to its field with for/id, so a screen reader says what the field is and a tap on the words focuses it. */
function Field({ id, label, ...input }: { id: string; label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} className={FIELD} {...input} />
    </>
  );
}

export function LoginForm({ next = "/app" }: { next?: string }) {
  return (
    <form action={loginWithPassword} className="mt-6 space-y-3">
      <input type="hidden" name="next" value={next} />
      <Field id="login-email" label="Email" name="email" type="email" autoComplete="email" required />
      <Field id="login-password" label="Password" name="password" type="password" autoComplete="current-password" required />
      <button className="w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white" type="submit">Log in</button>
    </form>
  );
}

export function SignupForm() {
  return (
    <form action={signupWithPassword} className="mt-6 space-y-3">
      <Field id="signup-name" label="Full name" name="full_name" type="text" autoComplete="name" />
      <Field id="signup-email" label="Email" name="email" type="email" autoComplete="email" required />
      <Field id="signup-password" label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      <button className="w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white" type="submit">Create account</button>
    </form>
  );
}

export function PasswordResetForm() {
  return (
    <form action={requestPasswordReset} className="mt-6 space-y-3">
      <Field id="reset-email" label="Email" name="email" type="email" autoComplete="email" required />
      <button className="w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white" type="submit">Send reset link</button>
    </form>
  );
}

export function NewPasswordForm({ token }: { token: string }) {
  return (
    <form action={completePasswordReset} className="mt-6 space-y-3">
      <input type="hidden" name="token" value={token} />
      <Field id="new-password" label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      <button className="w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white" type="submit">Save new password</button>
    </form>
  );
}
