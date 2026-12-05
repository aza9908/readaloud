/**
 * Серия: сколько слов подряд ребёнок прочитал верно, без промаха.
 *
 * Это маленький внешний стор, а не React-состояние: слова подтверждаются
 * порциями во время чтения, и перерисовывать ради этого всю страницу нельзя
 * (инвариант 1). Подписываются только крошечные виджеты серии.
 */

export const COMBO_MILESTONES = [5, 10, 20, 35, 50, 75, 100] as const;

export interface ComboStore {
  get(): number;
  best(): number;
  /** Adds verified words; returns the milestone crossed by this batch, if any. */
  add(words: number): number | null;
  reset(): void;
  subscribe(listener: () => void): () => void;
}

export function createComboStore(): ComboStore {
  let value = 0;
  let top = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(listener => listener());
  return {
    get: () => value,
    best: () => top,
    add(words) {
      if (words <= 0) return null;
      const before = value;
      value += words;
      top = Math.max(top, value);
      emit();
      let crossed: number | null = null;
      for (const mark of COMBO_MILESTONES) if (before < mark && value >= mark) crossed = mark;
      return crossed;
    },
    reset() {
      if (value === 0) return;
      value = 0;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** How brightly Shyraq glows: 0 calm, 3 blazing. */
export function comboHeat(combo: number): 0 | 1 | 2 | 3 {
  return combo >= 20 ? 3 : combo >= 10 ? 2 : combo >= 5 ? 1 : 0;
}

/**
 * Звёзды за страницу. Считаются только по подтверждённым словам и промахам,
 * поэтому пропуск страницы кнопкой «Дальше» звёзд не даёт.
 */
export function pageStars(verified: number, total: number, misses: number): 0 | 1 | 2 | 3 {
  if (total <= 0 || verified <= 0) return 0;
  const share = verified / total;
  if (share >= 1 && misses <= 1) return 3;
  if (share >= 0.8 && misses <= 4) return 2;
  return share >= 0.4 ? 1 : 0;
}
