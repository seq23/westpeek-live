import { ConnectionState, DisconnectReason, RoomEvent, type Room } from "livekit-client";

/**
 * What THIS browser's connection to the live room is doing.
 *
 * The stage footer used to read the show's state alone, so it said "Live stage connected" the moment
 * the show was live: while the browser was still joining, and after its connection had dropped. The
 * show being live and this browser being connected are two different facts.
 */
export type StageLink = "connecting" | "connected" | "reconnecting" | "lost" | "not-connected";

export const STAGE_LINK_WORDS: Record<StageLink, string> = {
  connecting: "Connecting to the live stage…",
  connected: "Live stage connected",
  reconnecting: "Connection dropped · reconnecting…",
  lost: "Connection lost · reload the page to rejoin",
  "not-connected": "Not connected · reload the page to try again",
};

/** Reports the room's link, now and on every change. Returns the way to stop. */
export function watchStageLink(room: Room, onLink: (link: StageLink) => void): () => void {
  let everConnected = false;
  const read = (state: ConnectionState) => {
    if (state === ConnectionState.Connected) everConnected = true;
    if (state === ConnectionState.Connected) return onLink("connected");
    if (state === ConnectionState.Connecting) return onLink("connecting");
    if (state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting) return onLink("reconnecting");
    onLink(everConnected ? "lost" : "connecting");
  };
  // Leaving on purpose (a fresh token after the crew approves someone) is a rejoin, not a lost line.
  const left = (reason?: DisconnectReason) => {
    if (reason === DisconnectReason.CLIENT_INITIATED) onLink("connecting");
  };
  read(room.state);
  room.on(RoomEvent.ConnectionStateChanged, read);
  room.on(RoomEvent.Disconnected, left);
  return () => {
    room.off(RoomEvent.ConnectionStateChanged, read);
    room.off(RoomEvent.Disconnected, left);
  };
}

/**
 * The room's link plus what only the player knows: a token or join that failed leaves the room
 * "disconnected" for good, which must not read as still connecting.
 */
export function stageLinkWithError(link: StageLink, failed: boolean, hadStarted: boolean): StageLink {
  if (!failed || link === "connected") return link;
  return hadStarted ? "lost" : "not-connected";
}
