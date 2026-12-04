import { childSafe, fitForChild, scriptedReply } from "./shyraq-talk.mjs";
import { RequestError } from "./store.mjs";

/**
 * Free conversation with Shyraq through Gemini Flash.
 *
 * Only the child's question and the story context leave the server: no name, uid, age
 * or account. The key lives in /etc/bookser-data.env (GEMINI_API_KEY) and never reaches
 * the browser. Without a key the route answers 503 and the app falls back to Shyraq's
 * built-in replies (shyraq-talk.mjs, the same rules as here). Each family gets a small daily
 * allowance so a child cannot run up the bill by chatting all evening.
 *
 * Spoken replies: the answer is cut to two sentences and passed through the child filter
 * before it is read aloud; a question the filter stops never reaches the model.
 */
const languages = { ru: "Russian", kk: "Kazakh", en: "English" };
const DAILY_LIMIT = 60;
// Guest sessions are free to create, so a per-family limit alone could be farmed to burn the key.
const GLOBAL_DAILY_LIMIT = Number(process.env.SHYRAQ_CHAT_DAILY_LIMIT) || 3000;

// gemini-2.5-flash answered reliably in Kazakh in testing; the "latest" alias was often overloaded (503).
export function shyraqChat({ apiKey, model = "gemini-2.5-flash", fallback = "gemini-flash-latest", fetcher = fetch, now = () => Date.now() }) {
  const used = new Map();
  return async (uid, body) => {
    if (!apiKey) throw new RequestError(503, "chat-unavailable");
    const language = Object.hasOwn(languages, body.language) ? body.language : null;
    const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
    if (!language || !question) throw new RequestError(400, "invalid-argument");
    const turn = { language, question, title: body.title, page: body.page, word: body.word, scene: body.scene };
    // Nothing to ask a model about: Shyraq hands it to a parent, and it costs no allowance.
    if (!childSafe(question)) return { answer: scriptedReply(turn), scripted: true };
    const day = new Date(now()).toISOString().slice(0, 10);
    const key = uid + "/" + day;
    const count = used.get(key) ?? 0;
    const total = used.get("*/" + day) ?? 0;
    if (count >= DAILY_LIMIT || total >= GLOBAL_DAILY_LIMIT) throw new RequestError(429, "chat-limit");
    if (used.size > 5000) for (const k of used.keys()) if (!k.endsWith(day)) used.delete(k);
    used.set(key, count + 1);
    used.set("*/" + day, total + 1);

    const clip = value => typeof value === "string" ? value.slice(0, 1200) : "";
    const context = [
      body.title && `Story title: ${clip(body.title)}`,
      body.page && `The page the child is reading: ${clip(body.page)}`,
      body.word && `The word the child is on: ${clip(body.word)}`,
      body.scene && `The picture shows: ${clip(body.scene)}`,
    ].filter(Boolean).join("\n");
    const instruction = [
      "You are Shyraq, a small friendly flame who helps children aged 6 to 10 learn to read aloud in the Bookser app.",
      `Always answer in ${languages[language]}, in one or two short, simple sentences a young child understands; the answer is read aloud.`,
      "If asked who or what you are, say you are Shyraq, a little helper flame in the book, not a person; never call yourself a model, a program or an AI.",
      "Be warm and encouraging. Praise effort. If the child is stuck or sad, say they can do it and should not give up.",
      "Talk about the story, words, letters, reading and the picture. Gently bring other topics back to the story.",
      "Never ask for or repeat names, addresses, phone numbers, schools or other personal details.",
      "Never discuss violence, scary, adult or unsafe topics; suggest asking a parent instead.",
      "Use plain text only, no emoji, lists or markdown.",
    ].join(" ");

    const request = JSON.stringify({
      systemInstruction: { parts: [{ text: instruction }] },
      contents: [{ role: "user", parts: [{ text: (context ? context + "\n\n" : "") + "Child: " + question }] }],
      generationConfig: { maxOutputTokens: 120, temperature: .7 },
      safetySettings: ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"]
        .map(category => ({ category, threshold: "BLOCK_LOW_AND_ABOVE" })),
    });
    let response;
    // An overloaded or retired model gets one more chance on the fallback model.
    for (const name of [...new Set([model, fallback].filter(Boolean))]) {
      try {
        response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: request, signal: AbortSignal.timeout(12000),
        });
      } catch { response = undefined; }
      if (response?.ok) break;
    }
    if (!response?.ok) throw new RequestError(503, "chat-unavailable");
    const data = await response.json().catch(() => null);
    const text = data?.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("").trim()
      .replace(/[*_#`>]/g, "").replace(/\s+/g, " ").slice(0, 400);
    if (!text) throw new RequestError(503, "chat-unavailable");
    return { answer: fitForChild(text, turn) };
  };
}
