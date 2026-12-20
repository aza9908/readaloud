import test from "node:test";
import assert from "node:assert/strict";
import {safeTalkReport} from "../src/lib/talkEvent.ts";

for (const language of ["ru","kk","en"]) {
  const required = {cause: "ok", language};
  test(language + " · unlisted fields, nested data and unknown codes cannot leave the device", () => {
    const actual = safeTalkReport({...required, transcript: "marker", voice: [1,2], uid: "marker", code: "marker",
      listenMs: {value: "marker"}, chatMs: -2, hasPage: "marker", historyTurns: Infinity});
    assert.deepEqual(actual, {...required, code:"other"});
    assert.equal(safeTalkReport({...required, cause: "marker"}), null);
    assert.equal(safeTalkReport({...required, language: "xx"}), null);
  });
  test(language + " · preserve known fields and match server bounds", () => {
    const input = {...required, code: "network", listenMs: 0, speechMs: 22, transcribeMs: 222,
      chatMs: 1.9, turnaroundMs: 9999999, historyTurns: 14, hasPage: false};
    assert.deepEqual(safeTalkReport(input), {...input, chatMs: 2, turnaroundMs: 120000, historyTurns: 12});
  });
}
