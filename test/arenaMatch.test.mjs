import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { transform } from "esbuild";
import { openDatabase, createStore, RequestError } from "../server/store.mjs";
import * as match from "../src/arena/match.ts";
import { arenaCopy } from "../src/arena/arenaCopy.ts";

const { MatchClosed, InviteTooLate, standings, matchMinutes, joinReserveMs } = match;
const first = { accuracy: 96, wpm: 84, retell: 33 };
const second = { accuracy: 88, wpm: 72, retell: 67 };
const score = value => ({ type: "score", score: value });
const compile = file => transform(readFileSync(new URL("../src/" + file + ".ts", import.meta.url), "utf8"),
  { loader: "ts", format: "cjs" }).then(result => result.code);
const storeCode = await compile("lib/bookserStore");
const inviteCode = await compile("arena/invite");
const nodeRequire = createRequire(import.meta.url);
const clockCode = await transform(
  readFileSync(new URL("../src/pages/ReadingArena.tsx", import.meta.url), "utf8") + "\nexport {RoomClock};",
  { loader: "tsx", format: "cjs", jsx: "automatic" });
const clockModule = { exports: {} };
const clockImports = { react: nodeRequire("react"), "react/jsx-runtime": nodeRequire("react/jsx-runtime"),
  "lucide-react": nodeRequire("lucide-react"), "@/arena/match": match };
runInNewContext(clockCode.code, { module: clockModule, require: id => clockImports[id] ?? {},
  Date: { now: () => 0 } });

// Separate browser contexts and user sessions. Only the transport is substituted.
// The real Bookser transaction retry loop, snapshot poller and SQLite store run here.
function arena(t) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const store = createStore(db);
  const rows = () => store.collection("observer", { path: "matches" });
  function device(uid) {
    const state = { offline: false, dropWrite: false, loseReply: false, conflicts: 0 };
    const adapter = {
      LOCAL_DATA: true, LocalDataError: RequestError,
      async localRequest(route, request, signal) {
        assert.equal(route, "store");
        signal?.throwIfAborted();
        if (state.offline) throw new Error("offline");
        const { kind, path, reads, writes } = request;
        if (kind === "read") return store.document(uid, path);
        assert.equal(kind, "commit");
        if (state.dropWrite) { state.dropWrite = false; throw new Error("write dropped"); }
        try { store.commit(uid, reads, writes); }
        catch (error) { if (error.status === 409) state.conflicts++; throw error; }
        if (state.loseReply) { state.loseReply = false; throw new Error("lost reply"); }
      },
    };
    let poll;
    const window = {
      setTimeout(fn, ms) {
        if (ms < 1000) return setTimeout(fn, 0); // transaction retry
        poll = fn;
        return fn;
      },
      clearTimeout(id) { if (poll === id) poll = undefined; },
    };
    function load(code, imports) {
      const module = { exports: {} };
      runInNewContext(code, { module, require: id => imports[id], window, document: { hidden: false },
        Date, AbortController, crypto, TextEncoder, TextDecoder, btoa, atob });
      return module.exports;
    }
    const storage = load(storeCode, { "./localData": adapter, "./firebase": {}, "firebase/firestore": {} });
    const client = load(inviteCode, { "./match": match, "@/lib/bookserStore": storage });
    function observe(ticket) {
      let event = Promise.withResolvers();
      const stop = client.watch(ticket, room => event.resolve(structuredClone(room)), closed => event.resolve({ closed }));
      t.after(stop);
      return {
        stop, polling: () => !!poll,
        async next() {
          if (poll) { const tick = poll; poll = undefined; void tick(); }
          const value = await event.promise;
          event = Promise.withResolvers();
          return value;
        },
      };
    }
    return { ...client, observe, state };
  }
  return { a: device("family-a"), b: device("family-b"), c: device("family-c"), rows };
}

