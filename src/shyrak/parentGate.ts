/**
 * parentGate.ts — четырёхзначный код, закрывающий родительский дашборд.
 *
 * ЗАЧЕМ. Дашборд показывает статистику ребёнка, управление наградами и списание
 * монет. Без замка ребёнок может сам себе выдать награду — то есть вся система
 * мотивации обесценивается.
 *
 * ЧТО ЭТО НЕ ЕСТЬ. Это не защита от взломщика: код хранится в Firestore, а
 * приложение открытое. Это замок «от ребёнка» — ровно та задача, которая здесь
 * и стоит. Поэтому код не отправляется в открытом виде: хранится хеш, чтобы
 * ребёнок не подсмотрел цифры даже открыв консоль браузера.
 *
 * Модуль чистый и покрыт тестами: test/parentGate.test.mjs
 */

/** Сколько неверных попыток подряд до временной блокировки. */
export const MAX_ATTEMPTS = 5;

/** На сколько блокируем ввод после исчерпания попыток. */
export const LOCKOUT_MS = 60_000;

/** Код ровно из четырёх цифр. */
export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/**
 * Хеш кода. Соль — идентификатор аккаунта, чтобы одинаковые коды у разных
 * семей давали разные хеши, и по базе нельзя было найти «всех с кодом 1234».
 *
 * Используем SubtleCrypto (есть во всех современных браузерах). Это не защита
 * от подбора четырёх цифр — их всего 10 000, — а защита от подглядывания.
 */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`bookser:${salt}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface GateState {
  /** Сколько неверных попыток подряд. */
  attempts: number;
  /** До какого времени ввод заблокирован (0 — не заблокирован). */
  lockedUntil: number;
}

export function initialGateState(): GateState {
  return { attempts: 0, lockedUntil: 0 };
}

/** Заблокирован ли ввод прямо сейчас. */
export function isLockedOut(state: GateState, now: number): boolean {
  return state.lockedUntil > now;
}

/** Сколько секунд осталось до разблокировки. */
export function lockoutSecondsLeft(state: GateState, now: number): number {
  return Math.max(0, Math.ceil((state.lockedUntil - now) / 1000));
}

/** Регистрирует неверную попытку и при переборе включает паузу. */
export function registerFailure(state: GateState, now: number): GateState {
  const attempts = state.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) {
    // Пауза важнее счётчика: ребёнок не станет ждать минуту ради подбора,
    // а родитель, ошибшийся пару раз, не окажется заперт навсегда.
    return { attempts: 0, lockedUntil: now + LOCKOUT_MS };
  }
  return { attempts, lockedUntil: 0 };
}

/** Сбрасывает состояние после верного ввода. */
export function registerSuccess(): GateState {
  return initialGateState();
}

/** Сколько попыток осталось до паузы. */
export function attemptsLeft(state: GateState): number {
  return Math.max(0, MAX_ATTEMPTS - state.attempts);
}

/**
 * Как долго разрешение действует после верного ввода. Родителю не нужно
 * набирать код на каждый чих, но и оставлять дашборд открытым навсегда нельзя —
 * ребёнок возьмёт телефон следом.
 */
export const UNLOCK_TTL_MS = 10 * 60_000;

export function isUnlockFresh(unlockedAt: number | null, now: number): boolean {
  return unlockedAt !== null && now >= unlockedAt && now - unlockedAt < UNLOCK_TTL_MS;
}

/**
 * Сколько приложение может пробыть в фоне, не потеряв разрешение. Родитель
 * переключился на мессенджер и вернулся — код не нужен. Положил телефон, и
 * через минуту его взял ребёнок — нужен.
 */
export const BACKGROUND_GRACE_MS = 60_000;

/** Разрешение родителя: когда ввёл код и с какого момента приложение в фоне. */
export interface UnlockState {
  unlockedAt: number;
  hiddenAt: number | null;
}

export function unlockNow(now: number): UnlockState {
  return { unlockedAt: now, hiddenAt: null };
}

/** Приложение ушло в фон: запоминаем момент, но пока не запираем. */
export function unlockAfterHide(state: UnlockState | null, now: number): UnlockState | null {
  if (!state) return null;
  return state.hiddenAt === null ? { ...state, hiddenAt: now } : state;
}

/** Приложение вернулось: долгий фон снимает разрешение, короткий нет. */
export function unlockAfterShow(state: UnlockState | null, now: number): UnlockState | null {
  if (!state || !isUnlockActive(state, now)) return null;
  return state.hiddenAt === null ? state : { ...state, hiddenAt: null };
}

/** Действует ли разрешение прямо сейчас: не старше срока и не из долгого фона. */
export function isUnlockActive(state: UnlockState | null, now: number): boolean {
  if (!state || !isUnlockFresh(state.unlockedAt, now)) return false;
  return state.hiddenAt === null || (now >= state.hiddenAt && now - state.hiddenAt <= BACKGROUND_GRACE_MS);
}

/** A pending store dialog belongs to one visible visit, even if a parent unlocks again later. */
export function canUseApproval(approved: UnlockState | null, current: UnlockState | null, visible: boolean, now: number): boolean {
  return visible && approved !== null && approved === current && approved.hiddenAt === null && isUnlockActive(approved, now);
}

// ───────────────── Контрольный вопрос: путь «забыли код» ─────────────────

/**
 * Три вопроса, ответ на которые ребёнок 5-10 лет почти наверняка не знает.
 * Намеренно нет клички собаки и любимого цвета: это знает вся семья.
 */
export const RECOVERY_QUESTIONS = ["birth-city", "mother-maiden", "first-job"] as const;
export type RecoveryQuestion = (typeof RECOVERY_QUESTIONS)[number];

export interface ParentRecovery {
  question: RecoveryQuestion;
  /** Хеш нормализованного ответа, соль — uid. */
  answerHash: string;
}

export function isRecoveryQuestion(value: unknown): value is RecoveryQuestion {
  return typeof value === "string" && (RECOVERY_QUESTIONS as readonly string[]).includes(value);
}

/**
 * Ответ сравнивается без учёта регистра, лишних пробелов и буквы ё, иначе
 * «Алма-Ата» и «алма-ата » считались бы разными, а родитель остался бы без
 * доступа из-за раскладки.
 */
export function normaliseAnswer(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[.,!?;:"'«»()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ответ есть, и это не одна буква, которую подберёт любой. */
export function isValidAnswer(raw: string): boolean {
  return normaliseAnswer(raw).length >= 2;
}

export async function hashAnswer(answer: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`bookser:recovery:${salt}:${normaliseAnswer(answer)}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Хеш кода или ответа: 64 шестнадцатеричных символа SHA-256. */
export function isHashLike(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

// ───────────────── Пауза переживает закрытие окна ─────────────────

/**
 * Счётчик попыток хранится вне компонента: иначе ребёнок закрыл окно кода,
 * открыл снова и получил свежие пять попыток. Сюда же попадают неверные
 * ответы на контрольный вопрос, пауза у них общая.
 */
export function gateStorageKey(uid: string): string {
  return "bookser.parentGate." + uid;
}

export function parseGateState(raw: string | null, now: number): GateState {
  if (!raw) return initialGateState();
  try {
    const value = JSON.parse(raw) as Partial<GateState>;
    const attempts = Number.isInteger(value.attempts) ? Math.min(Math.max(value.attempts as number, 0), MAX_ATTEMPTS - 1) : 0;
    const until = typeof value.lockedUntil === "number" && Number.isFinite(value.lockedUntil) ? value.lockedUntil : 0;
    // Пауза из будущего дальше одной минуты значит, что часы перевели или запись подделана.
    const lockedUntil = until > now && until <= now + LOCKOUT_MS ? until : 0;
    return { attempts, lockedUntil };
  } catch {
    return initialGateState();
  }
}

// ───────────────── Когда спрашивать код при входе ─────────────────

export interface SetupInput {
  /** Вход через Google, Apple или Telegram, а не гостевой. */
  signedIn: boolean;
  pinHash: string | null | undefined;
  /** null, пока профили грузятся. */
  profileCount: number | null;
}

/**
 * Шаг «Придумайте родительский код» сразу после первого входа, до экрана
 * читателей. Новая семья без детей и без кода получает его здесь. Семьи,
 * которые уже читают, и гости получают тот же шаг при первом входе в
 * родительский раздел: так никто не застревает перед полкой ребёнка.
 */
export function needsSetupAtSignIn({ signedIn, pinHash, profileCount }: SetupInput): boolean {
  return signedIn && pinHash === null && profileCount === 0;
}
