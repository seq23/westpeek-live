import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectionState, DisconnectReason, Room, RoomEvent } from "livekit-client";
import { StagePlayer } from "@/components/video/StagePlayer";
import { stageLinkWithError, watchStageLink, STAGE_LINK_WORDS, type StageLink } from "@/lib/video/stageLink";
import type { PublicStageStreamState } from "@/types/stageStream";

// The footer under the stage: what THIS browser's connection is doing, never just the show's state.
// The same words are proven against a real LiveKit server in tests/e2e/stage-link.spec.ts.

function watched() {
  const room = new Room();
  const seen: StageLink[] = [];
  const stop = watchStageLink(room, (link) => seen.push(link));
  const to = (state: ConnectionState) => {
    // What Room.setAndEmitConnectionState does: the state changes, then the event says so.
    room.state = state;
    room.emit(RoomEvent.ConnectionStateChanged, state);
  };
  return { room, seen, stop, to, now: () => STAGE_LINK_WORDS[seen[seen.length - 1]] };
}

describe("the stage link follows the room, not the show", () => {
  it("says connecting until the room is connected", () => {
    const link = watched();
    expect(link.now()).toBe("Connecting to the live stage…");
    link.to(ConnectionState.Connecting);
    expect(link.now()).toBe("Connecting to the live stage…");
    link.to(ConnectionState.Connected);
    expect(link.now()).toBe("Live stage connected");
  });

  it("says a drop while it retries, and lost when it gives up", () => {
    const link = watched();
    link.to(ConnectionState.Connected);
    link.to(ConnectionState.SignalReconnecting);
    expect(link.now()).toBe("Connection dropped · reconnecting…");
    link.to(ConnectionState.Reconnecting);
    expect(link.now()).toBe("Connection dropped · reconnecting…");
    link.to(ConnectionState.Disconnected);
    link.room.emit(RoomEvent.Disconnected, DisconnectReason.SERVER_SHUTDOWN);
    expect(link.now()).toBe("Connection lost · reload the page to rejoin");
  });

  it("reads leaving on purpose (a fresh token) as joining again, not as a lost line", () => {
    const link = watched();
    link.to(ConnectionState.Connected);
    link.to(ConnectionState.Disconnected);
    link.room.emit(RoomEvent.Disconnected, DisconnectReason.CLIENT_INITIATED);
    expect(link.now()).toBe("Connecting to the live stage…");
  });

  it("stops listening when the player goes", () => {
    const link = watched();
    link.stop();
    const before = link.seen.length;
    link.to(ConnectionState.Connected);
    expect(link.seen.length).toBe(before);
  });

  it("a failed token or join is not-connected, never still connecting", () => {
    expect(stageLinkWithError("connecting", true, false)).toBe("not-connected");
    expect(stageLinkWithError("connecting", true, true)).toBe("lost");
    expect(stageLinkWithError("connected", true, true)).toBe("connected");
    expect(stageLinkWithError("connecting", false, false)).toBe("connecting");
  });
});

describe("the player's footer", () => {
  const live = (over: Partial<PublicStageStreamState>): PublicStageStreamState => ({
    eventId: "e", stageId: "main-stage", activeStreamSource: "LIVEKIT_INGRESS", producerStudioSource: "STREAMYARD", streamStatus: "LIVEKIT_INGRESS_LIVE",
    failurePlane: "NONE", fallbackMode: "AUTO_RECOMMENDED", hasEverStarted: true, mainStageAttendeeJoinEnabled: false, breakoutAttendeeCameraEnabled: false, updatedAt: "2026-01-01T00:00:00Z", ...over,
  });
  const footer = (state: PublicStageStreamState) => {
    const html = renderToStaticMarkup(createElement(StagePlayer, { initialState: state, eventId: "e", viewerRole: "attendee" }));
    return /data-testid="stage-footer"[^>]*>([^<]*)</.exec(html)?.[1];
  };

  it("a live show does not make an unconnected browser connected", () => {
    expect(footer(live({}))).toBe("Connecting to the live stage…");
  });

  it("names a backup stream as a backup, and claims no connection for it", () => {
    for (const activeStreamSource of ["CLOUDFLARE_STREAM", "DAILY", "ZOOM"] as const) {
      expect(footer(live({ activeStreamSource, streamStatus: "CLOUDFLARE_STREAM_LIVE" })), activeStreamSource).toBe("Backup stream");
    }
    expect(footer(live({ activeStreamSource: "GOOGLE_MEET", streamStatus: "GOOGLE_MEET_LIVE" }))).toBe("Final backup room active");
  });
});