test("two devices • common story, simultaneous finishes, private results and cleanup", async t => {
  const { a, b, c, rows } = arena(t);
  const { ticket: host, room } = await a.connect("kk");
  const left = a.observe(host);
  assert.deepEqual(await left.next(), room);
  assert.ok(a.validCode(host.code));
  const code = b.tidyCode(" " + host.code.slice(0, 10) + "\n" + host.code.slice(10));
  const { ticket: guest, room: joined } = await b.connect("en", code);
  const right = b.observe(guest);
  assert.deepEqual(await left.next(), structuredClone(joined));
  assert.deepEqual(await right.next(), structuredClone(joined));
  assert.equal(joined.lang, "kk");
  assert.equal(joined.story, room.story);
  assert.deepEqual(joined.seats, [host.id, guest.id]);
  await assert.rejects(c.connect("ru", code), MatchClosed);
  await assert.rejects(a.send(host, { type: "seen" }), MatchClosed);

  await Promise.all([
    a.send(host, score({ ...first, name: "example-child", transcript: "example-reading" })),
    b.send(guest, score(second)),
  ]);
  assert.ok(a.state.conflicts + b.state.conflicts > 0);
  const result = await left.next();
  assert.deepEqual(await right.next(), result);
  assert.deepEqual(result.scores, [first, second]);
  assert.deepEqual(result.seen, [false, false]);
  assert.equal(rows().length, 1);
  assert.deepEqual(Object.keys(rows()[0].data).sort(), ["iv", "payload"]);
  for (const value of [host.id, guest.id, code, "example-child", "example-reading", "family-a", "family-b", '"accuracy"']) {
    assert.equal(JSON.stringify(rows()).includes(value), false);
  }
  await assert.rejects(c.connect("en", code), MatchClosed);
  await a.send(host, { type: "seen" });
  assert.deepEqual((await right.next()).seen, [true, false]);
  assert.equal(await b.send(guest, { type: "seen" }), null);
  assert.deepEqual(await left.next(), { closed: true });
  assert.deepEqual(rows(), []);
  await assert.rejects(b.connect("ru", code), MatchClosed);
});

test("two devices • failed poll recovers, offline write fails, lost acknowledgement cannot change a score", async t => {
  const { a, b, rows } = arena(t);
  const { ticket: host } = await a.connect("en");
  const { ticket: guest, room } = await b.connect("ru", host.code);
  const events = a.observe(host);
  assert.deepEqual(await events.next(), structuredClone(room));
  a.state.offline = true;
  assert.deepEqual(await events.next(), { closed: false });
  await assert.rejects(a.send(host, score(first)), /offline/);
  a.state.offline = false;
  assert.deepEqual(await events.next(), structuredClone(room));
  a.state.loseReply = true;
  await assert.rejects(a.send(host, score(first)), /lost reply/);
  const revision = rows()[0].revision;
  assert.deepEqual(structuredClone((await a.send(host, score(second))).scores), [first, null]);
  assert.equal(rows()[0].revision, revision);
  assert.deepEqual((await events.next()).scores, [first, null]);
  events.stop();
  assert.equal(events.polling(), false);
  assert.equal(await b.send(guest, { type: "leave" }), null);
  assert.deepEqual(rows(), []);
  await assert.rejects(a.send(host, score(first)), MatchClosed);
});

test("two devices • partial results, wrong seat and invalid codes rejected, simultaneous dismissal", async t => {
  const { a, b, c, rows } = arena(t);
  const { ticket: host } = await a.connect("ru");
  await assert.rejects(a.send(host, score(first)), MatchClosed);
  await assert.rejects(c.connect("kk", "unknown"), MatchClosed);
  await assert.rejects(c.connect("kk", c.makeCode()), MatchClosed);
  const { ticket: guest } = await b.connect("kk", host.code);
  await assert.rejects(a.send({ ...host, seat: 1 }, score(second)), MatchClosed);
  for (const patch of [{ accuracy: 49 }, { accuracy: 101 }, { wpm: 251 }, { wpm: -1 }, { wpm: 2.5 }, { retell: 80 }]) {
    await assert.rejects(a.send(host, score({ ...first, ...patch })), MatchClosed);
  }
  await a.send(host, score(first));
  await b.send(guest, score(second));
  await Promise.all([a.send(host, { type: "leave" }), b.send(guest, { type: "seen" })]);
  assert.deepEqual(rows(), []);
});

