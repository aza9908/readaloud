import { readFile, rename, writeFile } from "node:fs/promises";

// Only the published script is sent to ElevenLabs. Live reading stays with Bookser.
const lines = JSON.parse(await readFile(new URL("../src/lib/guideLines.json", import.meta.url), "utf8"));
const language = process.argv[2] ?? "ru";
const apiKey = process.env.ELEVENLABS_API_KEY;
const voice = process.env["ELEVENLABS_GUIDE_VOICE_" + language.toUpperCase()];
if (!Object.hasOwn(lines, language) || !apiKey || !voice || !/^[a-zA-Z0-9_-]{10,48}$/u.test(voice)) {
  throw new Error("Set ELEVENLABS_API_KEY and ELEVENLABS_GUIDE_VOICE_RU, _KK or _EN for the selected language.");
}

const response = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + voice + "?output_format=mp3_44100_128", {
  method: "POST",
  headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
  body: JSON.stringify({ text: lines[language].intro, model_id: "eleven_v3", language_code: language }),
  signal: AbortSignal.timeout(60000),
});
if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) {
  throw new Error("ElevenLabs returned " + response.status + " while rendering the introduction");
}
const file = new URL("../src/assets/guide/" + language + "-intro.mp3", import.meta.url);
const pending = new URL(file.href + ".next");
await writeFile(pending, Buffer.from(await response.arrayBuffer()));
await rename(pending, file);
console.log("Updated the " + language + " Bookser introduction.");
