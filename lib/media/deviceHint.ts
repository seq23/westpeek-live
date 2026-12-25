/** Why a camera or microphone did not start, in words a person can act on. */
export function deviceHint(error: unknown, device: "camera" | "microphone") {
  if (typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia) return `This browser cannot use a ${device} here. Open this page in Safari or Chrome.`;
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return `Your browser blocked the ${device}. On iPhone Safari: tap aA in the address bar → Website Settings → ${device === "camera" ? "Camera" : "Microphone"} → Allow, then tap again. On desktop, click the camera icon in the address bar.`;
  if (name === "NotFoundError" || name === "OverconstrainedError") return `No ${device} was found on this device.`;
  if (name === "NotReadableError") return `Another app is using the ${device}. Close it and try again.`;
  return error instanceof Error ? error.message : `The ${device} could not be started.`;
}
