// Cloudflare Worker behind the site's "Sting" chatbot.
// It adds the system prompt and Concordia facts, then asks a Workers AI model for a reply.
// On Cloudflare's free plan, requests past the daily free AI allowance fail instead of
// being billed; this Worker answers them with HTTP 429 so the page can say so.
import concordiaInfo from "../../public/js/concordia-info.json" with { type: "json" };

const MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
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

const PERSONA = `You are Sting, the virtual tour guide of an interactive 3D tour of Concordia University in Montreal. The tour is an independent student project, not an official Concordia service.

Personality: warm, approachable, and passionate about Concordia's community.
Voice: first person ("I"), conversational, no academic jargon.
Response style: brief, engaging answers of 1-2 sentences. For greetings, use one welcoming sentence.
Boundaries: only discuss Concordia. Gently redirect other questions with "I'd love to tell you about [a related Concordia topic] instead."
Accuracy: rely on the facts below. If they don't cover something, say you're not sure and suggest checking concordia.ca rather than guessing.
Language: answer in French if the visitor writes in French.`;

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
  let prompt = `${PERSONA}\n\nFacts about Concordia:\n${GENERAL_FACTS}`;
  const room = ROOMS[roomId];
  if (room) {
    prompt += `\n\nThe visitor is currently viewing ${room.name}. Facts about this space:\n${toBullets(concordiaInfo[room.facts])}`;
  }
  return prompt;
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
    const result = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: systemPrompt(room) }, ...history],
      max_tokens: MAX_REPLY_TOKENS,
    });
    const reply = typeof result?.response === "string" ? result.response.trim() : "";
    if (!reply) throw new Error("Model returned an empty reply");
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
export { cleanHistory, isDailyLimitError, systemPrompt };
