/**
 * The child's home screen, worked out from data the app already has: the reading path (books
 * done, the one in progress, what comes next by age band), today's goal, the week, badge progress
 * and which reward moment to celebrate on return. Pure and tested (test/childHome.test.mjs).
 */
import { bandForBook, fitFor, pickBlockReason, readerAge, type AgeBand, type PickBlock } from "./readingLevel";
import { BADGES } from "./badgeList";
import type { Achievement, Book, ChildProfile, Language, ReadingSession } from "./types";

export type PathState = "done" | "current" | "next";
export interface PathNode {
  bookId: string;
  title: string;
  state: PathState;
  /** How the node got onto the path, for its label. */
  reason: "mission" | "open" | "finished" | "suggested";
  percent: number;
  band?: AgeBand;
  block: PickBlock;
}

type PathBook = Pick<Book, "id" | "title" | "language" | "pages"> & { band?: Book["band"]; totalWords?: number; readingCategory?: Book["readingCategory"] };
type PathProfile = Pick<ChildProfile, "age" | "lastBookFit">;
type PathSession = Pick<ReadingSession, "bookId" | "bookTitle" | "completed" | "updatedAt" | "positionPct">;

/**
 * Up to three finished books, then the current one (the mission book on a first run, else the book
 * read most recently), then up to `ahead` books still to read: other open books first, then books
 * at the reader's band, shortest first. Every node is a real book the reader can open.
 */
export function readingPath({ books, sessions, profile, missionBookId, ahead = 3, behind = 3 }: {
  books: PathBook[]; sessions: PathSession[]; profile: PathProfile; missionBookId?: string | null; ahead?: number; behind?: number;
}): PathNode[] {
  const byId = new Map(books.map(book => [book.id, book]));
  const age = readerAge(profile.age);
  const node = (bookId: string, title: string, state: PathState, reason: PathNode["reason"], percent: number): PathNode => {
    const book = byId.get(bookId);
    const band = book ? bandForBook(book) : undefined;
    return { bookId, title: book?.title ?? title, state, reason, percent, band,
      block: band && state !== "done" ? pickBlockReason(age, band, profile.lastBookFit) : null };
  };
  const latest = new Map<string, PathSession>();
  for (const s of sessions) {
    const seen = latest.get(s.bookId);
    if (!seen || s.updatedAt > seen.updatedAt || (s.completed && !seen.completed)) latest.set(s.bookId, s);
  }
  const finishedIds = new Set(sessions.filter(s => s.completed).map(s => s.bookId));
  const finished = [...latest.values()].filter(s => finishedIds.has(s.bookId))
    .sort((a, b) => a.updatedAt - b.updatedAt).slice(-behind)
    .map(s => node(s.bookId, s.bookTitle, "done", "finished", 100));
  const open = [...latest.values()].filter(s => !s.completed && !finishedIds.has(s.bookId) && byId.has(s.bookId))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const used = new Set(finished.map(n => n.bookId));
  const path: PathNode[] = [...finished];
  const mission = missionBookId && byId.has(missionBookId) && !finishedIds.has(missionBookId) ? missionBookId : null;
  if (mission) path.push(node(mission, "", "current", "mission", Math.round(open.find(s => s.bookId === mission)?.positionPct ?? 0)));
  for (const s of open) {
    if (s.bookId === mission || path.length - finished.length > ahead) continue;
    path.push(node(s.bookId, s.bookTitle, path.length === finished.length ? "current" : "next", "open", Math.round(s.positionPct ?? 0)));
  }
  path.forEach(n => used.add(n.bookId));
  const words = (book: PathBook) => book.totalWords ?? book.pages.join(" ").split(/\s+/u).filter(Boolean).length;
  const suggestions = books
    .filter(book => !used.has(book.id) && !finishedIds.has(book.id) && book.readingCategory !== "reference" && book.pages.some(p => p.trim()))
    .map(book => ({ book, fit: fitFor(age, bandForBook(book)) }))
    .sort((a, b) => rank(a.fit) - rank(b.fit) || words(a.book) - words(b.book) || a.book.id.localeCompare(b.book.id));
  for (const { book } of suggestions) {
    if (path.length - finished.length >= ahead + 1) break;
    const blocked = pickBlockReason(age, bandForBook(book), profile.lastBookFit);
    if (blocked && suggestions.some(other => !pickBlockReason(age, bandForBook(other.book), profile.lastBookFit) && !path.some(n => n.bookId === other.book.id))) continue;
    path.push(node(book.id, book.title, path.length === finished.length ? "current" : "next", "suggested", 0));
  }
  return path;
}
const rank = (fit: "below" | "match" | "above") => fit === "match" ? 0 : fit === "above" ? 1 : 2;

