const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { usageLedger } = require("../usage");

function ledger(limits, clock) {
  const dir = mkdtempSync(path.join(tmpdir(), "bookser-usage-"));
  const book = usageLedger(path.join(dir, "usage.sqlite"), limits, clock);
  return { ...book, dispose: () => { book.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("recognised seconds are capped per family and month, refunds give them back", () => {
  const book = ledger({ monthlySeconds: 10 });
  try {
    const refund = book.charge("family-a", 6);
    assert.throws(() => book.charge("family-a", 5), error => error.status === 429);
    book.charge("family-b", 10); // Another family has its own month.
    refund();
    book.charge("family-a", 5);
  } finally { book.dispose(); }
});

test("ElevenLabs characters stop at the family's month and at everyone's day, Piper takes over", () => {
  let at = new Date("2026-12-04T10:00:00Z");
  const book = ledger({ monthlyVoiceChars: 1000, dailyVoiceChars: 1500 }, () => at);
  try {
    assert.equal(book.voice("family-a", 600), true);
    assert.equal(book.voice("family-a", 600), false, "the family's month is used up");
    assert.equal(book.voice("family-a", 400), true, "the rest of the family's month is still there");
    assert.equal(book.voice("family-b", 600), false, "the day's total for everyone is used up");
    assert.equal(book.voice("family-b", 500), true);
    assert.equal(book.voice("family-c", 0), false);
    at = new Date("2026-12-05T10:00:00Z");
    assert.equal(book.voice("family-b", 501), false, "family b's month remembers the 500 already spent");
    assert.equal(book.voice("family-b", 500), true);
    assert.equal(book.voice("family-c", 1000), true, "a new day for everyone");
    at = new Date("2027-01-01T10:00:00Z");
    assert.equal(book.voice("family-a", 1000), true, "a new month for the family");
  } finally { book.dispose(); }
});

test("a refused reservation is not charged against the day", () => {
  const book = ledger({ monthlyVoiceChars: 100, dailyVoiceChars: 150 });
  try {
    assert.equal(book.voice("family-a", 100), true);
    assert.equal(book.voice("family-b", 100), false, "over the day");
    assert.equal(book.voice("family-c", 50), true, "the refused request did not eat the day's budget");
  } finally { book.dispose(); }
});

test("metering is shared and durable when a speech worker closes and reopens", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bookser-usage-"));
  const file = path.join(dir, "usage.sqlite");
  const open = () => usageLedger(file, { monthlySeconds: 5 }, () => new Date("2026-12-01"));
  const first = open();
  const second = open();
  try {
    const refund = first.charge("reader", 5);
    assert.throws(() => second.charge("reader", 1), { status: 429 });
    refund();
    second.charge("reader", 4);
  } finally {
    first.close();
    second.close();
  }
  const reopened = open();
  try {
    reopened.charge("reader", 1);
    assert.throws(() => reopened.charge("reader", 1), { status: 429 });
  } finally {
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
