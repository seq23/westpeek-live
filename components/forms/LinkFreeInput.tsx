"use client";

import type { InputHTMLAttributes } from "react";
import { holdsLinkOrMarkup, LINK_FREE_LINES, type LinkFreeField } from "@/lib/forms/linkFreeField";

/**
 * An input that will not be sent with a link in it: the browser shows the plain line beside the
 * field and the person keeps everything they typed. The server refuses the same thing again, so a
 * script, or a browser without JavaScript, is stopped too.
 */
export function LinkFreeInput({ field, ...props }: { field: LinkFreeField } & InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} onInput={(event) => event.currentTarget.setCustomValidity(holdsLinkOrMarkup(event.currentTarget.value, field) ? LINK_FREE_LINES[field] : "")} />;
}
