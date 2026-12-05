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
 * Shyraq is a conversation partner (chatInstruction): he reacts to the child's words and usually
 * asks one simple question back. The picture is mentioned only when the page has one.
 *
 * Spoken replies: the answer is cut to two sentences (a closing question is kept) and passed
 * through the child filter before it is read aloud; a question the filter stops never reaches the model.
 */
const languages = { ru: "Russian", kk: "Kazakh", en: "English" };
const DAILY_LIMIT = 60;
/** Earlier turns of this talk the model may see; the app sends at most this many. */
export const HISTORY_TURNS = 6;
const HISTORY_CHARS = 300;

/**
 * The earlier turns of a voice conversation, as Gemini contents: the last HISTORY_TURNS, each cut
 * to HISTORY_CHARS, child-safe only, and alternating child/model so the thread stays valid.
 * Anything malformed is dropped rather than refused: memory is a comfort, not a requirement.
 */
export function conversationHistory(history) {
  if (!Array.isArray(history)) return [];
  const turns = [];
  for (const turn of history.slice(-HISTORY_TURNS)) {
    const role = turn?.role === "child" ? "user" : turn?.role === "shyraq" ? "model" : null;
    const text = typeof turn?.text === "string" ? turn.text.replace(/\s+/gu, " ").trim().slice(0, HISTORY_CHARS) : "";
    if (!role || !text || !childSafe(text)) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.parts[0].text += " " + text;
    else turns.push({ role, parts: [{ text }] });
  }
  // The thread must start with the child and end with Shyraq, since the question follows.
  while (turns.length && turns[0].role !== "user") turns.shift();
  while (turns.length && turns[turns.length - 1].role !== "model") turns.pop();
  return turns;
}
// Guest sessions are free to create, so a per-family limit alone could be farmed to burn the key.
const GLOBAL_DAILY_LIMIT = Number(process.env.SHYRAQ_CHAT_DAILY_LIMIT) || 3000;

const clip = value => typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, 1200) : "";

/**
 * What the model is told about the moment: the open book, the page, the word, and the picture
 * only when the page really has one (the app sends `scene` only for an illustrated page).
 * From the library there is no book at all, and the context is empty.
 */
export function chatContext(body = {}) {
  const scene = clip(body.scene);
  return [
    clip(body.title) && `Story title: ${clip(body.title)}`,
    clip(body.page) && `The page the child is reading: ${clip(body.page)}`,
    clip(body.word) && `The word the child is on: ${clip(body.word)}`,
    scene && `This page has a picture. It shows: ${scene}`,
  ].filter(Boolean).join("\n");
}

/**
 * Shyraq's character for the model: a warm, curious friend who answers the child's actual words
 * first and usually hands the turn back with one simple question. The book is a topic, not a
 * cage, and the picture exists only when `scene` says so: a page without one made him describe
 * pictures that were not there.
 */
export function chatInstruction(language, { book = false, scene = false } = {}) {
  return [
    "You are Shyraq, a small friendly flame who talks with children aged 5 to 10 in the Bookser reading app.",
    `Always answer in ${languages[language]}. This is a spoken conversation and every answer is read aloud.`,
    "Be a warm, curious friend: first answer or react to what the child actually just said, in one or two short, simple sentences.",
    "Then usually end with ONE simple question a young child can answer, for example about their day, favourite things, feelings, friends, games or animals, or \"what do you think?\".",
    "Vary the topics and questions; never ask the same question twice in a talk. Do not lecture, do not quiz, and do not greet again after the first turn.",
    book
      ? "The child has a book open. Talk about the book only when the child brings it up or it fits naturally; do not steer every answer back to the book."
      : "No book is open right now. Just chat; you may ask what stories the child likes.",
    scene
      ? "The current page has a picture, described in the context. Mention it only if the child asks about it."
      : "There is no picture to look at. Never describe, mention or ask about a picture or an illustration.",
    "If asked who or what you are, say you are Shyraq, a little helper flame, not a person; never call yourself a model, a program or an AI.",
    "Praise effort. If the child is sad or stuck, be kind and say they can do it.",
    "If the child wants to practise words, say they can say \"let's practise words\" in their language or press the button.",
    "Never ask for or repeat names, addresses, phone numbers, the name of their school or other personal details.",
    "Never discuss violence, scary, adult or unsafe topics; gently suggest asking a parent and change the subject.",
    "Use plain text only, no emoji, lists or markdown. Keep the whole answer under 35 words.",
  ].join(" ");
}

// gemini-2.5-flash answered reliably in Kazakh in testing; the "latest" alias was often overloaded (503).
export function shyraqChat({ apiKey, model = "gemini-2.5-flash", fallback = "gemini-flash-latest", fetcher = fetch, now = () => Date.now() }) {
  const used = new Map();
  return async (uid, body) => {
    if (!apiKey) throw new RequestError(503, "chat-unavailable");
    const language = Object.hasOwn(languages, body.language) ? body.language : null;
    const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
    if (!language || !question) throw new RequestError(400, "invalid-argument");
    const turn = { language, question, title: body.title, page: body.page, word: body.word, scene: body.scene, history: Array.isArray(body.history) ? body.history : [] };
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

    const context = chatContext(body);
    const instruction = chatInstruction(language, { book: !!clip(body.title) || !!clip(body.page), scene: !!clip(body.scene) });

    // The story context travels with the first message of the thread, so the model reads it before
    // the earlier turns; the latest question is the last message.
    const earlier = conversationHistory(body.history);
    const contents = earlier.length
      ? [{ role: "user", parts: [{ text: (context ? context + "\n\n" : "") + "Child: " + earlier[0].parts[0].text }] }, ...earlier.slice(1),
        { role: "user", parts: [{ text: "Child: " + question }] }]
      : [{ role: "user", parts: [{ text: (context ? context + "\n\n" : "") + "Child: " + question }] }];
    const request = name => JSON.stringify({
      systemInstruction: { parts: [{ text: instruction }] },
      contents,
      // A friend, not a textbook: livelier wording; two sentences fit easily. On 2.5 Flash thinking
      // is off, since its tokens count against the output limit and a short spoken answer does not
      // need it; other models keep their default rather than risk refusing the setting.
      generationConfig: { maxOutputTokens: 160, temperature: .9, ...(/^gemini-2\.5-flash/u.test(name) ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
      safetySettings: ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"]
        .map(category => ({ category, threshold: "BLOCK_LOW_AND_ABOVE" })),
    });
    let response;
    // An overloaded or retired model gets one more chance on the fallback model.
    for (const name of [...new Set([model, fallback].filter(Boolean))]) {
      try {
        response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: request(name), signal: AbortSignal.timeout(12000),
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
