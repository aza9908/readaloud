/**
 * Which child-facing shell this build draws. The campfire shell («Шырақ») is the default;
 * `VITE_SHELL=classic` brings back the previous shell for a rollback without a code change.
 * The reading engine, the data and the server are the same in both.
 */
export type Shell = "shyrak" | "classic";
export const SHELL: Shell = import.meta.env.VITE_SHELL === "classic" ? "classic" : "shyrak";
export const shyrakShell = SHELL === "shyrak";
