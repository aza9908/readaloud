const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");

const worker = join(__dirname, "../../server/deploy/reading-stream.py");
const available = process.platform !== "win32" && ["python3", "cc"].every(tool =>
  spawnSync(tool, ["--version"]).status === 0);

// A tiny ABI double runs through the actual pipes, ctypes signatures and
// endpoint handling without adding a speech model to the unit-test runner.
const fixture = String.raw`
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
static int loaded, active;
void vosk_set_log_level(int level) { if (level >= 0) abort(); }
void *vosk_model_new(const char *path) {
    if (!strstr(path, "/kk/model") || loaded++) return NULL;
    return &loaded;
}
void vosk_model_free(void *model) { if (active || model != &loaded) abort(); }
void *vosk_recognizer_new(void *model, float rate) {
    if (rate != 16000 || model != &loaded) return NULL;
    active++;
    return calloc(1, sizeof(int));
}
void vosk_recognizer_free(void *ptr) { active--; free(ptr); }
int vosk_recognizer_accept_waveform(int *n, const char *pcm, int bytes) {
    if (bytes < 2 || pcm[0] != 0) return -1;
    if (pcm[1] == 9) { fprintf(stderr, "PRIVATE"); return -1; }
    return ++*n == 3;
}
const char *vosk_recognizer_partial_result(int *n) {
    return *n == 1 ? "{\"partial\":\"күн\"}" : "{\"partial\":\"күн шықты\"}";
}
const char *vosk_recognizer_result(int *n) { *n = 0; return "{\"text\":\"күн шықты\"}"; }
const char *vosk_recognizer_final_result(int *n) { return vosk_recognizer_result(n); }
`;

test("stream worker isolates recognizers, reuses a model and keeps native errors private",
  { skip: !available && "requires POSIX, python3 and cc" }, t => {
    const tmp = mkdtempSync(join(tmpdir(), "reading-stream-"));
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    const lib = join(tmp, "stub.so");
    const cc = spawnSync("cc", ["-x", "c", "-fPIC", process.platform === "darwin" ? "-dynamiclib" : "-shared", "-o", lib, "-"],
      { input: fixture, encoding: "utf8" });
    assert.equal(cc.status, 0, cc.stderr);
    const start = sid => ({ sid, op: "start", language: "kk" });
    const audio = (sid, pcm = "AAA=") => ({ sid, op: "audio", pcm });
    const requests = [
      start("a"), start("b"), audio("a"), audio("a"), audio("b"), audio("a"), audio("a"),
      audio("a", "!"), audio("a", "AQ=="), audio("a", "AAk="), audio("a"),
      { sid: "b", op: "end" }, audio("b"), { ...start("c"), language: "../kk" },
      start("c"), audio("c", Buffer.alloc(64000).toString("base64")), audio("c"),
    ];
    const lines = requests.map((r, id) => JSON.stringify({ id, ...r }));
    lines.splice(14, 0, "PRIVATE".repeat(20000), "{");
    const run = spawnSync("python3", ["-u", worker, lib, tmp],
      { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 10000 });
    assert.equal(run.status, 0);
    assert.equal(run.stderr, "");
    assert.doesNotMatch(run.stdout, /PRIVATE/);
    const replies = run.stdout.trim().split("\n").map(line => JSON.parse(line));
    const ok = id => ({ id, ok: true });
    const fail = id => ({ id, ok: false });
    const heard = (id, text, final = false) => ({ ...ok(id), text, final });
    assert.deepEqual(replies, [
      { ready: true }, ok(0), ok(1), heard(2, "күн"), heard(3, "күн шықты"), heard(4, "күн"),
      heard(5, "күн шықты", true), heard(6, "күн"), fail(7), fail(8), fail(9), fail(10),
      ok(11), fail(12), fail(13), fail(null), fail(null), ok(14), heard(15, "күн"), heard(16, "күн шықты"),
    ]);
  });
