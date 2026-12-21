import { withReadingEdition } from "./readingEdition";
import { LOCAL_DATA, localRequest } from "./localData";
/**
 * firestore.ts — data layer. Replaces the old Express API entirely.
 *
 * Old route            → new function
 * GET  /api/profiles   → getProfiles / watchProfiles
 * POST /api/profiles   → createProfile
 * GET  /api/books      → getBooks (system + own custom, per language)
 * GET  /api/books/:id  → getBook (pages are embedded — one read)
 * POST /api/sessions   → startSession
 * PUT  /api/sessions   → saveSessionProgress / completeSession
 * GET  …/sessions      → getSessions
 * GET  …/achievements  → getAchievements
 * POST /api/custom-books    → createCustomBook (auto-pagination client-side)
 * DELETE /api/custom-books  → deleteCustomBook
 */

import {
  runTransaction,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "./bookserStore";
import { db } from "./bookserStore";
import { awardForCompletion, awardForVerifiedWords, readerWordValue, type AwardResult } from "./coins";
import { mergeVerifiedWords, validVerifiedPages } from "../../server/verified-words.mjs";
import { levelAward, levelFor, xpFor, type LevelAward } from "../shyrak/progress";
import { isProfane, maskProfanity } from "../../server/profanity.mjs";
import { taleProblem } from "../../server/taleSafety.mjs";
import { scienceShelf } from "./scienceShelf";
import { withEditionPictures } from "./pageOriginals";
import { foldCopies } from "./libraryDedupe";
import {
  queueKey, decideJoin, teamForNextPlayer,
  type JoinCandidate, type MatchStatus,
} from "./tournament";
import { BAND_RANGE, bandForText, fitFor, readerAge, type AgeBand } from "./readingLevel";
import { isRecoveryQuestion, type ParentRecovery } from "./parentGate";
import {
  EMPTY_BY_LANGUAGE,
  type Achievement,
  type Book,
  type ChildProfile,
  type Language,
  type ParentReward,
  type RewardRequest,
  type RewardRequestStatus,
  type ReadingSession,
} from "./types";

// ───────────────────────── Profiles ─────────────────────────

const profilesCol = (uid: string) => collection(db, "users", uid, "profiles");

/** Keepalive writes and simultaneous readers can pass a threshold without
 * a live UI. The family snapshot is only a hint. Re-read the actual balance
 * and paid level in a transaction so two devices cannot both claim it. */
async function recoverLevelAward(uid: string, pid: string) {
  const profile = doc(profilesCol(uid), pid);
  return runTransaction(db, async tx => {
    const p = (await tx.get(profile)).data() as ChildProfile | undefined;
    if (!p) return null;
    const bonus = levelAward(p, p.totalWords);
    if (!bonus) return { ...p, id: pid };
    tx.update(profile, { levelRewardedThrough: bonus.level, coins: increment(bonus.coins) });
    return { ...p, id: pid, levelRewardedThrough: bonus.level, coins: (p.coins ?? 0) + bonus.coins };
  });
}

export function watchProfiles(
  uid: string,
  cb: (profiles: ChildProfile[]) => void,
): () => void {
  return onSnapshot(profilesCol(uid), (snap) => {
    const profiles = snap.docs
      .map((d) => withReaderAge({ ...(d.data() as Omit<ChildProfile, "id">), id: d.id }))
      .sort((a, b) => a.createdAt - b.createdAt);
    cb(profiles);
    for (const p of profiles) {
      if (levelAward(p, p.totalWords)) void recoverLevelAward(uid, p.id).catch(() => {
        // The next snapshot or a subsequent reading transaction can retry.
      });
    }
  });
}

export async function createProfile(
  uid: string,
  data: { name: string; age: number; avatar: string; defaultLanguage: Language },
): Promise<string> {
  // Keep the parent doc present (useful for future admin/exports).
  await setDoc(
    doc(db, "users", uid),
    { updatedAt: serverTimestamp() },
    { merge: true },
  );
  const ref = await addDoc(profilesCol(uid), {
    ...data,
    createdAt: Date.now(),
    totalWords: 0,
    totalMs: 0,
    booksCompleted: 0,
    coins: 0,
    levelRewardedThrough: 1,
    unlockedAvatars: [],
    bookCompletions: {},
    coinsToday: 0,
    byLanguage: EMPTY_BY_LANGUAGE,
  });
  return ref.id;
}

export async function getProfile(
  uid: string,
  profileId: string,
): Promise<ChildProfile | null> {
  const snap = await getDoc(doc(db, "users", uid, "profiles", profileId));
  if (!snap.exists()) return null;
  const p = { ...snap.data(), id: snap.id } as ChildProfile;
  if (!levelAward(p, p.totalWords)) return withReaderAge(p);
  // Opening a book or returning to the campfire while the background
  // recovery runs must also display the settled wallet.
  const current = await recoverLevelAward(uid, profileId).catch(() => p);
  return current && withReaderAge(current);
}

/**
 * Age bands of 2026-12-11 (6–7, 8–9, 10–11, 12–14): a profile saved at 4–5 reads as a 6-year-old,
 * one saved above 14 as a 14-year-old. Only the age the app works with changes; the stored
 * document, its coins, streak, pages paid and books are left exactly as they are.
 */
function withReaderAge(profile: ChildProfile): ChildProfile {
  const age = readerAge(profile.age);
  return age === profile.age ? profile : { ...profile, age };
}

// ───────────────────────── Books ─────────────────────────

export async function getBooks(uid: string, language: Language): Promise<Book[]> {
  const col = collection(db, "books");
  const [systemSnap, ownSnap] = await Promise.all([
    getDocs(query(col, where("ownerId", "==", null), where("language", "==", language))),
    getDocs(query(col, where("ownerId", "==", uid), where("language", "==", language))),
  ]);
  const toBook = (d: (typeof systemSnap.docs)[number]): Book => withReadingEdition({
    id: d.id,
    ...(d.data() as Omit<Book, "id">),
  });
  const available = [...systemSnap.docs.map(toBook), ...ownSnap.docs.map(toBook)];
  const ids = new Set(available.map(book => book.id));
  const { libraryShelf } = await import("./licensedLibrary");
  const builtIn = [...scienceShelf, ...libraryShelf].filter(book => book.language === language && !ids.has(book.id));
  // One copy per tale: shared seeds, installed starters and the built-in shelf can hold the same one.
  return foldCopies([...available, ...builtIn]).sort((a, b) => a.title.localeCompare(b.title));
}

export async function getBook(bookId: string): Promise<Book | null> {
  const science = scienceShelf.find(book => book.id === bookId);
  if (science) return science;
  if (bookId.startsWith("bookser-library-")) {
    const { libraryShelf } = await import("./licensedLibrary");
    const book = libraryShelf.find(entry => entry.id === bookId);
    if (book) return book;
  }
  const snap = await getDoc(doc(db, "books", bookId));
  if (!snap.exists()) return null;
  return withEditionPictures(withReadingEdition({ id: snap.id, ...(snap.data() as Omit<Book, "id">) }));
}

// ───────────────── Custom books (upload feature) ─────────────────

const TARGET_WORDS_PER_PAGE = 45;
const MAX_WORDS_PER_PAGE = 65;
export const MIN_TOTAL_WORDS = 20;
export const MAX_TOTAL_WORDS = 5000;

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function splitLongParagraph(paragraph: string): string[] {
  const sentences =
    paragraph.match(/[^.!?…]+[.!?…]+["»']?\s*|[^.!?…]+$/g) ?? [paragraph];
  const chunks: string[] = [];
  let current = "";
  for (const s of sentences) {
    if (countWords(current) + countWords(s) > MAX_WORDS_PER_PAGE && current) {
      chunks.push(current.trim());
      current = s;
    } else {
      current += s;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export function paginateText(raw: string): string[] {
  const paragraphs = raw
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .flatMap((p) => (countWords(p) > MAX_WORDS_PER_PAGE ? splitLongParagraph(p) : [p]));

  const pages: string[] = [];
  let current: string[] = [];
  let currentWords = 0;
  for (const p of paragraphs) {
    const w = countWords(p);
    if (currentWords > 0 && currentWords + w > TARGET_WORDS_PER_PAGE) {
      pages.push(current.join("\n\n"));
      current = [];
      currentWords = 0;
    }
    current.push(p);
    currentWords += w;
  }
  if (current.length) pages.push(current.join("\n\n"));
  return pages;
}

export async function createCustomBook(
  uid: string,
  data: { title: string; language: Language; text: string; coverEmoji: string },
): Promise<{ id: string; pageCount: number }> {
  const totalWords = countWords(data.text);
  if (totalWords < MIN_TOTAL_WORDS || totalWords > MAX_TOTAL_WORDS) {
    throw new Error(`Текст должен быть от ${MIN_TOTAL_WORDS} до ${MAX_TOTAL_WORDS} слов`);
  }
  const pages = paginateText(data.text);
  const ref = await addDoc(collection(db, "books"), {
    title: data.title.trim().slice(0, 120),
    language: data.language,
    pages,
    totalWords,
    estimatedMinutes: Math.max(1, Math.round(totalWords / 60)),
    difficulty: "custom",
    // Категория считается из текста — она и используется для фильтров.
    band: bandForText(pages.join(" "), data.language),
    ageMin: 6,
    ageMax: 10,
    coverEmoji: data.coverEmoji || "📖",
    coverUrl: null,
    ownerId: uid,
    isCustom: true,
    createdAt: Date.now(),
  } satisfies Omit<Book, "id">);
  return { id: ref.id, pageCount: pages.length };
}

/**
 * Saves a parent's own tale prepared in the «Своя сказка» sheet: pages already split for the
 * chosen band, an optional drawn cover (a WebP data URL) and the family as the only owner.
 * Unsafe text is refused here as well as on the server (taleSafety.mjs).
 */
export async function saveOwnTale(
  uid: string,
  data: { title: string; language: Language; pages: string[]; band: AgeBand; coverEmoji: string; coverUrl: string | null },
): Promise<{ id: string; pageCount: number }> {
  const pages = data.pages.map(page => page.trim()).filter(Boolean);
  const totalWords = countWords(pages.join(" "));
  if (totalWords < MIN_TOTAL_WORDS || totalWords > MAX_TOTAL_WORDS) {
    throw new Error(`Текст должен быть от ${MIN_TOTAL_WORDS} до ${MAX_TOTAL_WORDS} слов`);
  }
  const title = data.title.trim().slice(0, 120);
  if (taleProblem(title + "\n" + pages.join("\n"))) throw new Error("unsafe-content");
  const range = [BAND_RANGE[data.band].min, BAND_RANGE[data.band].max];
  const ref = await addDoc(collection(db, "books"), {
    title,
    language: data.language,
    pages,
    totalWords,
    estimatedMinutes: Math.max(1, Math.round(totalWords / 60)),
    difficulty: "custom",
    band: data.band,
    ageMin: range[0],
    ageMax: range[1],
    coverEmoji: data.coverEmoji || "📖",
    coverUrl: data.coverUrl,
    ownerId: uid,
    isCustom: true,
    createdAt: Date.now(),
  } satisfies Omit<Book, "id">);
  return { id: ref.id, pageCount: pages.length };
}

/** Renames the family's own book: the only change a saved book takes (store.mjs, firestore.rules). */
export async function renameCustomBook(bookId: string, title: string): Promise<void> {
  const clean = title.replace(/\s+/gu, " ").trim().slice(0, 120);
  if (!clean) throw new Error("empty-title");
  if (taleProblem(clean)) throw new Error("unsafe-content");
  await updateDoc(doc(db, "books", bookId), { title: clean });
}

export async function deleteCustomBook(bookId: string): Promise<void> {
  await deleteDoc(doc(db, "books", bookId));
}

/**
 * УСТАРЕЛО. Раньше за книгу давали фиксированные 50 монет сверх монеты
 * за каждое слово. Теперь награда считается в `src/lib/coins.ts` и зависит
 * от сложности книги, повторов и возраста ребёнка. Константа оставлена
 * только чтобы не ломать старые импорты.
 * @deprecated используйте awardForCompletion из "@/lib/coins"
 */
export const BOOK_COMPLETION_BONUS = 50;

/** Локальная дата в формате YYYY-MM-DD (не UTC — важно для «сегодня»). */
function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Обновляет streak и копилку трудных слов.
 *
 * Streak растёт, если предыдущий день чтения — вчера; сохраняется, если это
 * сегодня (несколько сессий за день); и сбрасывается на 1, если был пропуск.
 * Возвращает актуальные значения, чтобы UI показал их сразу.
 */
export async function updateStreakAndHardWords(
  uid: string,
  profileId: string,
  struggledWords: string[],
): Promise<{ streak: number; grew: boolean }> {
  const ref = doc(db, "users", uid, "profiles", profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return { streak: 1, grew: true };
      const data = snap.data() as ChildProfile;

      const today = localDay();
      const yesterday = localDay(new Date(Date.now() - 86400000));
      const last = data.lastReadDay;
      let streak = data.streak ?? 0;
      let grew = false;

      if (last === today) {
        // Уже читали сегодня — streak не меняется.
      } else if (last === yesterday) {
        streak += 1;
        grew = true;
      } else {
        streak = 1;
        grew = true;
      }

      // Копим трудные слова с частотой (для отчёта показываем топ).
      const hard = { ...(data.hardWords ?? {}) };
      for (const w of struggledWords) if (!isProfane(w)) hard[w] = (hard[w] ?? 0) + 1;
      // Swear words never stay in the list, including ones banked before the filter existed.
      for (const w of Object.keys(hard)) if (isProfane(w)) delete hard[w];
      // Не даём словарю разрастаться безгранично — оставляем 40 самых частых.
      const trimmed = Object.fromEntries(
        Object.entries(hard).sort((a, b) => b[1] - a[1]).slice(0, 40),
      );

      tx.update(ref, { streak, lastReadDay: today, hardWords: trimmed });
      return { streak, grew };
    });
  } catch {
    return { streak: 0, grew: false };
  }
}

// ───────────────────────── Sessions ─────────────────────────

const sessionsCol = (uid: string, pid: string) =>
  collection(db, "users", uid, "profiles", pid, "sessions");

export async function findOpenSession(
  uid: string,
  pid: string,
  bookId: string,
): Promise<ReadingSession | null> {
  const snap = await getDocs(
    query(sessionsCol(uid, pid), where("bookId", "==", bookId), where("completed", "==", false)),
  );
  if (snap.empty) return null;
  const sessions = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<ReadingSession, "id">),
  }));
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** Concurrent opens, including a returning guest on the other origin, share one bookmark. */
export async function openReadingSession(uid: string, pid: string, book: Book): Promise<ReadingSession> {
  const existing = await findOpenSession(uid,pid,book.id);
  const sessions = sessionsCol(uid,pid);
  const pointer = doc(profilesCol(uid),pid,"openBooks",book.id);
  const freshRef = doc(sessions);
  const profile = doc(profilesCol(uid), pid);
  return runTransaction(db, async tx => {
    const [link, reader] = await Promise.all([tx.get(pointer), tx.get(profile)]);
    const linked = link.get("sessionId");
    const p = reader.data() as ChildProfile | undefined;
    if (!p) throw new Error("Reading profile unavailable.");
    // Establish a baseline before any checkpoint, including a tab closing
    // halfway through the first reading since this feature was added.
    const startLedger = () => {
      if (p.levelRewardedThrough === undefined) tx.update(profile, { levelRewardedThrough: levelFor(xpFor(p)).level });
    };
    for (const id of new Set([linked, existing?.id])) {
      if (typeof id !== "string" || !id) continue;
      const snap = await tx.get(doc(sessions,id));
      if (snap.exists() && snap.get("bookId") === book.id && !snap.get("completed")) {
        startLedger();
        if (id !== linked) tx.set(pointer,{sessionId:id});
        return { ...snap.data(), id } as ReadingSession;
      }
    }
    const now=Date.now();
    const data: Omit<ReadingSession,"id"> = {
      bookId:book.id, bookTitle:book.title, language:book.language, pageCount:book.pages.length,
      startedAt:now, updatedAt:now, currentPage:0, currentWordIndex:0, wordsRead:0, durationMs:0,
      skippedWords:0, positionPct:0, wpm:0, completed:false,
    };
    startLedger();
    tx.set(freshRef,data); tx.set(pointer,{sessionId:freshRef.id});
    return {...data,id:freshRef.id};
  });
}

/** READ-10: fire-and-forget autosave. Also feeds words/time aggregates
 *  incrementally so "Стоп, продолжу позже" keeps stats in sync. */
export async function saveSessionProgress(
  uid: string,
  pid: string,
  sessionId: string,
  data: Pick<ReadingSession, "currentPage" | "currentWordIndex" | "wordsRead" | "durationMs" | "wpm" | "oralConfirmed" | "oralTotal" | "skippedWords" | "struggledWords" | "positionPct" | "pageCount" | "nextWord" | "readingRevision" | "verifiedPages">,
  capturedAt = Date.now(),
  hint?: { before: number; added: number; paid?: number; background?: boolean },
): Promise<LevelAward | null> {
  // A cursor offset or a stale count is never worth XP. The merge on both
  // paths preserves the server's legacy total and unions confirmed indices.
  if (data.verifiedPages !== undefined && !validVerifiedPages(data.verifiedPages)) throw new Error("Invalid reading checkpoint.");
  const confirmedWords = Object.values(data.verifiedPages ?? {}).reduce((count, indices) => count + new Set(indices).size, 0);
  data = { ...data, wordsRead: confirmedWords };
  // Keep ordinary VPS checkpoints and background saves at one request.
  // Crossing the next XP threshold uses the same optimistic transaction
  // as the Firestore client. The hint can never authorize a payment.
  const crossing = !hint || levelAward({ totalWords: hint.before, levelRewardedThrough: hint.paid }, hint.before + hint.added);
  if (LOCAL_DATA && (!crossing || hint?.background || (typeof document !== "undefined" && document.hidden))) {
    await localRequest("checkpoint", {
      uid, profileId: pid, sessionId, data, capturedAt, offset: new Date(capturedAt).getTimezoneOffset(),
    }, undefined, true);
    return null;
  }
  const session = doc(sessionsCol(uid, pid), sessionId);
  const profile = doc(profilesCol(uid), pid);
  return runTransaction(db, async tx => {
    const [previous, reader] = await Promise.all([tx.get(session), tx.get(profile)]);
    if (!previous.exists() || previous.get("completed") || (previous.get("checkpointAt") ?? 0) > capturedAt) return null;
    if (!reader.exists()) throw new Error("Reading profile unavailable.");
    const p = reader.data() as ChildProfile;
    const credit = mergeVerifiedWords(previous.data() as ReadingSession, data);
    const words = credit.wordsRead - (previous.get("wordsRead") || 0);
    const ms = Math.max(0, data.durationMs - (previous.get("durationMs") || 0));
    const day = localDay(new Date(capturedAt));
    const skipped = Math.max(0, (data.skippedWords || 0) - (previous.get("skippedWords") || 0));
    const confirmed = Math.max(0, (data.oralConfirmed ?? 0) - (previous.get("oralConfirmed") || 0));
    const total = Math.max(0, (data.oralTotal ?? 0) - (previous.get("oralTotal") || 0));
    tx.update(session, { ...data,
      ...(confirmed || total ? { ["days."+day+".oralConfirmed"]: increment(confirmed), ["days."+day+".oralTotal"]: increment(total) } : {}),
      ...(data.oralTotal === undefined ? {} : { oralConfirmed: increment(confirmed), oralTotal: increment(total) }),
      ...(previous.get("days") || previous.get("legacyDay") ? {} : {legacyDay:localDay(new Date(previous.get("updatedAt") || capturedAt))}),
      ...((words || ms || skipped) ? { ["days."+day+".words"]:increment(words), ["days."+day+".ms"]:increment(ms), ["days."+day+".skipped"]:increment(skipped) } : {}),
      ...credit,
      durationMs: (previous.get("durationMs") || 0) + ms,
      skippedWords: (previous.get("skippedWords") || 0) + skipped,
      checkpointAt: capturedAt, updatedAt: capturedAt });
    const bonus = levelAward(p, (p.totalWords ?? 0) + words);
    if (words || ms || bonus) tx.update(profile, {
      totalWords: increment(words), totalMs: increment(ms),
      ...(bonus ? { levelRewardedThrough: bonus.level, coins: increment(bonus.coins) } : {}),
    });
    return bonus;
  });
}

/**
 * Завершение книги. Награды за подтверждённые слова и уровни считаются отдельно.
 *
 * Раньше монеты капали ещё и по ходу чтения (за каждое слово). Из-за этого
 * ребёнок мог перечитывать одни и те же страницы и бесконечно копить, минуя
 * любые ограничения. Теперь награда выдаётся один раз — за дочитанную книгу,
 * и считается в `awardForCompletion`, где учитываются повторы, соответствие
 * возрасту и дневной потолок.
 *
 * Всё делается в транзакции: без неё два быстрых завершения (или две вкладки)
 * начислили бы награду дважды.
 */
export async function completeSession(
  uid: string,
  pid: string,
  sessionId: string,
  language: Language,
  finalMs: number,
  award: {
    bookId: string;
    wordsRead: number;
    band: AgeBand;
    childAge: number;
    quiz?: ReadingSession["quiz"];
    /** The last graded retelling of the book: the score and the points the child left out. */
    retell?: { score: number; missed: string[] };
  },
): Promise<{ coins: number; baseCoins: number; reason: AwardResult["reason"]; quiet?: boolean }> {
  const profRef = doc(db, "users", uid, "profiles", pid);
  const sessRef = doc(sessionsCol(uid, pid), sessionId);
  const today = localDay();

  return runTransaction(db, async (tx) => {
    const [snap, existing] = await Promise.all([tx.get(profRef), tx.get(sessRef)]);
    if (!existing.exists() || !snap.exists()) throw new Error("Reading session unavailable.");
    if (existing.get("completed")) return { coins: 0, baseCoins: 0, reason: "none" as const };
    // Answering after browsing a story is useful, but is not a read-aloud
    // completion. Keep the quiz without touching the wallet, streak or cards.
    if (!(existing.get("wordsRead") > 0) || award.wordsRead <= 0) {
      tx.update(sessRef, { currentPage: 0, currentWordIndex: 0, positionPct: 0, nextWord: "",
        ...(award.quiz ? { quiz: award.quiz, quizDay: today } : {}), updatedAt: Date.now() });
      return { coins: 0, baseCoins: 0, reason: "none" as const, quiet: true };
    }
    const p = snap.data() as ChildProfile;

    const completions = p.bookCompletions ?? {};
    const previousCompletions = completions[award.bookId] ?? 0;
    // Счётчик за сегодня сбрасывается, если наступил новый день.
    const earnedToday = p.coinsTodayDay === today ? (p.coinsToday ?? 0) : 0;

    const fit = fitFor(award.childAge, award.band);
    const result = awardForCompletion({
      wordsRead: award.wordsRead,
      band: award.band,
      fit,
      previousCompletions,
      earnedToday,
    });

    tx.update(sessRef, { completed: true, positionPct: 100, ...(award.quiz ? { quiz: award.quiz, quizDay: today } : {}),
      ...(award.retell ? { retell: { score: award.retell.score, missed: award.retell.missed.map(point => maskProfanity(point).slice(0, 120)).slice(0, 3) } } : {}),
      updatedAt: Date.now() });
    tx.update(profRef, {
      booksCompleted: increment(1),
      coins: increment(result.coins),
      coinsToday: earnedToday + result.coins,
      coinsTodayDay: today,
      [`bookCompletions.${award.bookId}`]: previousCompletions + 1,
      lastBookFit: fit,
      [`byLanguage.${language}.books`]: increment(1),
      [`byLanguage.${language}.ms`]: increment(finalMs),
    });

    return result;
  });
}

export async function getSessions(
  uid: string,
  pid: string,
): Promise<ReadingSession[]> {
  const snap = await getDocs(sessionsCol(uid, pid));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ReadingSession, "id">) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function watchReadingSessions(uid: string, pid: string, onChange: (items: ReadingSession[]) => void, onError: () => void) {
  return onSnapshot(sessionsCol(uid, pid), snapshot => {
    const rows = snapshot.docs.map(d => ({ ...d.data(), id: d.id } as ReadingSession));
    onChange(rows.sort((a, b) => b.updatedAt - a.updatedAt));
  }, onError);
}

export function savePronunciationAttempt(uid: string, profileId: string, sessionId: string, word: string,
  status: keyof Omit<NonNullable<ReadingSession["pronunciation"]>, "practiceWords">) {
  const ref = doc(sessionsCol(uid, profileId), sessionId);
  const day = localDay();
  return runTransaction(db, async tx => {
    const session = await tx.get(ref);
    if (!session.exists() || session.get("completed")) throw new Error("Reading session unavailable.");
    const metrics: NonNullable<ReadingSession["pronunciation"]> = {
      matched: 0, practice: 0, unclear: 0, ...session.get("pronunciation"),
    };
    metrics[status]++;
    if (status === "practice") metrics.practiceWords = [...new Set([...(metrics.practiceWords ?? []), word])].slice(-20);
    const legacyDay = !session.get("days") && !session.get("legacyDay")
      ? { legacyDay: localDay(new Date(session.get("updatedAt") ?? Date.now())) } : {};
    tx.update(ref, { pronunciation: metrics, [`days.${day}.${status}`]: increment(1), ...legacyDay });
  });
}

// ───────────────────────── Achievements ─────────────────────────

export async function getAchievements(
  uid: string,
  pid: string,
): Promise<Achievement[]> {
  const snap = await getDocs(
    collection(db, "users", uid, "profiles", pid, "achievements"),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as { earnedAt: number }) }));
}

