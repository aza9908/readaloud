// Which engine live reading starts on, per language. Pure, so the gate is covered by node tests.
import type { Language } from "./types";

/**
 * True when reading in this language should start on the speech server (GigaAM with the page
 * words as hotwords) when the server is enabled for the family.
 *  - Kazakh: always, there is no usable browser recogniser.
 *  - English: always. The browser and on-device recognisers know nothing of the page, so the
 *    cursor stalled on English; the server biases its decoder towards the words being read.
 *    `serverDown`: the server already failed in this tab, so English stays on the device.
 *  - Russian: on the Bookser server build only (the website keeps its on-device model).
 */
export function prefersServerReading(language: Language, { localData, serverDown = false }: { localData: boolean; serverDown?: boolean }) {
  if (language === "kk") return true;
  if (language === "en") return !serverDown;
  return localData;
}

/**
 * May reading go on with the browser or on-device recogniser once the server failed twice?
 * English only: its device model is small (40 MB), while the Russian one would mean a download of
 * hundreds of megabytes mid-book, and Kazakh has none.
 */
export const fallsBackFromServer = (language: Language) => language === "en";

/** Session flag: the speech server failed in this tab for this language. */
export const serverDownKey = (language: Language) => "bookser.reading-server-down." + language;
