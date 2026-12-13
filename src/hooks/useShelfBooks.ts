import { useCallback, useEffect, useRef, useState } from "react";
import { getBooks } from "@/lib/firestore";
import type { Book, Language } from "@/lib/types";

interface Shelf {
  uid: string;
  language: Language;
  books: Book[] | null;
  unavailable: boolean;
}

/** The home path and the library both belong to the selected language. Keep
 * prior requests and delayed callbacks (e.g. adding a book) off the new shelf. */
export function useShelfBooks(uid: string | undefined, language: Language) {
  const [result, setResult] = useState<Shelf>();
  const refresh = useRef<() => Promise<void>>();
  useEffect(() => {
    if (!uid) return;
    let latest = 0;
    const load = async () => {
      const request = ++latest;
      try {
        const books = await getBooks(uid, language);
        if (request === latest) setResult({ uid, language, books, unavailable: false });
      } catch {
        if (request === latest) setResult(previous => ({
          uid, language, unavailable: true,
          books: previous?.uid === uid && previous.language === language ? previous.books : null,
        }));
      }
    };
    refresh.current = load;
    void load();
    return () => { ++latest; refresh.current = undefined; };
  }, [uid, language]);

  const reload = useCallback(() => refresh.current?.(), []);
  // Hide old-language data immediately, even before the next effect starts.
  const current = result?.language === language && result.uid === uid ? result : undefined;
  return { books: current?.books ?? null, unavailable: current?.unavailable ?? false, reload };
}