export async function awardAchievement(
  uid: string,
  pid: string,
  badgeId: string,
): Promise<boolean> {
  const ref = doc(db, "users", uid, "profiles", pid, "achievements", badgeId);
  const existing = await getDoc(ref);
  if (existing.exists()) return false;
  await setDoc(ref, { earnedAt: Date.now() });
  return true;
}


// ───────────────────── Магазин персонажей ─────────────────────

export type PurchaseResult =
  | { ok: true; coinsLeft: number }
  | { ok: false; reason: "not_enough" | "already_owned" | "error"; coinsLeft?: number };

/**
 * Покупка персонажа за монеты.
 *
 * Выполняется в транзакции: без неё два быстрых нажатия (или две вкладки)
 * списали бы монеты дважды либо купили бы уже открытого персонажа.
 */
export async function purchaseAvatar(
  uid: string,
  profileId: string,
  avatarId: string,
  price: number,
): Promise<PurchaseResult> {
  const ref = doc(db, "users", uid, "profiles", profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return { ok: false, reason: "error" } as PurchaseResult;
      const data = snap.data() as ChildProfile;
      const owned = data.unlockedAvatars ?? [];
      const coins = data.coins ?? 0;

      if (owned.includes(avatarId)) {
        return { ok: false, reason: "already_owned", coinsLeft: coins } as PurchaseResult;
      }
      if (coins < price) {
        return { ok: false, reason: "not_enough", coinsLeft: coins } as PurchaseResult;
      }

      tx.update(ref, {
        coins: coins - price,
        unlockedAvatars: [...owned, avatarId],
      });
      return { ok: true, coinsLeft: coins - price } as PurchaseResult;
    });
  } catch {
    return { ok: false, reason: "error" };
  }
}

