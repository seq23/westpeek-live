"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Asks Next to re-render the page from the server every N seconds while the tab is visible and
 * the browser is online, and once more the moment it comes back. A failed refresh leaves the page
 * as it was: nothing blanks.
 */
export function RefreshEvery({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    };
    const timer = window.setInterval(refresh, seconds * 1000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, seconds]);
  return null;
}
