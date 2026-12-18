import assert from "node:assert/strict";
import test from "node:test";
import { ConversationFlame } from "../src/lib/flameResponse.ts";
import { createExpression, expressionCue, expressionEyes, unitLight } from "../src/shyrak/bookserExpression.ts";

function hold(step, input, count = 60, fps = 30) {
  let frame;
  for (let i = 0; i < count; i++) frame = step(input, undefined, 0, 1 / fps);
  return frame;
}

test("the conversation cue beats voice delivery, and tickling temporarily takes priority", () => {
  const conversation = new ConversationFlame();
  for (const text of ["мне грустно", "I'm sad", "маған көңілсіз"]) {
    conversation.respond(text);
    assert.equal(expressionCue({ conversation }, "cheerful"), "cold");
    assert.equal(expressionCue({ conversation, cue: "laugh" }, "gentle"), "laugh");
  }
  conversation.respond("злюсь");
  assert.equal(expressionCue({ conversation }, "calm"), "angry");
  conversation.respond("");
  assert.equal(expressionCue({ conversation }, "proud"), "proud");
  assert.equal(expressionCue({ mood: "celebrate" }), "happy");
  assert.equal(expressionCue({ mood: "surprised" }), "surprised");
  assert.equal(expressionCue({ mood: "oops" }), "gold");
});

test("a soft or loud voice alone changes attention and the tips without scolding a reader", () => {
  const step = createExpression();
  const conversation = new ConversationFlame();
  for (const energy of [.25, 1]) {
    Object.assign(conversation, { pitch: .7, energy });
    const f = hold(step, { conversation });
    assert.equal(f.heat + f.frost, 0);
    assert.ok(f.plume > .2 && f.tilt > .1);
    assert.ok(expressionEyes(f).focus > 0);
  }
  conversation.quiet();
  const quiet = hold(step, { conversation });
  assert.ok(quiet.energy < .001 && quiet.tilt < .001);
});

test("the expressions are distinguishable in the eyes without colour", () => {
  const eyes = cue => expressionEyes(hold(createExpression(), { cue }));
  assert.ok(eyes("angry").tilt > .45 && eyes("cold").tilt < -.35);
  assert.ok(eyes("cold").gazeY > .5 && eyes("proud").gazeY < -.35);
  assert.ok(eyes("surprised").pupil > 1.2);
  assert.ok(eyes("laugh").lower > .4 && eyes("happy").pupil > 1.1);
});

test("red, ice, pride and reading light ease across handoffs at variable frame rates", () => {
  for (const fps of [20, 30, 60]) {
    const step = createExpression();
    let f = hold(step, { cue: "angry" }, fps * 2, fps);
    assert.ok(f.heat > .99 && f.light === 0);
    for (const cue of ["cold", "proud", "happy", "gold"]) {
      for (let i = 0; i < fps * 2; i++) {
        const previous = f;
        f = step({ cue, readingLight: 1 }, undefined, 0, 1 / fps);
        for (const key of ["heat", "frost", "pride", "joy", "light"]) {
          assert.ok(Math.abs(f[key] - previous[key]) <= 6 / fps);
        }
        assert.ok(f.light >= previous.light && f.light <= 1);
      }
    }
    assert.ok(f.heat + f.frost + f.pride + f.joy < .001);
    assert.ok(f.light > .99);
  }
  assert.deepEqual([NaN, Infinity, -2, .6, 9].map(unitLight), [0, 0, 0, .6, 1]);
});
