import type { Result, Student } from "@/lib/classroom";

export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[\s-]/g, "");
export const validCode = (raw: string) => /^[A-Z2-9]{10}$/.test(cleanCode(raw));

// Short mobile handoffs can retain the last server verdict. A stale
// authorization must close both the library and the live microphone.
export function currentSeat(student: Student, now: number) {
  return Number.isFinite(student.expiresAt) && (student.expiresAt ?? 0) > now &&
    now >= student.now && now - student.now <= 30000;
}

export function step(student: Student, now: number) {
  if (!currentSeat(student, now)) return "none";
  if (student.status !== "approved") return student.status;
  const m = student.match;
  if (!m) return "waiting";
  if (m.state === "ended" || m.endsAt <= now) return "ended";
  if (m.startsAt > now) return "countdown";
  if (m.results.some(r => r.seat === student.seat && r.correct != null)) return "done";
  if (m.questions?.length) return "quiz";
  return m.startedAt && m.text ? "read" : "invite";
}
export function standings(rows: Result[]) {
  return [...rows].sort((a, b) => (b.correct ?? -1) - (a.correct ?? -1) ||
    (b.wpm ?? -1) - (a.wpm ?? -1) || a.seat - b.seat);
}

export function remaining(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// Verified indices only. Skip, cursor motion and repeated confirmations
// cannot finish a story. Punctuation alone is not a spoken word.
export class VerifiedPassage {
  private heard = new Set<number>();
  private expected: Set<number>;
  constructor(words: string[]) {
    this.expected = new Set(words.flatMap((word, i) => /[\p{L}\p{N}]/u.test(word) ? [i] : []));
  }
  accept(indices: number[]) {
    const before = this.heard.size;
    for (const i of indices) if (this.expected.has(i)) this.heard.add(i);
    return this.heard.size - before;
  }
  get missing() { return [...this.expected].find(i => !this.heard.has(i)); }
  get verified() { return [...this.heard]; }
  get total() { return this.expected.size; }
}