/** Смена внешнего вида на уже открытого персонажа (или эмодзи). */
export async function setProfileAvatar(
  uid: string,
  profileId: string,
  avatar: string,
): Promise<void> {
  await updateDoc(doc(db, "users", uid, "profiles", profileId), { avatar });
}


// ───────────────────── Родительские награды ─────────────────────
//
// Модель: награды и запросы живут на уровне аккаунта (users/{uid}), а не
// профиля, потому что родитель один задаёт список для всех своих детей.
// Монеты у каждого ребёнка свои — списываются с конкретного профиля.

const rewardsCol = (uid: string) => collection(db, "users", uid, "rewards");
const requestsCol = (uid: string) => collection(db, "users", uid, "rewardRequests");

/** Список наград, которые создал родитель. */
export async function getRewards(uid: string): Promise<ParentReward[]> {
  const snap = await getDocs(query(rewardsCol(uid), orderBy("price", "asc")));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParentReward, "id">) }));
}

/** Добавить новую награду. */
export async function addReward(
  uid: string,
  reward: Omit<ParentReward, "id" | "createdAt" | "active">,
): Promise<string> {
  const ref = await addDoc(rewardsCol(uid), {
    ...reward,
    createdAt: Date.now(),
    active: true,
  });
  return ref.id;
}

