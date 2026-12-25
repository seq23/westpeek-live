"use client";
import { useEffect, useState, useTransition } from "react";
import { Room, RoomEvent } from "livekit-client";
import { AttendeeStageControls } from "@/components/video/AttendeeStageControls";
import type { PublicStageStreamState } from "@/types/stageStream";
import { CloudflareStreamFallbackStagePlayer } from "@/components/video/CloudflareStreamFallbackStagePlayer";
import { DailyFallbackStagePlayer } from "@/components/video/DailyFallbackStagePlayer";
import { GoogleMeetFallbackStagePlayer } from "@/components/video/GoogleMeetFallbackStagePlayer";
import { LiveKitIngressStagePlayer } from "@/components/video/LiveKitIngressStagePlayer";
import { StagePreStreamCard } from "@/components/video/StagePreStreamCard";
import { StageSwitchingOverlay } from "@/components/video/StageSwitchingOverlay";
import { ZoomEmbeddedRoom } from "@/components/video/ZoomEmbeddedRoom";
import { useStagePlayerPreferences } from "@/components/video/useStagePlayerPreferences";
import { StageSoundToggle } from "@/components/video/StageSoundToggle";
import { useAttendeeStageStatus, type AttendeeStageStatusSnapshot } from "@/components/video/useAttendeeStageStatus";
import { notifyServerBuildId } from "@/components/system/BuildVersionWatchdog";
import { stageHidesProductionFeed, stageIsLive, stageShowEnded, stageShowsPreStream, stageSourceChoice, stageSourceLabel } from "@/lib/video/stageLiveState";
import { switchStageSourceAction } from "@/lib/actions/goLiveActions";
import { TAKES_STREAMYARD_OFF } from "@/components/stage/StageSourceSwitch";
import { pagePoll } from "@/lib/ui/pagePoll";
import { STAGE_LINK_WORDS, type StageLink } from "@/lib/video/stageLink";

interface StagePlayerProps {
  /** A sample event: nothing is waiting to go live, so the waiting screen says so. */
  sample?: boolean;
  initialState: PublicStageStreamState;
  eventId: string;
  /** Used where a room shows a name: the Zoom embed's own label, and the Meet "we have moved" panel. */
  eventName?: string;
  stageId?: string;
  viewerRole?: "attendee" | "producer" | "operator" | "crew" | "admin";
  displayName?: string;
  profileId?: string;
  /** The registered attendee's own stage status as rendered on the server; the player polls it from there. */
  initialStageStatus?: AttendeeStageStatusSnapshot;
  /** May go live (owner, operator, go_live crew), checked on the server; the token route and the switch check again. */
  host?: boolean;
}

/** A host needs nobody's approval to be on camera; the server still mints the grant. */
const HOST_GRANT = { canPublishAudio: true, canPublishVideo: true, status: "host" };

function isBackendViewer(role: StagePlayerProps["viewerRole"]) {
  return ["producer", "operator", "crew", "admin"].includes(role || "attendee");
}

function attendeeOverlayMessage(state: PublicStageStreamState) {
  if (state.activeStreamSource === "GOOGLE_MEET") return "Opening the final backup room...";
  return "Refreshing the live stream. Please stay on this page...";
}