/** YYYY-MM-DD in local time. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Minutes a reader of this age is asked for each day: short for the youngest. */
export function dailyGoalMinutes(age: number): number {
  return age <= 7 ? 10 : 15;
}

/** Minutes and words read today, from the per-day totals the sessions keep. */
export function readToday(sessions: Pick<ReadingSession, "days">[], today: string): { minutes: number; words: number } {
  let ms = 0, words = 0;
  for (const s of sessions) {
    const d = s.days?.[today];
    if (!d) continue;
    ms += d.ms ?? 0;
    words += d.words ?? 0;
  }
  return { minutes: Math.floor(ms / 60000), words };
}

export interface WeekDay { key: string; weekday: number; read: boolean; today: boolean }
/**
 * The last seven days, oldest first. A day counts as read when a session holds words for it, or
 * when it falls inside the streak the profile keeps (older sessions have no per-day totals).
 */
export function readingWeek(sessions: Pick<ReadingSession, "days" | "updatedAt">[], profile: Pick<ChildProfile, "streak" | "lastReadDay">, now = new Date()): WeekDay[] {
  const read = new Set<string>();
  for (const s of sessions) {
    for (const [key, d] of Object.entries(s.days ?? {})) if ((d.words ?? 0) > 0 || (d.ms ?? 0) > 0) read.add(key);
  }
  const days: WeekDay[] = [];
  const today = dayKey(now);
  const last = profile.lastReadDay;
  const streak = profile.streak ?? 0;
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = dayKey(date);
    let inStreak = false;
    if (last && streak > 0) {
      const lastDate = new Date(`${last}T12:00:00`);
      const gap = Math.round((new Date(`${key}T12:00:00`).getTime() - lastDate.getTime()) / 86400000);
      inStreak = gap <= 0 && gap > -streak;
    }
    days.push({ key, weekday: date.getDay(), read: read.has(key) || inStreak, today: key === today });
  }
  return days;
}

/** A streak counts while the reader read today or yesterday. */
export function liveStreak(profile: Pick<ChildProfile, "streak" | "lastReadDay">, now = new Date()): number {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  return profile.lastReadDay === today || profile.lastReadDay === yesterday ? profile.streak ?? 0 : 0;
}

/**
 * The streak a child sees. The profile's own counter moves only when a book is finished, so a day of reading
 * inside a book looked like no reading at all: here every day with read words counts, the same days «Моя неделя» lights.
 */
export function readingStreak(sessions: Pick<ReadingSession, "days">[], profile: Pick<ChildProfile, "streak" | "lastReadDay">, now = new Date()): number {
  const read = new Set<string>();
  for (const s of sessions) for (const [key, d] of Object.entries(s.days ?? {})) if ((d.words ?? 0) > 0 || (d.ms ?? 0) > 0) read.add(key);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const known = (key: string) => read.has(key) || key === profile.lastReadDay;
  if (!known(dayKey(day))) day.setDate(day.getDate() - 1);
  let count = 0;
  while (known(dayKey(day))) {
    // The profile already counted the days up to its last finished book.
    if (dayKey(day) === profile.lastReadDay) return Math.max(count + (profile.streak ?? 0), countBack(read, day) + count);
    count++;
    day.setDate(day.getDate() - 1);
  }
  return count;
}
function countBack(read: Set<string>, from: Date): number {
  const day = new Date(from);
  let count = 1;
  for (day.setDate(day.getDate() - 1); read.has(dayKey(day)); day.setDate(day.getDate() - 1)) count++;
  return count;
}

