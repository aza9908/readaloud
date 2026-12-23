import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";
import { FREE_BOOK_IDS, freeDestination, FREE_COPY } from "../src/lib/freeReading.ts";

const all = JSON.parse(readFileSync("src/lib/libraryBooks.json", "utf8"));
const libraryShelf = all.map(book => ({
  ...book, id: "bookser-library-" + book.id, coverUrl: book.images?.cover + ".webp",
}));
const free = libraryShelf.filter(book => FREE_BOOK_IDS.includes(book.id));
const paid = libraryShelf.find(book => !FREE_BOOK_IDS.includes(book.id));

test("the free shelf has three illustrated, complete editions, one per language", () => {
  assert.equal(free.length, 3);
  assert.deepEqual(free.map(book => book.language).sort(), ["en", "kk", "ru"]);
  for (const book of free) {
    assert.ok(book.pages.length >= 7 && book.pages.every(page => page.trim()));
    assert.ok(existsSync("src/assets/library/" + book.coverUrl));
  }
});

test("only the exact free book routes allow microphone or silent reading", () => {
  for (const book of libraryShelf) {
    const path = "/read/" + book.id;
    const allowed = FREE_BOOK_IDS.includes(book.id);
    assert.equal(freeDestination(path), allowed ? "aloud" : "offer");
    assert.equal(freeDestination(path + "/self"), allowed ? "self" : "offer");
    for (const suffix of ["/listen", "/self/extra", "-copy", "%2Fself", "/../self"]) {
      assert.equal(freeDestination(path + suffix), "offer");
    }
  }
  for (const path of ["/dashboard", "/arena", "/progress", "/heroes", "/pro", "/read/own-upload", "/read/"]) {
    assert.equal(freeDestination(path), "offer");
  }
});

// Render the real router, offer and free shelf. The test has no credentials,
// storage, microphone or network. Native approval is an explicit fixture.
const mocks = {
  "./components/WebUpdate": "export const WebUpdate = () => null",
  "@/hooks/useAuth": "export const useAuth = () => ({ user: fixture.user, loading: false })",
  "@/hooks/useSubscription": "export const useSubscription = () => ({ access: fixture.access })",
  "@/lib/platform": "export const isIOSApp = fixture.ios, isNativeApp = fixture.ios",
  "@/components/InternalSession": 'export const InternalSession = ({children}) => fixture.consent ? children : "parent-consent"',
  "@/lib/appAddress": 'export const bookserRedirect = () => null, transferPath = "/transfer", bookserOrigin = "", oldBookserHost = ""',
  "@/components/Toast": "export const ToastProvider = ({children}) => children",
  "@/components/FamilyReaders": 'export const FamilyReaders = ({children}) => children, useFamilyReaders = () => ({ profiles: [{id: "abc"}] })',
  "@/components/ParentAccess": "export const ParentAccessProvider = ({children}) => children, useParentAccess = () => ({access: {}, unlocked: false})",
  "@/components/ParentGate": "export const ParentGate = () => null",
  "@/lib/parentGate": "export const needsSetupAtSignIn = () => false",
  "@/pages/LandingPage": 'export default () => "sign-in"',
  "@/pages/ProfileSelectPage": 'export default ({onFreeProfileCreated}) => onFreeProfileCreated ? "free-profiles" : "all-profiles"; export const ReaderWelcome = () => "checking"',
  "@/pages/LibraryPage": 'export default () => "full-library"',
  "@/pages/ReadingPage": 'import { useRoute } from "wouter"; export default () => "microphone-" + useRoute("/read/:bookId")[1].bookId',
  "@/pages/BookModePage": 'import { useParams } from "wouter"; export default () => useParams().mode + "-" + useParams().bookId',
  "@/pages/DashboardPage": 'export default () => "reports"',
  "@/pages/GuestTransferPage": "export default () => null; export const guestAlreadyMoved = () => false, stayOnLegacy = () => false",
  "@/lib/localData": "export const LOCAL_DATA = true",
  "@/components/InstallPrompt": "export const InstallPrompt = () => null",
  "@/components/GuidePreferences": "export const GuidePreferences = ({children}) => children, GuideSettingsButton = () => null, useGuidePreferences = () => fixture",
  "@/hooks/useGuidePreferences": "export const useGuidePreferences = () => fixture",
  "@/components/ChildShell": "export const ChildSkeleton = () => null",
  "@/lib/shell": "export const shyrakShell = true",
  "@/lib/appearance": "export const markChildArea = () => {}",
  "@/shyrak/WordTooltip": "export const WordTooltip = () => null",
  "@/shyrak/state": "export const markIntroSeen = () => {}, startWithIntro = () => false",
  "@/components/ReadingWorld": 'export const BookserWordmark = () => "Bookser"',
  "@/components/ThemeToggle": "export const ThemeToggle = () => null",
  "@/shyrak/SkinPractice": "export const SkinPractice = () => null",
  "@/components/DeleteAccountCard": "export const DeleteAccountCard = () => null",
  "@/lib/licensedLibrary": "export const libraryShelf = fixture.libraryShelf",
  "@/lib/purchases": "export const billingMessage = null, getSubscriptionStatus = null, loadCustomPaywall = null, preferredPaywall = null, presentNativePaywall = null, purchasePlan = null, restorePurchases = null",
};