/** Изменить награду (название, цену, иконку, видимость). */
export async function updateReward(
  uid: string,
  rewardId: string,
  patch: Partial<Pick<ParentReward, "title" | "emoji" | "price" | "active">>,
): Promise<void> {
  await updateDoc(doc(db, "users", uid, "rewards", rewardId), patch);
}

/** Удалить награду. */
export async function deleteReward(uid: string, rewardId: string): Promise<void> {
  await deleteDoc(doc(db, "users", uid, "rewards", rewardId));
}

/**
 * Ребёнок запрашивает награду. Монеты пока НЕ списываются — только когда
 * родитель подтвердит. Проверяем, что монет достаточно на момент запроса,
 * чтобы не создавать заведомо невыполнимые заявки.
 */
export async function requestReward(
  uid: string,
  profile: ChildProfile,
  reward: ParentReward,
): Promise<{ ok: boolean; reason?: "not_enough" | "error" }> {
  if ((profile.coins ?? 0) < reward.price) return { ok: false, reason: "not_enough" };
  try {
    await addDoc(requestsCol(uid), {
      rewardId: reward.id,
      rewardTitle: reward.title,
      rewardEmoji: reward.emoji,
      ...(reward.photo ? { rewardPhoto: reward.photo } : {}),
      price: reward.price,
      profileId: profile.id,
      profileName: profile.name,
      status: "requested" as RewardRequestStatus,
      requestedAt: Date.now(),
    });
    return { ok: true };
  } catch {
    return { ok: false, reason: "error" };
  }
}

