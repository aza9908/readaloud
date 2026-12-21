import { publicMaterials } from "./publicMaterials.mjs";
import { childSafe } from "./shyraq-talk.mjs";
import { shyraqChat } from "./shyraqChat.mjs";
import { retellService } from "./retell.mjs";

// One server-only route for conversation, word explanations and reading comprehension.
// No client-controlled URL, model, headers, tools or persistent provider conversation.
export const READING_MODEL = "gpt-5.4-mini";

function strictSchema({ type, properties, items, propertyOrdering, ...fields }) {
  const result = { type: type.toLowerCase(), ...fields };
  if (items) result.items = strictSchema(items);
  if (properties) {
    result.properties = Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, strictSchema(value)]));
    result.additionalProperties = false;
    result.required = Object.keys(properties);
  }
  return result;
}

// A best-effort filter before even the moderation request. This is NOT a substitute for ZDR.
function safeText(s) {
  if (typeof s !== "string" || !childSafe(s)) return false;
  const text = s.normalize("NFKC").replace(/[\u200b-\u200f\ufeff]/gu, "");
  return !/(?:https?:|www\.|[\w.-]+@[\w.-]+\.|(?:\d[\s().-]*){8}|меня зовут\s|менің атым\s|my name is\s|i live at\s|я живу на\s)/iu.test(text);
}

function valid(value, schema) {
  switch (schema.type) {
    case "object":
      return !!value && typeof value === "object" && !Array.isArray(value)
        && Object.keys(value).length === schema.required.length
        && schema.required.every(k => Object.hasOwn(value, k) && valid(value[k], schema.properties[k]));
    case "array":
      return Array.isArray(value) && value.length >= (schema.minItems ?? 0) && value.length <= (schema.maxItems ?? 64)
        && value.every(item => valid(item, schema.items));
    case "integer": return Number.isSafeInteger(value) && (!schema.enum || schema.enum.includes(value));
    case "string": return safeText(value) && value.length <= 2000 && (!schema.enum || schema.enum.includes(value));
    default: return false;
  }
}

export function miniProvider({ apiKey, transport = fetch, report = () => {} }) {
  if (!apiKey?.trim()) throw new Error("missing-reading-key");

  async function post(endpoint, body, signal) {
    try {
      const response = await transport("https://api.openai.com/v1/" + endpoint, {
        method: "POST", redirect: "error", signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
        body: JSON.stringify(body),
      });
      if (response.ok) return await response.json();
    } catch { /* Don't expose transport exceptions, request text or headers. */ }
    throw new Error("reading-service-unavailable");
  }

  async function moderate(input, signal) {
    const result = await post("moderations", { model: "omni-moderation-latest", input }, signal);
    if (result?.results?.length !== 1 || result.results[0]?.flagged !== false) throw new Error("reading-blocked");
  }

  return Object.freeze({
    async json({ system, turns, schema, budget, timeout }) {
      // One deadline for all three requests, including safety checks.
      const signal = AbortSignal.timeout(timeout);
      const shape = strictSchema(schema);
      const input = turns.map(({ role, parts }) => ({
        role: role === "model" ? "assistant" : "user",
        content: parts.map(part => part.text).join(" "),
      }));
      if (!input.length || !input.every(turn => safeText(turn.content))) throw new Error("reading-blocked");
      await moderate(input.map(turn => turn.content).join("\n"), signal);
      const result = await post("responses", {
        model: READING_MODEL, store: false, reasoning: { effort: "none" }, max_output_tokens: budget,
        instructions: system, input,
        text: { format: { type: "json_schema", name: "bookser", schema: shape, strict: true } },
      }, signal);
      if (result?.usage) report({
        input: result.usage.input_tokens || 0, cached: result.usage.input_tokens_details?.cached_tokens || 0,
        output: result.usage.output_tokens || 0,
      });
      if (result?.status !== "completed" || !Array.isArray(result.output)) throw new Error("reading-incomplete");
      const messages = result.output.filter(item => item.type === "message");
      const parts = messages[0]?.content;
      if (messages.length !== 1 || parts?.length !== 1 || parts[0].type !== "output_text") throw new Error("reading-refused");
      const raw = parts[0].text;
      let value;
      try { value = JSON.parse(raw); } catch { throw new Error("reading-invalid"); }
      if (!valid(value, shape)) throw new Error("reading-invalid");
      await moderate(raw, signal);
      return value;
    },
  });
}

// Client data never has a route to the model, including old app versions and stale
// ZDR configuration. Only the editorial service has a provider. No Gemini fallback.
export function configuredReadingServices(env, counters = () => undefined, transport = fetch) {
  const provider = env.BOOKSER_PUBLIC_MATERIALS === "1" && env.OPENAI_API_KEY?.trim()
    ? miniProvider({apiKey:env.OPENAI_API_KEY,transport}) : undefined;
  const material = publicMaterials(provider,counters("material_allowance"));
  const local = retellService({counters:counters("retell_allowance")});
  return {
    chat: shyraqChat({ localOnly:true, counters:counters("chat_allowance") }),
    retell: (uid,route,body) => route === "material" ? material(uid,body) : local(uid,route,body),
  };
}
