import { describe, expect, it } from "vitest";
import AdminHome from "@/app/admin/page";

describe("westpeek.live/admin", () => {
  it("sends a signed-in visitor to the workspace at /app, never a missing page", () => {
    expect(() => AdminHome()).toThrow(expect.objectContaining({ digest: expect.stringContaining(";/app;") }));
  });
});