/** Открытые (ещё не решённые) запросы — для родительского дашборда. */
export async function getPendingRequests(uid: string): Promise<RewardRequest[]> {
  const snap = await getDocs(
    query(requestsCol(uid), where("status", "==", "requested")),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<RewardRequest, "id">) }))
    .sort((a, b) => b.requestedAt - a.requestedAt);
}

/**
 * Родитель подтверждает выдачу: монеты списываются с профиля ребёнка в
 * транзакции (чтобы нельзя было подтвердить дважды или уйти в минус).
 */
export async function approveRewardRequest(
  uid: string,
  request: RewardRequest,
): Promise<{ ok: boolean; reason?: "not_enough" | "already_resolved" | "error" }> {
  const reqRef = doc(db, "users", uid, "rewardRequests", request.id);
  const profRef = doc(db, "users", uid, "profiles", request.profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const [reqSnap, profSnap] = await Promise.all([tx.get(reqRef), tx.get(profRef)]);
      if (!reqSnap.exists() || !profSnap.exists()) return { ok: false, reason: "error" as const };
      const req = reqSnap.data() as RewardRequest;
      if (req.status !== "requested") return { ok: false, reason: "already_resolved" as const };

      const prof = profSnap.data() as ChildProfile;
      const coins = prof.coins ?? 0;
      if (coins < request.price) return { ok: false, reason: "not_enough" as const };

      tx.update(profRef, {
        coins: coins - request.price,
        coinsSpent: (prof.coinsSpent ?? 0) + request.price,
      });
      tx.update(reqRef, { status: "approved", resolvedAt: Date.now() });
      return { ok: true as const };
    });
  } catch {
    return { ok: false, reason: "error" };
  }
}