export function StagePlayer({ initialState, eventId, eventName, stageId = "main-stage", viewerRole = "attendee", displayName = "Attendee", profileId, initialStageStatus, host = false, sample = false }: StagePlayerProps) {
  const [state, setState] = useState(initialState);
  const stageStatus = useAttendeeStageStatus(eventId, stageId, initialStageStatus, !host && viewerRole === "attendee" && Boolean(profileId));
  const publishGrant = host ? HOST_GRANT : viewerRole === "attendee" && profileId && stageStatus ? { canPublishAudio: stageStatus.canPublishAudio, canPublishVideo: stageStatus.canPublishVideo, status: stageStatus.status, reason: stageStatus.reason } : undefined;
  // The attendee's LiveKit Room lives here, above the player variants, so the on-stage control bar
  // (and anything it has turned on) survives the pre-stream card and provider switches.
  // One Room for every viewer, approved to speak or not, so the sound control has something to
  // call startAudio() on: on a phone the browser will not start audio without a user gesture, and
  // without that call the first tap of the sound button did nothing (the owner, 16 Sep 2026).
  const [attendeeRoom, setAttendeeRoom] = useState<Room | undefined>();
  useEffect(() => {
    const instance = new Room();
    setAttendeeRoom(instance);
    return () => { void instance.disconnect(); };
  }, []);
  // The browser's own verdict on whether audio may play, not our preference.
  const [audioBlocked, setAudioBlocked] = useState(false);
  useEffect(() => {
    if (!attendeeRoom) return;
    const sync = () => setAudioBlocked(!attendeeRoom.canPlaybackAudio);
    sync();
    attendeeRoom.on(RoomEvent.AudioPlaybackStatusChanged, sync);
    return () => { attendeeRoom.off(RoomEvent.AudioPlaybackStatusChanged, sync); };
  }, [attendeeRoom]);
  const [isPending, startTransition] = useTransition();
  // What this browser's own connection is doing, told by the LiveKit player. Not the show's state.
  const [link, setLink] = useState<StageLink>("connecting");
  const backendViewer = isBackendViewer(viewerRole);
  const defaultMuted = backendViewer;
  const { preferences, setMuted, setVolume, rememberSource } = useStagePlayerPreferences(defaultMuted);
  // Nobody should have to press anything to hear the show. We ASK for unmuted playback the moment
  // the room exists; where the browser allows it (a repeat visit, a desktop, an origin the viewer
  // has interacted with) sound just starts. Mobile Safari and Chrome usually refuse on a first
  // visit — the video still plays, audio does not, and canPlaybackAudio tells us so. Then the icon
  // shows muted with "Tap for sound", and THAT tap is the gesture: it unmutes and calls startAudio
  // in the same handler, so one press is enough. It used to take two (the owner, 16 Sep 2026).
  useEffect(() => {
    if (!attendeeRoom || preferences.muted) return;
    void attendeeRoom.startAudio().catch(() => { /* blocked until a gesture; the icon says so */ });
  }, [attendeeRoom, preferences.muted]);
  const soundOff = preferences.muted || audioBlocked;
  async function toggleSound() {
    if (!soundOff) { setMuted(true); return; }
    setMuted(false);
    try { await attendeeRoom?.startAudio(); } catch { /* a fallback provider has no Room: unmuting is the whole fix */ }
  }
  useEffect(() => { rememberSource(state.activeStreamSource); }, [state.activeStreamSource, rememberSource]);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const polling = pagePoll(async (signal) => {
      try {
        const response = await fetch(`/api/video/stage-stream-state?eventId=${encodeURIComponent(eventId)}&stageId=${encodeURIComponent(stageId)}${backendViewer ? "&view=operator" : ""}`, { signal });
        const json = await response.json();
        if (!cancelled && json.ok) { setState(json.state); notifyServerBuildId(json.buildId); }
      } catch {}
    });
    const hydrate = polling.run;
    void hydrate();
    const interval = window.setInterval(hydrate, 10_000);
    return () => { cancelled = true; polling.stop(); window.clearInterval(interval); };
  }, [eventId, stageId, backendViewer, refreshTick]);

  /** The host's "Go live with my camera": the same server switch as the Go-live card, then a fresh read. */
  async function hostGoLive() {
    const form = new FormData();
    form.set("eventId", eventId);
    form.set("stageId", stageId);
    form.set("source", "CAMERAS");
    try {
      const result = await switchStageSourceAction(null, form);
      if (result.ok) setRefreshTick((tick) => tick + 1);
      return result;
    } catch {
      return { ok: false, message: "The stage could not be switched just now. Nothing went live." };
    }
  }

  function requestServerFallback(signal: "attendee_livekit_disconnect_after_started" | "cloudflare_stream_failed" | "daily_failed" | "zoom_failed", reason: string) {
    void (async () => {
      try {
        const response = await fetch(`/api/video/stage-stream-state?eventId=${encodeURIComponent(eventId)}&stageId=${encodeURIComponent(stageId)}${backendViewer ? "&view=operator" : ""}`);
        const json = await response.json();
        if (json.ok && json.state?.activeStreamSource !== state.activeStreamSource) {
          startTransition(() => setState(json.state));
          return;
        }
      } catch {}
      startTransition(() => setState((current) => ({ ...current, streamStatus: current.activeStreamSource === "GOOGLE_MEET" ? "SWITCHING_TO_GOOGLE_MEET" : "LIVEKIT_DEGRADED", failurePlane: signal === "attendee_livekit_disconnect_after_started" ? "LIVEKIT_DISTRIBUTION" : current.failurePlane, fallbackRecommendation: `Connection issue detected: ${reason}. Waiting for server-confirmed fallback state.`, updatedAt: new Date().toISOString() })));
    })();
  }

  // The same rule the venue menu reads (lib/video/stageLiveState), so the two never disagree.
  const shouldShowPreStream = stageShowsPreStream(state);
  const switching = isPending || /^SWITCHING_TO_/.test(state.streamStatus);
  const ended = stageShowEnded(state);
  const cameraLive = state.streamStatus === "LIVEKIT_CAMERAS_LIVE";
  const streamYardLive = stageSourceChoice(state) === "STREAMYARD" && state.activeStreamSource === "LIVEKIT_INGRESS" && stageIsLive(state);
  const player = ended ? (
      <div className="wpl-as-authored flex aspect-video flex-col items-center justify-center rounded-3xl bg-slate-900 p-8 text-center text-white" data-testid="stage-ended-card">
        <p className="text-lg font-black">This show has ended</p>
        <p className="mt-2 text-sm text-slate-300">Thanks for watching.</p>
      </div>
    )
    : shouldShowPreStream ? <StagePreStreamCard sample={sample} />
    : state.activeStreamSource === "CLOUDFLARE_STREAM" ? <CloudflareStreamFallbackStagePlayer playbackUrl={state.cloudflareStreamPlaybackUrl} />
    : state.activeStreamSource === "DAILY" ? <DailyFallbackStagePlayer eventId={eventId} roomId={stageId} displayName={displayName} muted={preferences.muted} volume={preferences.volume} />
    : state.activeStreamSource === "ZOOM" ? <ZoomEmbeddedRoom config={{ providerMode: "zoom_embedded", roomKind: "stage", roomLabel: eventName || "West Peek Live! Backup Room", displayName, zoomMeetingNumber: state.zoomMeetingNumber, zoomMeetingPassword: state.zoomMeetingPasscode, attendeeSafeStatus: "opening" }} eventId={eventId} userName={displayName} />
    : state.activeStreamSource === "GOOGLE_MEET" ? <GoogleMeetFallbackStagePlayer fallbackUrl={state.googleMeetFallbackUrl} eventName={eventName} />
    : <LiveKitIngressStagePlayer eventId={eventId} roomId={stageId} displayName={displayName} muted={preferences.muted} volume={preferences.volume} publishGrant={publishGrant} room={attendeeRoom} tokenRole={host ? "host" : "attendee"} onLinkChange={setLink} hideFeed={stageHidesProductionFeed(state)} cameraShow={stageSourceChoice(state) === "CAMERAS" || cameraLive} onIngressDropAfterLive={(reason) => requestServerFallback("attendee_livekit_disconnect_after_started", reason)} />;

  return (
    <div className="wpl-as-authored relative rounded-3xl bg-slate-950" data-testid="stage-player" data-active-stream-source={state.activeStreamSource} data-stream-status={state.streamStatus}>
      {switching ? <StageSwitchingOverlay message={backendViewer ? `${state.activeStreamSource.replaceAll("_", " ")} transition in progress...` : attendeeOverlayMessage(state)} /> : null}
      <div className="relative">
        {player}
        {/* A sample's waiting screen has nothing to hear unless this person is on stage, and the button sat over its words.
            A registered guest carries a grant too, with both switches off, so the switches are what is read. */}
        {sample && shouldShowPreStream && !(publishGrant?.canPublishAudio || publishGrant?.canPublishVideo) ? null : <StageSoundToggle soundOff={soundOff} needsGesture={audioBlocked && !preferences.muted} onToggle={toggleSound} />}
      </div>
      {publishGrant && !ended ? <div className="px-3 pt-3"><AttendeeStageControls room={attendeeRoom} grant={publishGrant} goLive={host && !cameraLive ? hostGoLive : undefined} goLiveNote={host && streamYardLive ? TAKES_STREAMYARD_OFF : undefined} /></div> : null}
      <div className="flex items-center justify-between gap-3 rounded-b-3xl border-t border-white/10 bg-slate-950 px-4 py-3 text-xs text-slate-300">
        <span data-testid="stage-footer" aria-live="polite">{backendViewer || host ? `Source: ${stageSourceLabel(state)} · Status: ${state.streamStatus}` : ended ? "Show ended" : shouldShowPreStream ? (sample ? "Sample event · no live video" : "Starts soon") : state.activeStreamSource === "GOOGLE_MEET" ? "Final backup room active" : state.activeStreamSource === "LIVEKIT_INGRESS" ? STAGE_LINK_WORDS[link] : "Backup stream"}</span>
        {/* Secondary. On a phone the OS volume is what people actually use, so this is desktop only
            and the mute icon on the picture is the control that matters. */}
        <input aria-label="Stage player volume" type="range" min="0" max="1" step="0.05" value={preferences.volume} onChange={(e) => setVolume(Number(e.target.value))} className="hidden w-24 sm:block" />
      </div>
    </div>
  );
}
