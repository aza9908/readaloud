import { createHash, randomInt, randomUUID } from "node:crypto";
import { atomic, RequestError } from "./store.mjs";
import { classroomStories } from "./classroomStories.mjs";

const day = 86400000;
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const hash = value => createHash("sha256").update(value).digest("hex");
const fail = (status, code) => { throw new RequestError(status, code); };
const invalid = () => fail(400, "invalid-argument");
const denied = () => fail(403, "permission-denied");
const integer = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max;
const token = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const fields = {
  teacher: [], create: ["size"], delete: ["classId"], issue: ["classId", "seat"],
  approve: ["classId", "seat", "requestId"], revoke: ["classId", "seat"],
  start: ["classId", "language"], end: ["classId", "matchId"],
  student: ["profileId"], join: ["profileId", "code"], leave: ["profileId"],
  begin: ["profileId", "matchId"], read: ["profileId", "matchId"], answer: ["profileId", "matchId", "answers"],
};

function validate(body) {
  const action = body?.action;
  if (typeof action !== "string" || !Object.hasOwn(fields, action)) invalid();
  const keys = fields[action];
  // No display names, audio, points, times, roles or account IDs from clients.
  if (Object.keys(body).length !== keys.length + 1 || !keys.every(k => Object.hasOwn(body, k))) invalid();
  for (const k of ["profileId", "classId", "matchId", "requestId"]) if (keys.includes(k) && !token(body[k])) invalid();
  for (const k of ["size", "seat"]) if (keys.includes(k) && !integer(body[k], 20)) invalid();
  if (action === "start" && !["ru", "kk", "en"].includes(body.language)) invalid();
  if (action === "answer" && (!Array.isArray(body.answers) || body.answers.length !== 3 ||
    !body.answers.every(i => Number.isInteger(i) && i >= 0 && i <= 2))) invalid();
  return keys.includes("profileId");
}

function checkedGrant(value) {
  if (!value || !["class", "school"].includes(value.plan) || !integer(value.expiresAt, 8640000000000000)) return null;
  const maxClasses = value.plan === "class" ? 1 : (value.maxClasses ?? 10);
  if (!integer(maxClasses, 10)) return null;
  return { plan: value.plan, expiresAt: value.expiresAt, maxClasses };
}

// One paid school has one administrative owner. This optional operator-only
// source is loaded on startup and is never exposed through the document API.
export function classroomGrants(json) {
  const grants = new Map();
  if (json) {
    const raw = JSON.parse(json);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid classroom grants");
    for (const [uid, value] of Object.entries(raw)) {
      const grant = checkedGrant(value);
      if (!token(uid) || !grant) throw new Error("Invalid classroom grant");
      grants.set(uid, grant);
    }
  }
  return uid => grants.get(uid) ?? null;
}

function seatSummary(row, now) {
  if (row.reader && row.approved) return { seat: row.seat, status: "approved" };
  if (row.reader) return { seat: row.seat, status: "pending", requestId: row.request };
  return { seat: row.seat, status: row.expires > now ? "invited" : "empty" };
}

function story(room) {
  return classroomStories[room.language][room.story];
}
function words(room) {
  return story(room).text.trim().split(/\s+/u).length;
}
// The key for each question is placed independently using a server-only seed.
// Reconnecting to the same round reproduces the exact order.
function questions(room, reader) {
  const order = hash(room.seed + reader.request);
  return story(room).quiz.map(([text, ...options], i) => {
    const key = Number.parseInt(order.slice(i * 4, i * 4 + 4), 16) % options.length;
    [options[0], options[key]] = [options[key], options[0]];
    return { text, options, key };
  });
}
function matchView(room, rows, now, reader) {
  if (!room.match) return null;
  const live = now < room.ends;
  const visible = !reader || reader.started !== null;
  const { title, text } = story(room);
  const match = {
    id: room.match, language: room.language, state: live ? "live" : "ended",
    startsAt: room.starts, endsAt: room.ends, title: visible ? title : "", text: visible ? text : "",
    wordCount: words(room),
    results: rows.filter(r => r.reader && r.approved)
      .map(({ seat, wpm, correct }) => ({ seat, wpm, correct })),
  };
  if (reader?.started != null) match.startedAt = reader.started;
  if (reader && live && reader.wpm !== null && reader.correct === null) {
    match.questions = questions(room, reader).map(({ text, options }) => ({ text, options }));
  }
  return match;
}