/** Родитель отклоняет запрос — монеты не трогаются. */
export async function declineRewardRequest(uid: string, requestId: string): Promise<void> {
  await updateDoc(doc(db, "users", uid, "rewardRequests", requestId), {
    status: "declined",
    resolvedAt: Date.now(),
  });
}

/** Pay only words present in the saved reading checkpoint, once per page and book. */
export async function awardPage(
  uid: string, pid: string, sessionId: string, bookId: string, pageIndex: number,
): Promise<{ coins: number; credited: number[] }> {
  const profRef = doc(db, "users", uid, "profiles", pid);
  const sessionRef = doc(sessionsCol(uid, pid), sessionId);
  const today = localDay();
  return runTransaction(db, async tx => {
    const [profileSnapshot, sessionSnapshot] = await Promise.all([tx.get(profRef), tx.get(sessionRef)]);
    const profile = profileSnapshot.data() as ChildProfile | undefined;
    const session = sessionSnapshot.data() as ReadingSession | undefined;
    if (!profile || session?.bookId !== bookId || pageIndex <= (profile.pagesAwarded?.[bookId] ?? -1)) {
      return { coins: 0, credited: [] };
    }
    const entries = profile.paidReadingWords ?? {};
    const bookEntries = entries[bookId] ?? {};
    const verified = session.verifiedPages?.[pageIndex] ?? [];
    const paid = bookEntries[pageIndex] ?? [];
    const earnedToday = profile.coinsTodayDay === today ? (profile.coinsToday ?? 0) : 0;
    // A word is worth more to a younger reader (coins.ts readerWordValue): the same minute of reading pays alike.
    const result = awardForVerifiedWords(verified, paid, earnedToday, readerWordValue(profile.age));
    if (result.paid.length > paid.length) {
      tx.update(profRef, {
        paidReadingWords: { ...entries, [bookId]: { ...bookEntries, [pageIndex]: result.paid } },
        ...(result.coins > 0 ? { coins: increment(result.coins), coinsToday: earnedToday + result.coins, coinsTodayDay: today } : {}),
      });
    }
    return { coins: result.coins, credited: result.credited };
  });
}

/**
 * Родительский код и контрольный вопрос одним чтением: оба живут в документе
 * семьи и хранятся ХЕШАМИ, а не открытым текстом. Ребёнок не должен подсмотреть
 * их, открыв консоль или экспорт данных.
 */
export interface ParentAccess {
  pinHash: string | null;
  recovery: ParentRecovery | null;
}

export async function getParentAccess(uid: string): Promise<ParentAccess> {
  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.exists() ? (snap.data() as { parentPinHash?: string | null; parentRecovery?: Partial<ParentRecovery> | null }) : {};
  const recovery = data.parentRecovery;
  return {
    pinHash: data.parentPinHash ?? null,
    recovery: recovery && isRecoveryQuestion(recovery.question) && typeof recovery.answerHash === "string"
      ? { question: recovery.question, answerHash: recovery.answerHash } : null,
  };
}