test("two devices • expired invitations, watches and scores are rejected at the deadline", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { a, b, c, rows } = arena(t);
  const { ticket: host, room } = await a.connect("kk");
  assert.equal(room.until, Date.now() + matchMinutes * 60000);
  t.mock.timers.tick(matchMinutes * 60000 - joinReserveMs);
  const { ticket: guest } = await b.connect("en", host.code);
  t.mock.timers.tick(joinReserveMs);
  await assert.rejects(a.send(host, score(first)), MatchClosed);
  await assert.rejects(c.connect("en", host.code), MatchClosed);
  assert.deepEqual(await b.observe(guest).next(), { closed: true });
  await assert.rejects(a.send({ ...host, seat: 1 }, { type: "leave" }), MatchClosed);
  assert.equal(rows().length, 1);
  assert.equal(await b.send(guest, { type: "leave" }), null);
  assert.deepEqual(rows(), []);
});

for (const lang of ["ru", "kk", "en"]) {
  test(lang + " • timer is localized, old codes disappear and paired readers keep their round", () => {
    const c = arenaCopy[lang];
    const clock = (until, paired = false) => renderToStaticMarkup(
      clockImports.react.createElement(clockModule.exports.RoomClock, {
        room: { lang, until, seats: ["host", paired ? "friend" : null] },
        ticket: { code: "sample-invitation" }, c, saving: false, renew: () => {},
      }));
    const fresh = clock(matchMinutes * 60000);
    assert.ok(fresh.includes(c.timeLeft));
    assert.match(fresh, /role="timer"[^>]*>20:00</);
    assert.ok(clock(joinReserveMs).includes("sample-invitation"));
    const late = clock(joinReserveMs - 1000);
    assert.match(late, /role="timer"[^>]*>1:59</);
    assert.ok(late.includes(c.newCode) && late.includes(c.tooLate));
    assert.ok(!late.includes("sample-invitation"));
    const playing = clock(1, true);
    assert.match(playing, /role="timer"[^>]*>0:01</);
    assert.ok(!playing.includes(c.newCode) && !playing.includes("sample-invitation"));
  });

  test(lang + " • only a fresh code can start a new round once less than two minutes remain", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { a, b, rows } = arena(t);
    const { ticket: host, room } = await a.connect(lang);
    const revision = rows()[0].revision;
    assert.equal(joinReserveMs, 120000);
    assert.equal(room.until - Date.now(), 20 * 60000);
    t.mock.timers.tick(matchMinutes * 60000 - joinReserveMs + 1);
    await assert.rejects(b.connect(lang, host.code), InviteTooLate);
    t.mock.timers.tick(joinReserveMs - 2);
    await assert.rejects(b.connect(lang, host.code), InviteTooLate);
    assert.equal(rows()[0].revision, revision);
    assert.equal(await a.send(host, { type: "retire" }), null);
    assert.deepEqual(rows(), []);
    const fresh = await a.connect(lang);
    assert.notEqual(fresh.ticket.code, host.code);
    assert.equal(fresh.room.until - Date.now(), 20 * 60000);
    await assert.rejects(b.connect(lang, host.code), MatchClosed);
    assert.equal((await b.connect(lang, fresh.ticket.code)).room.lang, lang);
    assert.equal(await a.send(fresh.ticket, { type: "leave" }), null);
    for (const key of ["timeLeft", "newCode", "tooLate"]) {
      assert.ok(arenaCopy[lang][key].trim().length > 0);
      assert.equal(new Set(Object.values(arenaCopy).map(copy => copy[key])).size, 3);
    }
  });

  test(lang + " • a valid pair keeps playing inside the reserve despite a stale renewal tap", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { a, b, rows } = arena(t);
    const { ticket: host, room } = await a.connect(lang);
    t.mock.timers.tick(matchMinutes * 60000 - joinReserveMs);
    const { ticket: guest } = await b.connect(lang, host.code);
    const revision = rows()[0].revision;
    t.mock.timers.tick(joinReserveMs - 1);
    const kept = await a.send(host, { type: "retire" });
    assert.equal(kept.until, room.until);
    assert.equal(kept.seats[1], guest.id);
    assert.equal((await b.send(guest, { type: "join" })).until, room.until);
    assert.equal(rows()[0].revision, revision);
    await assert.rejects(b.send(guest, { type: "retire" }), MatchClosed);
    await a.send(host, score(first));
    assert.deepEqual(structuredClone((await b.send(guest, score(second))).scores), [first, second]);
    t.mock.timers.tick(1);
    await assert.rejects(a.send(host, { type: "seen" }), MatchClosed);
    assert.equal(await b.send(guest, { type: "leave" }), null);
    assert.deepEqual(rows(), []);
  });
}

