import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCode, validCode, step, standings, VerifiedPassage, remaining } from "../src/components/classroom/model.ts";
import { copy } from "../src/components/classroom/copy.ts";
import { reviewPermits, beginReview, endReview } from "../src/lib/reviewSession.ts";

test("joining accepts one code without asking for a name or email", () => {
  assert.equal(cleanCode(" ACdw2- 55yXz "), "ACDW255YXZ");
  assert.equal(validCode(" ACdw2- 55yXz "), true);
  for (const value of ["", "ABCDE", "ACDW155YXZ", "ABC123@QWERTY", "0123456789"]) assert.equal(validCode(value),false);
});
test("no access during application, after revocation or outside the timed round", () => {
  const match = {startsAt:50, endsAt:100, state:"live", results:[]};
  const pupil = {status:"approved", match, seat:1, now:40, expiresAt:200};
  assert.equal(step({...pupil,status:"pending"},75),"pending");
  assert.equal(step({...pupil,status:"none"},75),"none");
  assert.equal(step({...pupil,expiresAt:60},75),"none");
  assert.equal(step(pupil,49),"countdown");
  assert.equal(step(pupil,51),"invite");
  Object.assign(match, {startedAt:60,text:"story"});
  assert.equal(step(pupil,70),"read");
  assert.equal(step({...pupil, expiresAt:undefined},70),"none");
  assert.equal(step({...pupil, expiresAt:70000, now:1},31000),"none");
  assert.equal(step({...pupil, now:undefined},70),"none");
  match.questions = [{text:"?"}];
  assert.equal(step(pupil,80),"quiz");
  match.results.push({seat:2,correct:3});
  assert.equal(step(pupil,83),"quiz");
  match.results.push({seat:1,correct:0});
  assert.equal(step(pupil,90),"done");
  assert.equal(step(pupil,100),"ended");
  assert.equal(remaining(300000),"5:00");
  assert.equal(remaining(-100),"0:00");
});
test("only verified speech positions complete a story, duplicates and gaps never count", () => {
  const read = new VerifiedPassage(["Однажды","—","қоян","ran"]);
  assert.equal(read.total,3);
  assert.equal(read.accept([0,0,1,3,7,-1,0.2]),2);
  assert.equal(read.missing,2);
  assert.equal(read.accept([2,3]),1);
  assert.equal(read.missing,undefined);
});
test("comprehension ranks above pace, with incomplete readings last", () => {
  const scores = [{seat:1,correct:0,wpm:60},{seat:2,correct:2,wpm:35},{seat:3,correct:null,wpm:80},{seat:4,correct:2,wpm:48}];
  assert.deepEqual(standings(scores).map(r=>r.seat),[4,2,1,3]);
});
test("all classroom controls have labels in RU, KK and EN", () => {
  for (const lang of ["kk","en"]) assert.deepEqual(Object.keys(copy[lang]).sort(),Object.keys(copy.ru).sort());
});

test("iOS student access needs this family's current parental consent, separate from teacher administration", () => {
  assert.equal(reviewPermits(true, "classroom", undefined, {action:"teacher"}), true);
  for (const action of ["student", "join", "begin", "read", "answer", "leave"]) {
    const body = {action, profileId:"abc"};
    assert.equal(reviewPermits(true, "classroom", undefined, body), false);
    const session = beginReview();
    assert.equal(reviewPermits(true, "classroom", session, body), true);
    const second = beginReview();
    assert.equal(reviewPermits(true, "classroom", session, body), false);
    endReview(second);
    assert.equal(reviewPermits(true, "classroom", second, body), false);
    assert.equal(reviewPermits(false, "classroom", undefined, body), true);
  }
});