const result = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import { Router } from "wouter";
    import { renderToReadableStream } from "react-dom/server.browser";
    import App from "./src/App";
    export async function render() {
      const stream = await renderToReadableStream(<Router ssrPath={fixture.path}><App /></Router>);
      await stream.allReady;
      return new Response(stream).text();
    }` },
  bundle: true, platform: "node", format: "cjs", jsx: "automatic", write: false,
  external: ["react", "react-dom", "lucide-react"], alias: { "@": resolve("src") },
  define: { "import.meta.env": "fixture.env" },
  plugins: [{ name: "free-reading", setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path }) => {
      if (Object.hasOwn(mocks, path) || path.startsWith("@/pages/") && !["PaywallPage", "FreeShelf"].includes(path.split("/").at(-1))
        || ["@/shyrak/ShyrakHome", "@/shyrak/IntroStory", "./FreeShelf.css"].includes(path)) return { path, namespace: "fixture" };
    });
    b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ resolveDir: process.cwd(), contents: mocks[path] ?? "export default () => null" }));
  } }],
});

const instantiate = new Function("module", "require", "fixture", "window", "location", result.outputFiles[0].text);
function render(path, options = {}) {
  const fixture = { path, language: "ru", ios: true, consent: true, libraryShelf,
    user: { uid: "family", isAnonymous: true }, access: "locked", env: { VITE_IOS_STOREKIT_MONTHLY: "1" }, ...options };
  const location = new URL(path, "https://localhost");
  const mod = { exports: {} };
  instantiate(mod, createRequire(import.meta.url), fixture, { location }, location);
  return mod.exports.render();
}

test("guest and signed-in families can choose free at launch, even if StoreKit fails", async () => {
  for (const language of ["kk", "en", "ru"]) {
    for (const access of ["locked", "unreachable"]) {
      const html = await render("/index.html", { access, language, user: { uid: "abc", isAnonymous: access === "locked" } });
      assert.ok(html.includes(FREE_COPY[language].start));
      assert.ok(html.includes("Bookser Pro"));
      assert.ok(html.includes(FREE_COPY[language].note));
    }
  }
  assert.ok(!(await render("/", { env: {} })).includes(FREE_COPY.ru.start));
  assert.match(await render("/profiles"), /free-profiles/);
});

test("a free reader sees all three stories and only those, with their language first", async () => {
  for (const language of ["ru", "kk", "en"]) {
    const html = await render("/library?profile=abc", { language });
    assert.equal(html.match(/<li>/g)?.length, 3);
    assert.equal(html.match(/<img /g)?.length, 3);
    assert.ok(!html.includes(paid.title));
    assert.ok(html.split("</li>")[0].includes(free.find(book => book.language === language).title));
    for (const book of free) {
      for (const label of [FREE_COPY[language].aloud, FREE_COPY[language].self]) assert.ok(html.includes(label + " · " + book.title));
    }
  }
});

test("deep links respect sign-in, parent consent, family membership and entitlement", async () => {
  const link = "/read/" + free[0].id + "?profile=abc";
  assert.match(await render(link, { user: null }), /sign-in/);
  assert.match(await render(link, { access: "checking" }), /checking/);
  assert.match(await render(link, { consent: false }), /parent-consent/);
  assert.doesNotMatch(await render(link + "x"), /microphone-/);
  for (const book of free) {
    assert.ok((await render("/read/" + book.id + "?profile=abc")).includes("microphone-" + book.id));
    assert.ok((await render("/read/" + book.id + "/self?profile=abc")).includes("self-" + book.id));
  }
  const paidLink = "/read/" + paid.id + "?profile=abc";
  assert.match(await render(paidLink), /Bookser Pro/);
  assert.match(await render("/dashboard"), /Bookser Pro/);
  assert.match(await render(paidLink, { access: "subscribed" }), /microphone-/);
  assert.match(await render("/library?profile=abc", { access: "subscribed" }), /full-library/);
  assert.match(await render("/library?profile=abc", { access: "open", ios: false }), /full-library/);
});