/** Контрольный вопрос для сброса кода. Ответ хранится хешем, как и сам код. */
export async function setParentRecovery(uid: string, recovery: ParentRecovery | null): Promise<void> {
  await setDoc(doc(db, "users", uid), { parentRecovery: recovery }, { merge: true });
}

/**
 * Новый код и (если задан) контрольный вопрос одной записью: родитель не
 * должен оказаться с кодом, но без пути «забыли код», из-за обрыва сети.
 */
export async function saveParentAccess(uid: string, pinHash: string, recovery?: ParentRecovery): Promise<void> {
  await setDoc(doc(db, "users", uid), recovery ? { parentPinHash: pinHash, parentRecovery: recovery } : { parentPinHash: pinHash }, { merge: true });
}

/** Работа по математике, отправленная ребёнком на проверку родителю. */
export async function submitMathSolution(
  uid: string,
  profileId: string,
  data: {
    taskId: string; photo: string; difficulty: string; grade: number;
    coins: number; authenticity: string; authenticityReasons: string[];
  },
): Promise<void> {
  await addDoc(collection(db, "users", uid, "mathSolutions"), {
    ...data,
    profileId,
    status: "pending",
    submittedAt: Date.now(),
  });
}

export interface LeaderboardRow {
  profileId: string;
  name: string;
  avatar: string;
  coins: number;
}

/**
 * Общий рейтинг детей по монетам.
 *
 * Читается из отдельной коллекции `leaderboard`, а не из профилей: профили
 * лежат под users/{uid} и закрыты правилами так, что чужие данные не видны —
 * и это правильно. Поэтому публикуем ровно тот минимум, который нужен для
 * рейтинга: имя, аватар, монеты. Ни возраста, ни статистики чтения.
 */
export async function getLeaderboard(limitCount = 50): Promise<LeaderboardRow[]> {
  const snap = await getDocs(
    query(collection(db, "leaderboard"), orderBy("coins", "desc"), limit(limitCount)),
  );
  return snap.docs.map((d) => {
    const v = d.data() as Omit<LeaderboardRow, "profileId">;
    return { profileId: d.id, name: v.name, avatar: v.avatar, coins: v.coins };
  });
}

/** Публикует запись ребёнка в общий рейтинг. */
export async function publishToLeaderboard(
  profileId: string,
  row: { name: string; avatar: string; coins: number },
): Promise<void> {
  await setDoc(doc(db, "leaderboard", profileId), {
    name: row.name, avatar: row.avatar, coins: row.coins,
    updatedAt: Date.now(),
  });
}

/**
 * Монеты за решённую задачу по математике — ровно один раз на задачу.
 *
 * Раньше здесь было простое увеличение счётчика, и одну и ту же задачу можно
 * было решать повторно, получая монеты каждый раз. Теперь выполненные задачи
 * отмечаются, и повтор не оплачивается — та же логика, что защищает страницы
 * книг от повторной оплаты.
 */
export async function awardMathCoins(
  uid: string, profileId: string, coins: number, taskId: string,
): Promise<{ awarded: number }> {
  const ref = doc(db, "users", uid, "profiles", profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return { awarded: 0 };
      const p = snap.data() as ChildProfile;
      const solved = p.solvedTasks ?? {};
      if (solved[taskId]) return { awarded: 0 }; // уже оплачено

      tx.update(ref, {
        coins: increment(coins),
        [`solvedTasks.${taskId}`]: Date.now(),
      });
      void publishToLeaderboard(profileId, {
        name: p.name, avatar: p.avatar, coins: (p.coins ?? 0) + coins,
      }).catch(() => {});
      return { awarded: coins };
    });
  } catch {
    return { awarded: 0 };
  }
}

/**
 * Награда за матч — ровно один раз на матч.
 *
 * Начисление идёт с клиента (сервер тут не нужен: матч короткий, а игроков
 * мало), поэтому защита от повтора обязана быть в данных. Без неё ребёнок,
 * открывший консоль, начислял бы себе награду сколько угодно раз.
 */
export async function awardMatchCoins(
  uid: string, profileId: string, matchId: string, coins: number,
): Promise<{ awarded: number }> {
  const ref = doc(db, "users", uid, "profiles", profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return { awarded: 0 };
      const p = snap.data() as ChildProfile;
      const paid = p.paidMatches ?? {};
      if (paid[matchId]) return { awarded: 0 };

      tx.update(ref, {
        coins: increment(coins),
        [`paidMatches.${matchId}`]: Date.now(),
      });
      void publishToLeaderboard(profileId, {
        name: p.name, avatar: p.avatar, coins: (p.coins ?? 0) + coins,
      }).catch(() => {});
      return { awarded: coins };
    });
  } catch {
    return { awarded: 0 };
  }
}

// ───────────────────── Турниры: подбор и ход матча ─────────────────────

/**
 * Ищет открытый матч нужного режима или создаёт новый.
 *
 * Подбор идёт транзакцией по одному документу-очереди: без неё двое детей,
 * нажавших «Играть» одновременно, создали бы два матча и остались бы ждать
 * каждый в своём. Транзакция гарантирует, что второй игрок увидит созданный
 * первым матч и присоединится к нему.
 */
