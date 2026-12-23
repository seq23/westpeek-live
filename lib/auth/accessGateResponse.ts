import { NextResponse, type NextRequest } from "next/server";
import { safeLocalPath } from "@/lib/security/safeLocalPath";

export function safeAccessRedirectTarget(next: string | undefined, fallback = "/app") {
  const value = next || fallback;
  return safeLocalPath(value, fallback);
}

export function redirectTo(request: NextRequest, path: string, status = 303) {
  return NextResponse.redirect(new URL(path, request.url), status);
}
