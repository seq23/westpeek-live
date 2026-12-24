import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/lib/markdown/Markdown";

/** A JPEG or PNG's pixel size, read from its header (no image library needed). */
function pixelSize(file: string): { w: number; h: number } {
  const b = fs.readFileSync(file);
  if (b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`no size in ${file}`);
}

/**
 * The walk found /manual growing by 7,000+ px while a person scrolled: its 18 screenshots are lazy
 * and had no reserved space, so each one that loaded pushed the page down under their thumb.
 */
describe("manual screenshots reserve their space before they load", () => {
  const dir = "public/manual/images";
  const shots = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f));

  it("every screenshot is the size the renderer reserves", () => {
    expect(shots.length).toBeGreaterThan(5);
    const html = renderToStaticMarkup(createElement(Markdown, { source: "![a shot](/manual/images/x.jpg)" }));
    const w = Number(/width="(\d+)"/.exec(html)?.[1]);
    const h = Number(/height="(\d+)"/.exec(html)?.[1]);
    expect(w && h, `the rendered image carries width and height: ${html}`).toBeTruthy();
    for (const shot of shots) {
      const size = pixelSize(`${dir}/${shot}`);
      expect(size.w / size.h, `${shot} is ${size.w}x${size.h}, the renderer reserves ${w}x${h}`).toBeCloseTo(w / h, 2);
    }
  });
});