export function createClassrooms(db, { now = Date.now, grantFor = () => null, sandbox = false } = {}) {
  // The schema is fixed by server construction. SQLite resolves foreign
  // keys and persistent trigger bodies inside the table's own schema.
  const schema = sandbox ? "education_sandbox" : "main";
  const rooms = schema + ".classrooms";
  const roster = schema + ".classroom_seats";
  const limits = schema + ".classroom_attempts";
  const readers = sandbox ? "sandbox_profile_refs" : "documents";
  db.exec(`CREATE TABLE IF NOT EXISTS ${rooms} (
    id TEXT PRIMARY KEY, teacher TEXT NOT NULL, number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 10),
    match TEXT, seed TEXT, language TEXT, story INTEGER, starts INTEGER, ends INTEGER,
    UNIQUE(teacher,number)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ${roster} (
    room TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
    seat INTEGER NOT NULL CHECK(seat BETWEEN 1 AND 20),
    invite TEXT UNIQUE, expires INTEGER,
    reader TEXT UNIQUE REFERENCES ${readers}(path) ON DELETE SET NULL,
    request TEXT, approved INTEGER NOT NULL DEFAULT 0,
    started INTEGER, wpm INTEGER, correct INTEGER,
    PRIMARY KEY(room,seat)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ${limits} (
    uid TEXT PRIMARY KEY, until_ms INTEGER NOT NULL, attempts INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS ${schema}.classroom_attempts_until ON classroom_attempts(until_ms);
  CREATE TRIGGER IF NOT EXISTS ${schema}.classroom_forget_reader AFTER UPDATE OF reader ON classroom_seats
    WHEN NEW.reader IS NULL AND OLD.reader IS NOT NULL BEGIN
      UPDATE classroom_seats SET request=NULL,approved=0,started=NULL,wpm=NULL,correct=NULL
        WHERE room=NEW.room AND seat=NEW.seat;
    END;`);
  const classes = db.prepare(`SELECT * FROM ${rooms} WHERE teacher=? AND number<=? ORDER BY number`);
  const findRoom = db.prepare(`SELECT * FROM ${rooms} WHERE id=?`);
  const seats = db.prepare(`SELECT * FROM ${roster} WHERE room=? ORDER BY seat`);
  const member = db.prepare(`SELECT * FROM ${roster} WHERE reader=?`);
  const profile = db.prepare(`SELECT 1 FROM main.documents WHERE path=? AND owner=?`);
  const addClass = db.prepare(`INSERT INTO ${rooms}(id,teacher,number) VALUES(?,?,?)`);
  const dropClass = db.prepare(`DELETE FROM ${rooms} WHERE id=?`);
  const addSeat = db.prepare(`INSERT INTO ${roster}(room,seat) VALUES(?,?)`);
  const resetSeat = db.prepare(`UPDATE ${roster} SET reader=NULL,invite=NULL,expires=NULL WHERE room=? AND seat=?`);
  const invite = db.prepare(`UPDATE ${roster} SET invite=?,expires=? WHERE room=? AND seat=? AND reader IS NULL`);
  const invited = db.prepare(`SELECT room,seat FROM ${roster} WHERE invite=? AND expires>?`);
  const claim = db.prepare(`UPDATE ${roster} SET reader=?,request=?,invite=NULL,expires=NULL WHERE room=? AND seat=?`);
  const approve = db.prepare(`UPDATE ${roster} SET approved=1
    WHERE room=? AND seat=? AND reader IS NOT NULL AND approved=0 AND request=?`);
  const clearResults = db.prepare(`UPDATE ${roster} SET started=NULL,wpm=NULL,correct=NULL WHERE room=?`);
  const openRound = db.prepare(`UPDATE ${rooms} SET match=?,seed=?,language=?,story=?,starts=?,ends=? WHERE id=?`);
  const endRound = db.prepare(`UPDATE ${rooms} SET ends=? WHERE id=?`);
  const begin = db.prepare(`UPDATE ${roster} SET started=? WHERE reader=?`);
  const read = db.prepare(`UPDATE ${roster} SET wpm=? WHERE reader=?`);
  const answer = db.prepare(`UPDATE ${roster} SET correct=? WHERE reader=?`);
  const eraseClasses = db.prepare(`DELETE FROM ${rooms} WHERE teacher=?`);
  const eraseAttempts = db.prepare(`DELETE FROM ${limits} WHERE uid=?`);
  const cleanup = db.prepare(`DELETE FROM ${limits} WHERE until_ms<=?`);
  const attempt = db.prepare(`INSERT INTO ${limits}(uid,until_ms,attempts) VALUES(?,?,1)
    ON CONFLICT(uid) DO UPDATE SET attempts=attempts+1 RETURNING attempts`);

  const linkProfile = sandbox ? db.prepare(
    "INSERT OR IGNORE INTO education_sandbox.sandbox_profile_refs(path) VALUES(?)") : null;

  function entitlement(uid, time) {
    const grant = checkedGrant(grantFor(uid));
    return grant && grant.expiresAt > time ? grant : null;
  }
  function accessible(room, time) {
    const grant = entitlement(room.teacher, time);
    return grant && room.number <= grant.maxClasses ? grant : null;
  }
  function issue(room, seat, time) {
    const code = Array.from({ length: 10 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join("");
    const expiresAt = time + day;
    if (!invite.run(hash(code), expiresAt, room, seat).changes) fail(409, "seat-unavailable");
    return { seat, code, expiresAt, classId: room };
  }
  function teacher(uid, body, time) {
    const grant = entitlement(uid, time);
    if (!grant && body.action === "teacher") return { now: time, plan: null, expiresAt: null, maxClasses: 0, classes: [] };
    if (!grant) fail(403, "plan-required");
    const { action, classId, seat } = body;
    let codes;
    if (action === "create") {
      const current = classes.all(uid, grant.maxClasses);
      const number = Array.from({ length: grant.maxClasses }, (_, i) => i + 1).find(n => !current.some(c => c.number === n));
      if (!number) fail(409, "class-limit");
      const id = randomUUID();
      addClass.run(id, uid, number);
      codes = [];
      for (let n = 1; n <= body.size; n++) {
        addSeat.run(id, n);
        codes.push(issue(id, n, time));
      }
    } else if (action !== "teacher") {
      const room = findRoom.get(classId);
      if (!room || room.teacher !== uid || room.number > grant.maxClasses) denied();
      switch (action) {
        case "delete": dropClass.run(classId); break;
        case "issue": codes = [issue(classId, seat, time)]; break;
        case "approve":
          if (!approve.run(classId, seat, body.requestId).changes) fail(409, "seat-unavailable");
          break;
        case "revoke":
          if (!resetSeat.run(classId, seat).changes) fail(409, "seat-unavailable");
          break;
        case "start": {
          if (room.ends > time) fail(409, "match-active");
          if (!seats.all(classId).some(s => s.approved && s.reader)) fail(409, "seat-unavailable");
          const choices = classroomStories[body.language].map((_, i) => i)
            .filter(i => room.language !== body.language || i !== room.story);
          const starts = time + 5000;
          clearResults.run(classId);
          openRound.run(randomUUID(), randomUUID(), body.language, choices[randomInt(choices.length)], starts, starts + 300000, classId);
          break;
        }
        case "end":
          if (room.match !== body.matchId || room.ends <= time) fail(409, "match-closed");
          endRound.run(time, classId);
          break;
        default: invalid();
      }
    }
    const list = classes.all(uid, grant.maxClasses).map(room => {
      const rows = seats.all(room.id);
      return { id: room.id, number: room.number, seats: rows.map(s => seatSummary(s, time)), match: matchView(room, rows, time) };
    });
    return { now: time, ...grant, classes: list, ...(codes && { codes }) };
  }

  function student(uid, body, time) {
    const { action } = body;
    const path = "users/" + uid + "/profiles/" + body.profileId;
    if (!profile.get(path, uid)) denied();
    let row = member.get(path);
    if (action === "leave") {
      if (row) resetSeat.run(row.room, row.seat);
      return { now: time, status: "none" };
    }
    if (action === "join") {
      if (row && accessible(findRoom.get(row.room), time)) fail(409, "already-joined");
      const code = typeof body.code === "string" ? body.code.replace(/[ -]/g, "").toUpperCase() : "";
      const result = /^[A-Z2-9]{10}$/.test(code) && invited.get(hash(code), time);
      if (!result || !accessible(findRoom.get(result.room), time)) fail(403, "invalid-code");
      if (row) resetSeat.run(row.room, row.seat);
      linkProfile?.run(path);
      claim.run(path, randomUUID(), result.room, result.seat);
      row = member.get(path);
    }
    const room = row && findRoom.get(row.room);
    const grant = room && accessible(room, time);
    if (!grant) {
      if (action === "student") return { now: time, status: "none" };
      denied();
    }
    const summary = { now: time, seat: row.seat, number: room.number, expiresAt: grant.expiresAt };
    if (!row.approved) {
      if (action === "student" || action === "join") return { ...summary, status: "pending" };
      denied();
    }
    if (action !== "student") {
      if (room.match !== body.matchId || time >= room.ends) fail(409, "match-closed");
      if (time < room.starts) fail(409, "too-early");
      // Immutable first writes make retries safe after a mobile connection
      // drops. No client-supplied reading speed or comprehension score.
      if (action === "begin") {
        if (row.started === null) begin.run(time, path);
      } else if (action === "read") {
        if (row.started === null) fail(409, "too-early");
        if (row.wpm === null) {
          const elapsed = time - row.started;
          const count = words(room);
          if (elapsed < count * 200) fail(409, "too-fast");
          read.run(Math.max(1, Math.round(count * 60000 / elapsed)), path);
        }
      } else if (action === "answer") {
        if (row.wpm === null) fail(409, "too-early");
        if (row.correct === null) {
          const score = questions(room, row).filter(({ key }, i) => body.answers[i] === key).length;
          answer.run(score, path);
        }
      } else invalid();
      row = member.get(path);
    }
    return { ...summary, status: "approved", match: matchView(room, seats.all(room.id), time, row) };
  }

  return {
    handle(user, body) {
      if (!user?.uid) fail(401, "unauthenticated");
      const isStudent = validate(body);
      if (isStudent !== user.isAnonymous) denied();
      if (body.action === "join") {
        // Charge invalid codes as well as successful ones, across all workers
        // and all profiles of the same guest. Never put codes in a URL or log.
        const time = now();
        cleanup.run(time);
        if (attempt.get(user.uid, time + 60000).attempts > 30) fail(429, "busy");
      }
      const perform = () => (isStudent ? student : teacher)(user.uid, body, now());
      if (body.action === "teacher" || body.action === "student") {
        // Polls need a consistent snapshot, but should not block other writers.
        db.exec("BEGIN");
        try { const view = perform(); db.exec("COMMIT"); return view; }
        catch (err) { db.exec("ROLLBACK"); throw err; }
      }
      return atomic(db, perform);
    },
    // Called inside account deletion. Student links are cleared automatically
    // by the profile foreign key, even when deleting just one child profile.
    remove(uid) { eraseClasses.run(uid); eraseAttempts.run(uid); },
  };
}
