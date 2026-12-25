import Link from "next/link";

export function RegistrationClosedState({ sample = false }: { sample?: boolean }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
      <strong>Registration closed.</strong>{" "}
      {sample ? (
        <>This sample event has finished, so nobody can register for it. <Link href="/events/demo" className="font-semibold text-slate-950 underline">Look around the demo event</Link> instead.</>
      ) : (
        "Contact event support if you believe you should have access."
      )}
    </section>
  );
}
