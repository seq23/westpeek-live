import { getWorkersAi } from "@/lib/d1/binding";
import type { ModelReply } from "@/services/miles/aiDoor";
import type { Facts } from "@/services/miles/chatFacts";

/**
 * The two free models typed chat may use, and nothing else. Workers AI first: Cloudflare does not
 * train on it (developers.cloudflare.com/workers-ai/platform/data-usage/). Google's free Gemini is
 * second, and its terms let people read what is sent (ai.google.dev/gemini-api/terms), so it gets
 * labels in place of names and companies, or nothing.
 */
export const WORKERS_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
/** Neurons per token for WORKERS_MODEL (Workers AI pricing page). The free allowance is 10,000 a day for the account. */
export const WORKERS_NEURONS = { input: 26_668 / 1_000_000, output: 204_805 / 1_000_000 };
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_KEY = "MILES_GEMINI_API_KEY";
const TIMEOUT_MS = 6_000;

export interface ModelPrompt { system: string; user: string; outputTokens: number; schema: Record<string, unknown> }

/** About four characters to a token; three leaves room. Used to reserve, then replaced by the real count. */
export const tokensFor = (prompt: ModelPrompt) => Math.ceil((prompt.system.length + prompt.user.length) / 3);

export async function callWorkers(prompt: ModelPrompt): Promise<ModelReply> {
  const ai = getWorkersAi();
  if (!ai.binding) throw new Error(ai.inWorker ? "the Workers AI binding is missing" : "no Workers AI outside a Worker");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Workers AI timed out")), TIMEOUT_MS); });
  try {
    const result = (await Promise.race([ai.binding.run(WORKERS_MODEL, {
      messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }],
      max_tokens: prompt.outputTokens,
      temperature: 0,
      response_format: { type: "json_schema", json_schema: prompt.schema },
    }), timeout])) as { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } } | undefined;
    const response = result?.response;
    const text = typeof response === "string" ? response : response ? JSON.stringify(response) : "";
    if (!text) throw new Error("Workers AI returned nothing");
    return { text, inputTokens: result?.usage?.prompt_tokens ?? 0, outputTokens: result?.usage?.completion_tokens ?? 0 };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini's free terms do not allow serving people in the EEA, Switzerland or the UK, so an unknown
 * country is treated as one of them. Without the key the lane does not exist.
 */
const NO_FREE_GEMINI = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB XX T1".split(" "));
export const geminiKeySet = (): boolean => Boolean(process.env[GEMINI_KEY]);
export function geminiAllowed(country: string | undefined): boolean {
  return geminiKeySet() && /^[A-Z][A-Z0-9]$/.test(country || "") && !NO_FREE_GEMINI.has(country || "");
}

/**
 * The words a masked question may be made of. This is not reading what somebody meant: it only
 * decides whether their text may leave. One word outside it (a name, a company, anything unknown)
 * and Gemini is skipped.
 */
const SENDABLE = new Set(("a about after afternoon again ago ai all also am an and any anyone are arrive as ask at available be been before begin behind bring by call can can't check close come coming day did do does don't doors earlier early end ends enter event find finish first for from get give go going green happen happening has have help here hey hi hour hours how i i'm if in into is it it's join just know last late later lineup link live login long many me mic minute minutes miles moderator moderating morning much my name need next night no not now of off ok on one open opens or our out over panel parking password person plug presenting question questions ready replay robot room run running schedule screen see session sessions should show slides so someone soon speak speaker speakers speaking stage start starts still stream table talk tell thank thanks that the then there they thing this time tomorrow today tonight until up us video wait watch we what what's when where where's which while who who's whose why will wifi with work working you your real human bot host access code door seat food water bathroom restroom recording audio sound hear " +
  "a acceso ahora al alguien antes aquí ayuda baño cambio comida cómo con cuando cuándo cuánto de del después día dónde el ella en enlace entrar entro es escenario está están este esto evento falta gracias habla hablan hablar hay hola hora horas hoy humano la las le lista lo los mañana mi micrófono minutos moderador moderadora mucho necesito no noche nos o panel para pantalla persona ponente ponentes por pregunta presento puedo qué que quién quien real sala se sesión si sí soy su sus tarde te tiempo tiene tienen tu tú un una usted va ver video vivo y yo eres ya").split(" "));

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The question with every known name, company, title and room turned into its label; undefined when that is not sure. */
export function maskQuestion(question: string, labels: Facts["labels"]): string | undefined {
  if (/@|\d[\d\s().-]{5,}\d/.test(question)) return undefined;
  const names = labels.flatMap(([value, label]) => [[value, label], ...(label.startsWith("P") ? value.split(" ").filter((part) => part.length > 2).map((part) => [part, label]) : [])]).sort((a, b) => b[0].length - a[0].length);
  let text = question.normalize("NFKC").replace(/[\u2018\u2019]/g, "'");
  const used = new Set<string>();
  for (const [value, label] of names) {
    text = text.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escape(value)}(?![\\p{L}\\p{N}])`, "giu"), (_, before: string) => { used.add(label); return `${before}${label}`; });
  }
  const words = text.match(new RegExp("[\\p{L}\\p{N}']+", "gu")) || [];
  const sure = words.every((word) => used.has(word) || /^\d{1,4}$/.test(word) || SENDABLE.has(word.toLowerCase()));
  return sure ? text : undefined;
}

export async function callGemini(prompt: ModelPrompt): Promise<ModelReply> {
  const key = process.env[GEMINI_KEY];
  if (!key) throw new Error(`${GEMINI_KEY} is not set`);
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
      generationConfig: { maxOutputTokens: prompt.outputTokens, responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "MINIMAL" } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Gemini answered ${response.status}`);
  const body = (await response.json()) as { candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
  const candidate = body.candidates?.[0];
  const text = candidate?.content?.parts?.map((part) => part.text || "").join("") || "";
  if (!text || (candidate?.finishReason && candidate.finishReason !== "STOP")) throw new Error(`Gemini gave no whole answer (${candidate?.finishReason || "nothing"})`);
  return { text, inputTokens: body.usageMetadata?.promptTokenCount ?? 0, outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0 };
}
