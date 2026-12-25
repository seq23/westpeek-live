import Link from "next/link";
import type { Block, Seg } from "@/lib/guides/content";

const linkClass = "font-bold underline underline-offset-4 hover:text-brand-orange";

export function GuideLine({ parts }: { parts: Seg[] }) {
  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === "string") return <span key={i}>{part}</span>;
        if ("b" in part) return <strong key={i}>{part.b}</strong>;
        if (part.href.endsWith(".csv")) {
          return <a key={i} className={linkClass} href={part.href} download>{part.text}</a>;
        }
        return <Link key={i} prefetch={false} className={linkClass} href={part.href}>{part.text}</Link>;
      })}
    </>
  );
}

/** Under 480px each row stacks into labelled lines, so a phone never scrolls sideways. */
function GuideTable({ head, rows }: { head: string[]; rows: Seg[][][] }) {
  return (
    <table className="mt-4 w-full border-collapse break-words text-left text-sm">
      <thead className="max-[479px]:sr-only">
        <tr>
          {head.map((label) => (
            <th key={label} scope="col" className="border-b-2 border-brand-line py-2 pr-3 align-bottom font-black">{label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="border-b border-brand-line max-[479px]:block max-[479px]:py-3">
            {row.map((cell, c) => (
              <td key={c} className="py-2 pr-3 align-top leading-6 max-[479px]:block max-[479px]:py-1 max-[479px]:pr-0">
                <span className="block text-xs font-black uppercase tracking-wide text-brand-muted min-[480px]:hidden" aria-hidden="true">{head[c]}</span>
                <GuideLine parts={cell} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function GuideBlock({ block }: { block: Block }) {
  switch (block.t) {
    case "h2":
      return <h2 className="mt-10 text-2xl font-black tracking-tight">{block.c}</h2>;
    case "h3":
      return <h3 className="mt-6 text-lg font-black">{block.c}</h3>;
    case "p":
      return <p className="mt-4 leading-7"><GuideLine parts={block.c} /></p>;
    case "ul":
    case "ol": {
      const List = block.t;
      return (
        <List className={`mt-4 space-y-2 pl-5 leading-7 ${block.t === "ul" ? "list-disc" : "list-decimal"}`}>
          {block.items.map((item, i) => <li key={i}><GuideLine parts={item} /></li>)}
        </List>
      );
    }
    case "table":
      return <GuideTable head={block.head} rows={block.rows} />;
  }
}
