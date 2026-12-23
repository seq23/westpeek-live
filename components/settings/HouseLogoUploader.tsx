"use client";
import { useRef, useState, useTransition } from "react";
import { confirmHouseLogoUploadAction, requestHouseLogoUploadAction } from "@/lib/actions/houseDefaultsActions";
import { uploadRefusalMessage } from "@/types/eventAssets";

/**
 * The same two-step signed upload the asset library uses: the server mints a short-lived signed link,
 * the browser PUTs the bytes to /api/assets/upload (into the private R2 bucket), and only once the
 * object is there is the path recorded. Every refusal is said in words — including "storage is not
 * bound here", which is a real answer, not a failure.
 */
export function HouseLogoUploader() {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ kind: "idle" | "busy" | "done" | "error"; message?: string }>({ kind: "idle" });
  const [pending, startTransition] = useTransition();

  async function upload(file: File) {
    setState({ kind: "busy", message: `Uploading ${file.name}…` });
    const ticket = await requestHouseLogoUploadAction({ fileName: file.name, mimeType: file.type || "application/octet-stream", sizeBytes: file.size });
    if (!ticket.ok) { setState({ kind: "error", message: ticket.reason }); return; }
    try {
      const response = await fetch(ticket.signedUrl, { method: "PUT", body: file, headers: { "content-type": file.type || "application/octet-stream" } });
      if (!response.ok) { setState({ kind: "error", message: await uploadRefusalMessage(response, "The logo did not reach storage") }); return; }
    } catch (error) {
      setState({ kind: "error", message: `The logo did not reach storage (${error instanceof Error ? error.message : String(error)}).` });
      return;
    }
    startTransition(async () => {
      const confirmed = await confirmHouseLogoUploadAction({ storagePath: ticket.storagePath, fileName: file.name });
      if (!confirmed.ok) { setState({ kind: "error", message: confirmed.reason }); return; }
      setState({ kind: "done", message: `${file.name} is the logo now. Reload to see it in the header.` });
    });
  }

  return (
    <div className="rounded-2xl border-2 border-dashed border-brand-line p-4 text-sm" data-testid="house-logo-uploader" data-state={state.kind}>
      <p className="font-black text-brand-black">Upload a logo</p>
      <p className="mt-1 text-xs text-brand-muted">PNG, JPG, WebP, SVG or GIF. A square image reads best — it renders at 48 to 96 pixels.</p>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
        className="mt-3 block w-full text-xs"
        aria-label="Choose a logo image to upload" data-testid="house-logo-file-input"
        onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); }}
      />
      {state.kind !== "idle" ? (
        <p className={`mt-3 rounded-xl p-3 text-xs font-bold ${state.kind === "error" ? "bg-red-50 text-red-800" : state.kind === "done" ? "bg-emerald-50 text-emerald-900" : "bg-brand-ash text-brand-black"}`} data-testid={`house-logo-${state.kind}`}>
          {state.message || "Working…"}{pending ? " Saving…" : ""}
        </p>
      ) : null}
    </div>
  );
}
