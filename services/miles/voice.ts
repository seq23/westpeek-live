import type { MilesAskTopic, MilesButton } from "@/types/miles";

/** Miles's fixed words. Safe for the browser. The brand note and the legal floor pin these lines. */
export const MILES_NAME = "Miles";
export const MILES_ROLE = "AI producer";
export const MILES_LABEL = `${MILES_NAME} · ${MILES_ROLE}`;

/** The legal floor's standing line: in every concierge view and every Miles email, word for word. */
export const MILES_STANDING_LINE = "Miles is an AI assistant and can't agree to prices, packages, schedule changes or any terms. Only Scooter or Sequoia can, in writing.";

export const MILES_FIRST_MESSAGE = "Hi, I'm Miles, West Peek's AI producer. I'm an AI assistant, not a person. I can help with start times, join links and what's in your package. Want a person? Tap Talk to a person.";

export const MILES_BUTTONS: Array<{ button: MilesButton; label: string }> = [
  { button: "start_time", label: "When does it start?" },
  { button: "join", label: "How do I join?" },
  { button: "package", label: "What's in my package?" },
  { button: "person", label: "Talk to a person" },
];

export const MILES_TOPICS: Array<{ topic: MilesAskTopic; label: string }> = [
  { topic: "question", label: "A question or a request" },
  { topic: "broken", label: "Something isn't working" },
  { topic: "legal", label: "Legal, press or recording" },
];

export const MAX_NOTE_LENGTH = 600;
