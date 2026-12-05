import { createContext } from "react";
import type { AgeBand } from "@/lib/readingLevel";

export const IllustrationAge = createContext<AgeBand>("8-9");

export const IllustrationAgeProvider = IllustrationAge.Provider;
