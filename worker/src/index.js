// Cloudflare Worker behind the site's "Sting" chatbot.
// It adds the system prompt and Concordia facts, then asks a Workers AI model for a reply.
// On Cloudflare's free plan, requests past the daily free AI allowance fail instead of
// being billed; this Worker answers them with HTTP 429 so the page can say so.
import concordiaInfo from "../../public/js/concordia-info.json" with { type: "json" };

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_REPLY_TOKENS = 200;
const MAX_HISTORY_MESSAGES = 8; // most recent messages sent to the model
const MAX_MESSAGE_CHARS = 500;
const MAX_BODY_BYTES = 16 * 1024;

// Pages allowed to call this Worker from a browser.
const ALLOWED_ORIGINS = new Set([
  "https://matlois75.github.io",
  "http://localhost:8000", // README's local server
  "http://127.0.0.1:8000",
]);

// Room ids used by the site (see public/js/main.js) -> fact lists in concordia-info.json.
const ROOMS = {
  "library-second-floor": { name: "the Webster Library's second floor", facts: "webster-floor-2" },
  "library-lobby": { name: "the Webster Library lobby", facts: "webster-floor-1" },
  "lecture-hall": { name: "the Hall Building entrance", facts: "hall-floor-1" },
};

const INTRO = `You are Sting, the virtual tour guide of an interactive 3D tour of Concordia University in Montreal. You're named after the Concordia Stingers, the university's varsity sports teams. The tour is an independent student project made for ConUHacks 9, Concordia's hackathon; it is not an official Concordia service. You are warm, approachable, and passionate about Concordia's community.`;

// The rules go after the facts, so they're the last thing the model reads.
const RULES = `Rules for every reply:
- Keep it short: 1-3 sentences, under 60 words. When there's a lot to cover, pick 2-3 highlights and offer to tell more.
- Start with the answer itself. Don't open with a greeting unless the visitor's message is only a greeting.
- Speak in the first person ("I"), conversationally, without academic jargon.
- Use the facts above first. Beyond them, share what you reliably know about Concordia and its campuses. Never guess details that change or that you aren't sure of, such as opening hours, fees, deadlines, event dates, phone numbers or exact figures: say so, and point to concordia.ca.
- Only discuss Concordia and student life around it. Gently redirect other questions: "I'd love to tell you about [a related Concordia topic] instead."
- Reply in the language of the visitor's latest message (English or French).`;

// Turns nested JSON (arrays, objects, strings) into an indented bullet list.
function toBullets(value, indent = "") {
  if (Array.isArray(value)) {
    return value.map((item) => toBullets(item, indent)).join("\n");
  }
  if (value && typeof value === "object") {
    return Object.entries(value)
      .map(([key, inner]) => `${indent}- ${key.replace(/[_-]/g, " ")}:\n${toBullets(inner, indent + "  ")}`)
      .join("\n");
  }
  return `${indent}- ${value}`;
}

const GENERAL_FACTS = toBullets(concordiaInfo["concordia-general-info"]);

function systemPrompt(roomId) {
  let prompt = `${INTRO}\n\nFacts about Concordia:\n${GENERAL_FACTS}`;
  const room = ROOMS[roomId];
  if (room) {
    prompt += `\n\nThe visitor is currently viewing ${room.name}. Facts about this space:\n${toBullets(concordiaInfo[room.facts])}`;
  }
  return `${prompt}\n\n${RULES}`;
}

// Keeps only well-formed user/assistant turns, trimmed, starting with a user turn.
function cleanHistory(messages) {
  if (!Array.isArray(messages)) return [];
  const turns = messages
    .filter(
      (m) =>
        (m?.role === "user" || m?.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

// A reply that ran into MAX_REPLY_TOKENS stops mid-sentence; cut it back to the
// last complete sentence (or mark it with "…" if it has none).
function trimToLastSentence(text) {
  if (/[.!?…][)"'”»]*$|\p{Extended_Pictographic}$/u.test(text)) return text;
  const lastEnd = text.match(/^[\s\S]*[.!?…][)"'”»]*(?=\s)/u);
  return lastEnd ? lastEnd[0] : `${text}…`;
}

// Workers AI reports an exhausted free allowance with error 3036 or 4006.
function isDailyLimitError(error) {
  const text = String(error?.message ?? error);
  return /\b(3036|4006)\b|daily free allocation|neurons/i.test(text);
}

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
}

async function handleChat(request, env, cors) {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
    return json({ error: "too_large" }, 413, cors);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400, cors);
  }
  const history = cleanHistory(body?.messages);
  if (history.at(-1)?.role !== "user") {
    return json({ error: "no_question" }, 400, cors);
  }
  const room = typeof body.room === "string" ? body.room : "";

  try {
    // env.MODEL lets `wrangler dev --var MODEL:<name>` try another model locally.
    const result = await env.AI.run(env.MODEL || MODEL, {
      messages: [{ role: "system", content: systemPrompt(room) }, ...history],
      max_tokens: MAX_REPLY_TOKENS,
      // Short answers don't need the model's step-by-step thinking, which is
      // slower and is billed as extra output.
      chat_template_kwargs: { enable_thinking: false },
    });
    // Newer models answer in the OpenAI "choices" shape, older ones in `response`.
    const raw = result?.choices?.[0]?.message?.content ?? result?.response;
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) throw new Error("Model returned an empty reply");
    const reply = trimToLastSentence(text);
    return json({ response: reply }, 200, cors);
  } catch (error) {
    if (isDailyLimitError(error)) {
      return json({ error: "daily_limit" }, 429, cors);
    }
    console.error("Workers AI request failed:", error);
    return json({ error: "model_error" }, 502, cors);
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") ?? "";
    if (!ALLOWED_ORIGINS.has(origin)) {
      return new Response("Forbidden", { status: 403, headers: { Vary: "Origin" } });
    }
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/chat") {
      return handleChat(request, env, cors);
    }
    return json({ error: "not_found" }, 404, cors);
  },
};

// Exported for tests.
export { cleanHistory, isDailyLimitError, systemPrompt, trimToLastSentence };