test("stars • tied skills shared, speed only at 80% or better for both players", () => {
  assert.deepEqual(standings([first, second]), { pace: true, winners: [1, 1, -1], stars: [2, 1] });
  assert.deepEqual(standings([first, first]), { pace: true, winners: [0, 0, 0], stars: [3, 3] });
  const rushed = { accuracy: 79, wpm: 250, retell: 67 };
  assert.deepEqual(standings([rushed, second]), { pace: false, winners: [-1, null, 0], stars: [1, 2] });
  assert.deepEqual(standings([second, rushed]), { pace: false, winners: [1, null, 0], stars: [2, 1] });
  assert.deepEqual(standings([{ ...rushed, accuracy: 80 }, second]), { pace: true, winners: [-1, 1, 0], stars: [2, 2] });
});

test("joining simultaneously • only one friend gets the second seat", async t => {
  const { a, b, c } = arena(t);
  const { ticket: host } = await a.connect("ru");
  const events = a.observe(host);
  await events.next();
  const attempts = await Promise.allSettled([b.connect("en", host.code), c.connect("kk", host.code)]);
  const joined = attempts.filter(result => result.status === "fulfilled");
  assert.equal(joined.length, 1);
  assert.ok(attempts.find(result => result.status === "rejected").reason instanceof MatchClosed);
  assert.deepEqual((await events.next()).seats, [host.id, joined[0].value.ticket.id]);
  await a.send(host, { type: "leave" });
});

test("watch • leaving during an in-flight read does not reopen a closed screen", async t => {
  const { a } = arena(t);
  const { ticket } = await a.connect("kk");
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const open = ticket.channel.open;
  ticket.channel.open = async data => {
    const room = await open(data);
    started.resolve();
    await pending.promise;
    return room;
  };
  const calls = [];
  const stop = a.watch(ticket, room => calls.push(room), closed => calls.push(closed));
  await started.promise;
  stop();
  pending.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);
});

test("lost replies • both devices recover their committed seats without a second game", async t => {
  const { a, b, c, rows } = arena(t);
  a.state.dropWrite = true;
  await assert.rejects(a.connect("ru"), /write dropped/);
  assert.deepEqual(rows(), []);
  a.state.loseReply = true;
  const { ticket: host, room } = await a.connect("ru");
  assert.equal(a.state.loseReply, false);
  assert.equal(room.seats[0], host.id);
  b.state.dropWrite = true;
  await assert.rejects(b.connect("kk", host.code), /write dropped/);
  b.state.loseReply = true;
  const { ticket: guest, room: joined } = await b.connect("kk", host.code);
  assert.equal(b.state.loseReply, false);
  assert.equal(rows().length, 1);
  assert.deepEqual([...joined.seats], [host.id, guest.id]);
  await assert.rejects(c.connect("ru", host.code), MatchClosed);
  await b.send(guest, score(second));
  const result = await a.send(host, score(first));
  assert.deepEqual(structuredClone(result.scores), [first, second]);
});

test("expired game • both scores were submitted but one player never saw the results", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { a, b, rows } = arena(t);
  const { ticket: host } = await a.connect("kk");
  const { ticket: guest } = await b.connect("kk", host.code);
  await a.send(host, score(first));
  await b.send(guest, score(second));
  await a.send(host, { type: "seen" });
  t.mock.timers.tick(matchMinutes * 60000 + 1);
  assert.equal(await a.send(host, { type: "leave" }), null);
  assert.deepEqual(rows(), []);
});
