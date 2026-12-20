import type { Language } from "@/lib/types";
import { passages, type RoundScore } from "./passages";

export type Seat = 0 | 1;
export type Result = [RoundScore, RoundScore];
export const matchMinutes = 20;
// Leave time for both readers to read the short passage and retell three
// events. The original deadline still governs scores and room cleanup.
export const joinReserveMs = 2 * 60_000;
export const canJoin = (until: number, now = Date.now()) => until - now >= joinReserveMs;
export const paceMinimum = 80;

// One star per skill, shared on a tie. Pace cannot compensate for skipped text.
// The arena grants neither XP nor coins, so a friend can never change a wallet.
export function standings([a, b]: Result) {
  const pace = Math.min(a.accuracy, b.accuracy) >= paceMinimum;
  const winners = [Math.sign(a.accuracy - b.accuracy), pace ? Math.sign(a.wpm - b.wpm) : null, Math.sign(a.retell - b.retell)];
  const stars = [1, -1].map(side => winners.filter(win => win === 0 || win === side).length);
  return { winners, stars, pace };
}

export function chooseStory(language: Language, previous = -1) {
  const count = passages[language].length;
  if (previous < 0 || count < 2) return Math.floor(Math.random() * count);
  return (previous + 1 + Math.floor(Math.random() * (count - 1))) % count;
}

export interface Room {
  lang: Language;
  story: number;
  until: number;
  seats: [string, string | null];
  scores: [RoundScore | null, RoundScore | null];
  seen: [boolean, boolean];
}
export class MatchClosed extends Error {}
export class InviteTooLate extends MatchClosed {}
const reject = (): never => { throw new MatchClosed(); };

export function newRoom(language: Language, host: string): Room {
  return { lang: language, story: chooseStory(language), until: Date.now() + matchMinutes * 60000,
    seats: [host, null], scores: [null, null], seen: [false, false] };
}
function pair(list: unknown) { return Array.isArray(list) && list.length === 2; }
function validScore(score: RoundScore) {
  return !!score && Number.isInteger(score.accuracy) && score.accuracy >= 50 && score.accuracy <= 100
    && Number.isInteger(score.wpm) && score.wpm >= 0 && score.wpm <= 250 && [0, 33, 67, 100].includes(score.retell);
}
export function checkRoom(room: Room, now = Date.now()): Room {
  if (!room || !["ru", "kk", "en"].includes(room.lang) || !Number.isInteger(room.story) || !passages[room.lang][room.story]
    || !Number.isSafeInteger(room.until) || room.until <= now || room.until > now + (matchMinutes + 2) * 60000
    || !pair(room.seats) || !pair(room.scores) || !pair(room.seen) || !room.seats[0] || room.seats[0] === room.seats[1]
    || room.seats.some(id => id !== null && (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)))
    || room.scores.some(score => score !== null && (!room.seats[1] || !validScore(score)))
    || room.seen.some(seen => typeof seen !== "boolean" || (seen && room.scores.includes(null)))) reject();
  return room;
}
export type Action = { type: "join" | "leave" | "seen" | "retire" } | { type: "score"; score: RoundScore };
/** Pure, replay-safe state transition. The enclosing store transaction retries
 * with a fresh room if both devices finish or attempt to join concurrently. */
export function move(room: Room, seat: Seat, id: string, action: Action): Room | null {
  checkRoom(room);
  if (action.type === "join") {
    if (seat !== 1 || (room.seats[1] && room.seats[1] !== id)) return reject();
    if (room.seats[1] === id) return room;
    if (!canJoin(room.until)) throw new InviteTooLate();
    return checkRoom({ ...room, seats: [room.seats[0], id] });
  }
  if (room.seats[seat] !== id) return reject();
  if (action.type === "retire") {
    // A delayed poll must not let a stale "new code" button eject a friend
    // whose join already committed before the cutoff.
    if (seat !== 0) return reject();
    return room.seats[1] ? room : null;
  }
  if (action.type === "leave" && room.scores.includes(null)) return null;
  if (action.type === "score") {
    if (room.scores[seat]) return room;
    const { accuracy, wpm, retell } = action.score;
    const scores: Room["scores"] = [...room.scores];
    scores[seat] = { accuracy, wpm, retell };
    return checkRoom({ ...room, scores });
  }
  const seen: Room["seen"] = [...room.seen];
  seen[seat] = true;
  return seen.every(Boolean) ? null : checkRoom({ ...room, seen });
}
