import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createClassrooms, classroomGrants } from "../classroom.mjs";
import { classroomStories } from "../classroomStories.mjs";
import { createStore, openDatabase, RequestError } from "../store.mjs";
import { createApp } from "../app.mjs";

const time = 1800000000000;
const expiresAt = time + 7 * 86400000;
const teacher = { uid: "teacher", isAnonymous: false };
const other = { uid: "other", isAnonymous: false };
const student = { uid: "guest-1", isAnonymous: true };
const sibling = { uid: "guest-2", isAnonymous: true };
const profileId = "profile-1";
const path = user => "users/" + user.uid + "/profiles/" + profileId;
const denied = (fn, code = "permission-denied") =>
  assert.throws(fn, e => e instanceof RequestError && e.code === code);
const set = user => ({ kind: "set", path: path(user), data: { name: "Fictional reader", age: 8, avatar: "fox" } });

function fixture(t) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  let clock = time;
  const store = createStore(db);
  const grants = {
    teacher: { plan: "class", expiresAt },
    other: { plan: "school", expiresAt },
  };
  const api = createClassrooms(db, { now: () => clock, grantFor: uid => grants[uid] });
  const createReader = user => {
    store.commit(user.uid, [], [set(user)]);
    return data => api.handle(user, { profileId, ...data });
  };
  const teach = data => api.handle(teacher, data);
  const read = createReader(student);
  const second = createReader(sibling);
  function approve(room, n = 1) {
    const requestId = teach({ action: "teacher" }).classes[0].seats[n - 1].requestId;
    return teach({ action: "approve", classId: room, seat: n, requestId });
  }
  function ready() {
    const created = teach({ action: "create", size: 2 });
    const room = created.classes[0].id;
    read({ action: "join", code: created.codes[0].code });
    approve(room);
    return room;
  }
  return { db, store, api, teach, grants, read, second, createReader, ready, approve, advance: ms => clock += ms };
}

test("only a non-guest with a current server grant owns classes, with hard school and class limits", t => {
  const { api, teach, advance, grants } = fixture(t);
  const parent = { uid: "no-license", isAnonymous: false };
  assert.deepEqual(api.handle(parent, { action: "teacher" }),
    { now: time, plan: null, expiresAt: null, maxClasses: 0, classes: [] });
  denied(() => api.handle(parent, { action: "create", size: 1 }), "plan-required");
  denied(() => api.handle(parent, { action: "create", size: 1, plan: "school" }), "invalid-argument");
  grants[student.uid] = grants.teacher;
  denied(() => api.handle(student, { action: "teacher" }));
  denied(() => api.handle(teacher, { action: "student", profileId }));
  denied(() => api.handle(null, { action: "teacher" }), "unauthenticated");
  for (const size of [0, -1, 21, "3", 1.5]) denied(() => teach({ action: "create", size }), "invalid-argument");
  const result = teach({ action: "create", size: 20 });
  assert.equal(result.codes.length, 20);
  assert.equal(new Set(result.codes.map(c => c.code)).size, 20);
  assert.equal(result.classes[0].seats.length, 20);
  assert.equal(teach({ action: "teacher" }).codes, undefined);
  denied(() => teach({ action: "create", size: 1 }), "class-limit");
  denied(() => api.handle(other, { action: "delete", classId: result.classes[0].id }));
  for (let i = 1; i <= 10; i++) assert.equal(api.handle(other, { action: "create", size: 2 }).classes.length, i);
  denied(() => api.handle(other, { action: "create", size: 1 }), "class-limit");
  const env = classroomGrants(JSON.stringify({ teacher: { plan: "school", expiresAt, maxClasses: 4 } }));
  assert.equal(env("teacher").maxClasses, 4);
  assert.equal(env("outside"), null);
  assert.equal(classroomGrants()("teacher"), null);
  for (const value of [{ plan: "school" }, { plan: "school", expiresAt, maxClasses: 11 }, { plan: "pro", expiresAt }]) {
    assert.throws(() => classroomGrants(JSON.stringify({ teacher: value })));
  }
  advance(expiresAt - time);
  assert.equal(teach({ action: "teacher" }).plan, null);
  denied(() => teach({ action: "issue", classId: result.classes[0].id, seat: 1 }), "plan-required");
});