export interface BadgeProgress { id: string; earned: boolean; value: number; target: number; unit: "words" | "books" | "minutes" }
const TARGETS: Record<string, { target: number; unit: BadgeProgress["unit"] }> = {
  word_wizard: { target: 15, unit: "words" }, century_reader: { target: 100, unit: "words" }, bookworm: { target: 300, unit: "words" },
  first_story: { target: 1, unit: "books" }, story_collector: { target: 3, unit: "books" }, book_lover: { target: 5, unit: "books" },
  reading_star: { target: 3, unit: "minutes" }, real_reader: { target: 10, unit: "minutes" },
};
/** Every badge with how far the reader is from it, earned ones first in the order they were won. */
export function badgeProgress(profile: Pick<ChildProfile, "totalWords" | "totalMs" | "booksCompleted">,
  sessions: Pick<ReadingSession, "durationMs">[], achievements: Pick<Achievement, "id" | "earnedAt">[]): BadgeProgress[] {
  const earnedAt = new Map(achievements.map(a => [a.id, a.earnedAt]));
  const longest = Math.max(0, ...sessions.map(s => s.durationMs ?? 0));
  const values: Record<BadgeProgress["unit"], (id: string) => number> = {
    words: () => profile.totalWords ?? 0,
    books: () => profile.booksCompleted ?? 0,
    minutes: id => Math.floor((id === "reading_star" ? longest : profile.totalMs ?? 0) / 60000),
  };
  return BADGES.map(({ id }) => {
    const { target, unit } = TARGETS[id] ?? { target: 1, unit: "books" as const };
    const earned = earnedAt.has(id);
    return { id, earned, value: earned ? target : Math.min(values[unit](id), target), target, unit };
  }).sort((a, b) => Number(b.earned) - Number(a.earned)
    || (a.earned ? (earnedAt.get(a.id) ?? 0) - (earnedAt.get(b.id) ?? 0) : b.value / b.target - a.value / a.target));
}

/** The badge the reader is closest to, for the home screen. */
export function nextBadge(progress: BadgeProgress[]): BadgeProgress | null {
  return progress.filter(p => !p.earned).sort((a, b) => b.value / b.target - a.value / a.target)[0] ?? null;
}

export interface SeenState { coins: number; books: number; badges: string[] }
export type RewardMoment =
  | { kind: "book"; coins: number; books: number }
  | { kind: "badge"; id: string }
  | { kind: "coins"; coins: number };
/**
 * What to celebrate when the reader comes back to the shell: a finished book first, then a new
 * badge, then coins earned since the last visit. Nothing on the very first visit (no saved state)
 * and nothing when coins went down (spent in the shop or on a parent reward).
 */
export function rewardMoment(seen: SeenState | null, now: SeenState): RewardMoment | null {
  if (!seen) return null;
  const coins = now.coins - seen.coins;
  if (now.books > seen.books) return { kind: "book", coins: Math.max(0, coins), books: now.books - seen.books };
  const badge = now.badges.find(id => !seen.badges.includes(id));
  if (badge) return { kind: "badge", id: badge };
  if (coins > 0) return { kind: "coins", coins };
  return null;
}
export const seenKey = (profileId: string) => `bookser.seen.${profileId}`;

export const childTabs = ["home", "library", "heroes", "progress"] as const;
export type ChildTab = typeof childTabs[number];
export const TAB_LABEL: Record<Language, Record<ChildTab, string>> = {
  ru: { home: "Дом", library: "Книги", heroes: "Герои", progress: "Успехи" },
  kk: { home: "Үй", library: "Кітаптар", heroes: "Кейіпкер", progress: "Жетістік" },
  en: { home: "Home", library: "Books", heroes: "Heroes", progress: "Progress" },
};
export const TAB_PATH: Record<ChildTab, string> = { home: "/home", library: "/library", heroes: "/heroes", progress: "/progress" };