export async function findOrCreateMatch(args: {
  kind: "math" | "reading";
  mode: "1v1" | "2v2" | "3v3";
  grade: number;
  player: { profileId: string; name: string; avatar: string };
  /** Строит раунды по классу — вызывается, когда состав известен. */
  buildRounds: (grade: number) => { question: string; options: string[]; correct: number }[];
}): Promise<string> {
  const teamSize = { "1v1": 1, "2v2": 2, "3v3": 3 }[args.mode];
  const total = teamSize * 2;
  // Ключ БЕЗ класса: иначе дети разного возраста стоят в разных очередях
  // и не находят друг друга — именно так и было.
  const queueRef = doc(db, "matchQueue", queueKey(args.kind, args.mode));
  const now = Date.now();

  return runTransaction(db, async (tx) => {
    const qSnap = await tx.get(queueRef);
    const openId = qSnap.exists() ? (qSnap.data() as { openMatchId?: string }).openMatchId : null;

    // Все чтения выполняем ДО записей — этого требует Firestore.
    let candidate: JoinCandidate | null = null;
    let mRef = null as ReturnType<typeof doc> | null;
    if (openId) {
      mRef = doc(db, "matches", openId);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists()) {
        const d = mSnap.data() as { status: MatchStatus; players: { profileId: string }[]; createdAt: number };
        candidate = { status: d.status, players: d.players ?? [], createdAt: d.createdAt ?? 0 };
      }
    }

    const decision = decideJoin(candidate, args.player.profileId, args.mode, now);

    if (decision.action === "join" && openId && mRef && candidate) {
      const team = teamForNextPlayer(candidate.players.length, args.mode);
      const players = [...(candidate.players as object[]), { ...args.player, team, grade: args.grade }];
      const full = players.length >= total;

      const update: Record<string, unknown> = { players };
      if (full) {
        update.status = "playing";
        update.roundDeadline = now + 20_000;
        // Задачи подбираем по МЛАДШЕМУ участнику: старшему лёгкая задача
        // не навредит, а младшему непосильная испортит игру.
        const grades = players.map((p) => (p as { grade?: number }).grade ?? args.grade);
        update.rounds = args.buildRounds(Math.min(...grades));
      }
      tx.update(mRef, update);
      if (full) tx.set(queueRef, { openMatchId: null }, { merge: true });
      return openId;
    }

    // Создаём новый матч и делаем его открытым в очереди.
    const newRef = doc(collection(db, "matches"));
    tx.set(newRef, {
      kind: args.kind, mode: args.mode, grade: args.grade,
      status: total === 1 ? "playing" : "waiting",
      players: [{ ...args.player, team: "A", grade: args.grade }],
      // Раунды пока по своему классу; при заполнении пересчитаются по младшему.
      rounds: args.buildRounds(args.grade),
      currentRound: 0,
      roundDeadline: total === 1 ? now + 20_000 : 0,
      answers: {},
      createdAt: now,
    });
    tx.set(queueRef, { openMatchId: newRef.id }, { merge: true });
    return newRef.id;
  });
}

/** Убирает игрока из ожидающего матча — при выходе с экрана поиска. */
export async function leaveWaitingMatch(matchId: string, profileId: string): Promise<void> {
  const ref = doc(db, "matches", matchId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const d = snap.data() as { status: string; players: { profileId: string }[] };
      if (d.status !== "waiting") return; // матч уже начался — выходить поздно
      const players = (d.players ?? []).filter((p) => p.profileId !== profileId);
      if (players.length === 0) {
        // Последний ушёл — матч больше не нужен, и очередь на него указывать
        // не должна, иначе следующий игрок будет ждать в пустой комнате.
        tx.delete(ref);
      } else {
        tx.update(ref, { players });
      }
    });
  } catch {
    /* не критично: устаревший матч всё равно отсеется по времени */
  }
}

/** Следит за матчем в реальном времени. */
export function watchMatch(matchId: string, cb: (m: Record<string, unknown> | null) => void) {
  return onSnapshot(doc(db, "matches", matchId), (snap) => {
    cb(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  });
}

/** Записывает ответ игрока. Ответ нельзя переписать — ключ уникален по раунду. */
export async function submitMatchAnswer(
  matchId: string, round: number, profileId: string, option: number, ms: number,
): Promise<void> {
  await updateDoc(doc(db, "matches", matchId), {
    [`answers.${round}:${profileId}`]: { option, ms },
  });
}

/**
 * Переводит матч на следующий раунд.
 *
 * Вызвать может любой клиент — кто первым заметил, что раунд закрыт. Условие
 * `currentRound == expected` делает повторные вызовы безвредными: второй
 * клиент просто не пройдёт проверку, и раунд не перескочит через один.
 */
export async function advanceMatchRound(
  matchId: string, expectedRound: number, totalRounds: number,
): Promise<void> {
  const ref = doc(db, "matches", matchId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const m = snap.data() as { currentRound: number };
      if (m.currentRound !== expectedRound) return; // кто-то уже перевёл
      const next = expectedRound + 1;
      if (next >= totalRounds) {
        tx.update(ref, { status: "finished", currentRound: next });
      } else {
        tx.update(ref, { currentRound: next, roundDeadline: Date.now() + 20_000 });
      }
    });
  } catch {
    /* гонка — другой клиент уже перевёл раунд, это нормально */
  }
}

/** Выдаёт турнирного героя победителю, если у него его ещё нет. */
export async function grantTournamentAvatar(
  uid: string, profileId: string, avatarId: string,
): Promise<boolean> {
  const ref = doc(db, "users", uid, "profiles", profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return false;
      const p = snap.data() as ChildProfile;
      const owned = p.unlockedAvatars ?? [];
      if (owned.includes(avatarId)) return false;
      tx.update(ref, { unlockedAvatars: [...owned, avatarId] });
      return true;
    });
  } catch {
    return false;
  }
}

/**
 * Выдаёт карточку за выполненную работу — ровно один раз на работу.
 * Возвращает id карточки, если она новая, иначе null.
 */
export async function grantCard(
  uid: string, profileId: string, workId: string, cardId: string,
): Promise<string | null> {
  const ref = doc(db, "users", uid, "profiles", profileId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return null;
      const p = snap.data() as ChildProfile;
      const granted = p.cardWorks ?? {};
      if (granted[workId]) return null; // за эту работу карточка уже выдана

      const owned = p.cards ?? [];
      const isNew = !owned.includes(cardId);
      tx.update(ref, {
        [`cardWorks.${workId}`]: Date.now(),
        ...(isNew ? { cards: [...owned, cardId] } : {}),
      });
      return isNew ? cardId : null;
    });
  } catch {
    return null;
  }
}