test("a one-time code never substitutes for teacher approval and cannot be used across profiles", t => {
  const { teach, read, second, approve, db, api, advance } = fixture(t);
  const { classes, codes } = teach({ action: "create", size: 3 });
  const classId = classes[0].id;
  const code = codes[0].code;
  assert.match(code, /^[A-Z2-9]{10}$/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM classroom_seats WHERE invite=?").get(code).n, 0);
  denied(() => api.handle(student, { action: "join", code, profileId: "not-found" }));
  denied(() => api.handle(student, { action: "join", code, profileId: "abc/def" }), "invalid-argument");
  const pending = read({ action: "join", code: code.slice(0, 5).toLowerCase() + "-" + code.slice(5) });
  assert.equal(pending.status, "pending");
  assert.equal(pending.match, undefined);
  denied(() => read({ action: "join", code: codes[2].code }), "already-joined");
  denied(() => second({ action: "join", code }), "invalid-code");
  denied(() => read({ action: "begin", matchId: "unknown" }));
  const review = teach({ action: "teacher" });
  const requestId = review.classes[0].seats[0].requestId;
  assert.ok(requestId);
  assert.doesNotMatch(JSON.stringify(review), /guest-1|Fictional reader|profile-1|avatar|age/);
  denied(() => teach({ action: "issue", classId, seat: 1 }), "seat-unavailable");
  teach({ action: "revoke", classId, seat: 1 });
  const replacement = teach({ action: "issue", classId, seat: 1 }).codes[0].code;
  assert.equal(codes[0].classId, classId);
  assert.equal(read({ action: "student" }).status, "none");
  assert.equal(second({ action: "join", code: replacement }).status, "pending");
  denied(() => teach({ action: "approve", classId, seat: 1, requestId }), "seat-unavailable");
  assert.equal(approve(classId).classes[0].seats[0].status, "approved");
  assert.equal(second({ action: "student" }).status, "approved");
  assert.equal(teach({ action: "revoke", classId, seat: 1 }).classes[0].seats[0].status, "empty");
  assert.equal(second({ action: "student" }).status, "none");
  advance(86400000);
  denied(() => read({ action: "join", code: codes[1].code }), "invalid-code");
  for (let n = 0; n < 29; n++) denied(() => read({ action: "join", code: "bad" }), "invalid-code");
  denied(() => read({ action: "join", code: "bad" }), "busy");
  advance(60000);
  assert.equal(read({ action: "join", code: teach({ action: "issue", classId, seat: 3 }).codes[0].code }).status, "pending");
  assert.equal(read({ action: "leave" }).status, "none");
});

test("all 20 guests see only their own approved room, teacher can close it and replace it", t => {
  const { teach, read, second, createReader, approve } = fixture(t);
  const { classes, codes } = teach({ action: "create", size: 20 });
  const classId = classes[0].id;
  const readers = Array.from({ length: 20 }, (_, i) => createReader({ uid: "child-" + i, isAnonymous: true }));
  readers.forEach((post, i) => {
    post({ action: "join", code: codes[i].code });
    approve(classId, i + 1);
  });
  const matchId = teach({ action: "start", classId, language: "kk" }).classes[0].match.id;
  for (const post of readers) {
    const room = post({ action: "student" });
    assert.equal(room.match.id, matchId);
    assert.equal(room.match.results.length, 20);
    assert.doesNotMatch(JSON.stringify(room), /child-|Fictional reader|profile-1|requestId|invite/);
  }
  assert.equal(read({ action: "student" }).match, undefined);
  denied(() => second({ action: "begin", matchId }));
  teach({ action: "end", classId, matchId });
  assert.equal(readers[0]({ action: "student" }).match.state, "ended");
  denied(() => readers[1]({ action: "begin", matchId }), "match-closed");
  assert.equal(teach({ action: "delete", classId }).classes.length, 0);
  assert.equal(readers[0]({ action: "student" }).status, "none");
  assert.equal(teach({ action: "create", size: 1 }).classes[0].number, 1);
});

for (const language of ["ru", "kk", "en"]) {
  test("server-timed " + language + " match, hidden quiz keys, immutable answers and stale requests", t => {
    const { teach, ready, read, advance } = fixture(t);
    const classId = ready();
    const matchId = teach({ action: "start", classId, language }).classes[0].match.id;
    const play = (action, args) => read({ action, matchId, ...args });
    denied(() => teach({ action: "start", classId, language }), "match-active");
    denied(() => play("begin"), "too-early");
    advance(5000);
    assert.equal(read({ action: "student" }).match.text, "");
    denied(() => play("read"), "too-early");
    const started = play("begin").match;
    assert.ok(started.text);
    assert.equal(started.questions, undefined);
    denied(() => play("answer", { answers: [1, 1, 1] }), "too-early");
    denied(() => play("read", { wpm: 280 }), "invalid-argument");
    advance(1000);
    assert.equal(play("begin").match.startedAt, started.startedAt);
    denied(() => play("read"), "too-fast");
    advance(started.wordCount * 1000 - 1000);
    const quiz = play("read").match;
    assert.equal(quiz.results[0].wpm, 60);
    assert.equal(quiz.questions.length, 3);
    const expected = classroomStories[language].find(item => item.title === started.title);
    const answers = quiz.questions.map(({ text, options, key }, i) => {
      assert.equal(key, undefined);
      assert.equal(text, expected.quiz[i][0]);
      assert.equal(new Set(options).size, 3);
      return options.indexOf(expected.quiz[i][1]);
    });
    advance(2000);
    assert.deepEqual(play("read").match, quiz);
    assert.equal(teach({ action: "teacher" }).classes[0].match.questions, undefined);
    denied(() => play("answer", { answers, correct: 3 }), "invalid-argument");
    denied(() => play("answer", { answers: [0, 1, 3] }), "invalid-argument");
    const finished = play("answer", { answers }).match;
    assert.equal(finished.results[0].correct, 3);
    assert.equal(finished.questions, undefined);
    assert.deepEqual(play("answer", { answers: answers.map(a => (a + 1) % 3) }).match, finished);
    assert.deepEqual(teach({ action: "teacher" }).classes[0].match.results, finished.results);
    advance(300000);
    assert.equal(read({ action: "student" }).match.state, "ended");
    denied(() => play("read"), "match-closed");
    const fresh = teach({ action: "start", classId, language }).classes[0].match;
    assert.notEqual(fresh.id, matchId);
    assert.notEqual(fresh.title, started.title);
    assert.deepEqual(fresh.results[0], { seat: 1, wpm: null, correct: null });
    denied(() => play("begin"), "match-closed");
  });
}

test("profile deletion, grant expiry and loss of a school seat invalidate ongoing access", t => {
  const { teach, ready, read, advance, store, grants, api } = fixture(t);
  const classId = ready();
  const matchId = teach({ action: "start", classId, language: "en" }).classes[0].match.id;
  advance(6000);
  read({ action: "begin", matchId });
  grants.teacher.expiresAt = time + 6000;
  assert.equal(read({ action: "student" }).status, "none");
  denied(() => read({ action: "read", matchId }));
  grants.teacher.expiresAt = expiresAt;
  store.commit(student.uid, [], [{ kind: "delete", path: path(student) }]);
  assert.equal(teach({ action: "teacher" }).classes[0].seats[0].status, "empty");
  store.commit(student.uid, [], [set(student)]);
  assert.equal(read({ action: "student" }).status, "none");
  api.handle(other, { action: "create", size: 1 });
  const next = api.handle(other, { action: "create", size: 1 });
  read({ action: "join", code: next.codes[0].code });
  assert.equal(read({ action: "student" }).number, 2);
  grants.other.plan = "class";
  assert.equal(read({ action: "student" }).status, "none");
  assert.equal(api.handle(other, { action: "teacher" }).classes.length, 1);
});

test("iOS session routes, verified billing and account erasure share the same classroom state", async t => {
  let account;
  const server = createApp({
    file: ":memory:", origin: "http://127.0.0.1:4173",
    verifyIdentity: async token => {
      if (token === "teacher-proof") return teacher;
      throw new RequestError(401, "unauthenticated");
    },
    classroom: {
      now: () => time,
      billing: { now: () => time, lookup: async id => {
        assert.equal(id, "123456");
        return [{ productId: "bookser_class_monthly", originalTransactionId: id, status: 1,
          environment: "Production", type: "Auto-Renewable Subscription", appAccountToken: account, inAppOwnershipType: "PURCHASED", expiresDate: expiresAt }];
      } },
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = "http://127.0.0.1:" + server.address().port + "/api/bookser/";
  function client(origin = "capacitor://localhost") {
    let bearer, cookie;
    return async (route, body, status = 200) => {
      const response = await fetch(root + route, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json",
          ...(bearer && { Authorization: "Bearer " + bearer }), ...(cookie && { Cookie: cookie }) },
        body: JSON.stringify(body),
      });
      const json = await response.json();
      assert.equal(response.status, status, JSON.stringify(json));
      if (json.token) bearer = json.token;
      if (response.headers.get("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
      return json;
    };
  }
  const login = { token: "teacher-proof", account: true };
  const app = client(), child = client(), web = client("http://127.0.0.1:4173");
  await app("classroom", { action: "teacher" }, 401);
  await app("classroom/billing", { action: "prepare" }, 401);
  await web("auth/exchange", login);
  await web("classroom/billing", { action: "prepare" }, 403);
  await app("auth/exchange", login);
  assert.equal((await app("classroom", { action: "teacher" })).plan, null);
  const guest = (await child("auth/guest", {})).user;
  await child("classroom/billing", { action: "prepare" }, 403);
  await child("store", { kind: "commit", reads: [], writes: [set(guest)] });
  account = (await app("classroom/billing", { action: "prepare" })).account;
  await app("classroom/billing", { action: "sync", transactionId: "123456" });
  const created = await app("classroom", { action: "create", size: 1 });
  const classId = created.classes[0].id;
  const code = created.codes[0].code;
  await child("classroom", { action: "join", profileId, code });
  const requestId = (await web("classroom", { action: "teacher" })).classes[0].seats[0].requestId;
  await app("classroom", { action: "approve", requestId, classId, seat: 1 });
  assert.equal((await child("classroom", { action: "student", profileId })).status, "approved");
  await app("account/delete", { token: login.token, uid: teacher.uid });
  assert.equal((await child("classroom", { action: "student", profileId })).status, "none");
  await app("auth/exchange", login);
  assert.equal((await app("classroom", { action: "teacher" })).plan, null);
});

test("App Review and live classes, Apple IDs, codes and scores stay separate through the same iOS session", async t => {
  const { mkdtempSync, rmSync, existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "bookser-classroom-test-"));
  const file = join(dir, "library.sqlite");
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  let sandboxAccount, primaryAccount, clock = time, pendingCheck, verificationStarted;
  const verifying = new Promise(resolve => { verificationStarted = resolve; });
  const purchase = (account, environment) => [{ appAccountToken: account, originalTransactionId: "77",
    productId: "bookser_school_monthly", status: 1, environment, type: "Auto-Renewable Subscription",
    inAppOwnershipType: "PURCHASED", expiresDate: expiresAt }];
  const server = createApp({
    file, verifyIdentity: async () => teacher,
    classroom: {
      now: () => clock,
      billing: { now: () => clock, lookup: async id =>
        purchase(primaryAccount, id === "77" ? "Production" : "Sandbox") },
      sandbox: {
        verifyApp: async proof => {
          if (proof === "broken") throw Error("bad signature");
          if (proof === "pending") await new Promise(resolve => { pendingCheck = resolve; verificationStarted(); });
          return { receiptType: proof === "live" ? "Production" : "Sandbox",
            bundleId: proof === "other" ? "wrong.app" : "kz.bookser.app" };
        },
        lookup: async id => purchase(sandboxAccount, id === "77" ? "Sandbox" : "Production"),
      },
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.ok(existsSync(file + ".education-sandbox.sqlite"));
  const root = "http://127.0.0.1:" + server.address().port + "/api/bookser/";
  function client() {
    let key;
    const send = async (route, body, expected = 200, origin = "capacitor://localhost") => {
      const response = await fetch(root + route, {method:"POST", headers:{
        Origin:origin, "Content-Type":"application/json", ...(key && {Authorization:"Bearer " + key}),
      }, body:JSON.stringify(body)});
      const json = await response.json();
      assert.equal(response.status, expected, JSON.stringify(json));
      if (json.token !== undefined) key = json.token;
      return json;
    };
    const test = (request, status, proof = "sandbox") => send(
      ["prepare","sync"].includes(request.action) ? "classroom/sandbox/billing" : "classroom/sandbox",
      { proof, request }, status);
    return { send, test };
  }
  const a = client(), b = client();
  const teachers = { action:"teacher" }, students = {action:"student",profileId};
  await a.test(teachers, 401);
  await a.send("auth/exchange", { token:"proof", account:true });
  const guest = (await b.send("auth/guest", {})).user;
  await b.send("store", { kind:"commit", reads:[], writes:[set(guest)] });
  for (const proof of ["broken","live","other"]) await a.test(teachers,403,proof);
  await a.test(teachers,400,"");
  await a.send("classroom/sandbox", { proof:"sandbox", request:teachers }, 403, "https://bookser.airl.kz");
  await b.test({action:"prepare"},403);
  sandboxAccount = (await a.test({action:"prepare"})).account;
  primaryAccount = (await a.send("classroom/billing",{action:"prepare"})).account;
  assert.notEqual(sandboxAccount,primaryAccount);
  const wrong = {action:"sync",transactionId:"88"}, buy = {action:"sync",transactionId:"77"};
  await a.test(wrong,403);
  await a.send("classroom/billing",wrong,403);
  clock += 6000;
  assert.equal((await a.test(buy)).grant.plan,"school");
  assert.equal((await a.send("classroom", teachers)).plan,null);
  const create = {action:"create",size:1};
  await a.send("classroom", create,403);
  const sandboxClass = await a.test(create);
  assert.equal((await a.send("classroom/billing",buy)).grant.plan,"school");
  const liveClass = await a.send("classroom",create);
  const joinClass = data => ({action:"join",profileId,code:data.codes[0].code});
  await b.test(joinClass(liveClass),403);
  await b.send("classroom",joinClass(sandboxClass),403);
  await b.test(joinClass(sandboxClass));
  assert.equal((await b.send("classroom",students)).status,"none");
  const room = (await a.test(teachers)).classes[0];
  assert.equal(room.seats[0].status,"pending");
  assert.equal((await a.send("classroom", teachers)).classes[0].seats[0].status,"invited");
  const approve = {action:"approve",seat:1,classId:room.id,requestId:room.seats[0].requestId};
  await a.send("classroom",approve,403);
  await a.test(approve);
  assert.equal((await b.test(students)).status,"approved");
  const start = await a.test({action:"start",classId:room.id,language:"ru"});
  assert.ok(start.classes[0].match.id);
  assert.equal((await a.send("classroom",teachers)).classes[0].match,null);
  await b.send("store",{kind:"commit",reads:[],writes:[{kind:"delete",path:path(guest)},set(guest)]});
  assert.equal((await b.test(students)).status,"none");
  assert.equal((await a.test(teachers)).classes[0].seats[0].status,"empty");
  const pending = b.test(students,401,"pending");
  await Promise.race([verifying, pending]);
  assert.ok(pendingCheck);
  await b.send("auth/logout",{});
  pendingCheck();
  await pending;
  await a.send("account/delete",{token:"proof",uid:teacher.uid});
  await a.send("auth/exchange",{token:"proof",account:true});
  assert.equal((await a.test(teachers)).plan,null);
  assert.equal((await a.send("classroom",teachers)).plan,null);
  assert.notEqual((await a.test({action:"prepare"})).account,sandboxAccount);
  assert.notEqual((await a.send("classroom/billing",{action:"prepare"})).account,primaryAccount);
});
