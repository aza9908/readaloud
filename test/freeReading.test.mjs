import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";
import { FREE_BOOK_IDS, freeDestination, FREE_COPY, freeStoryLink, afterReaderSelection } from "../src/lib/freeReading.ts";
import { gateCopy } from "../src/lib/parentCopy.ts";
import { PARENT_COPY } from "../src/lib/parentDashboardCopy.ts";
import { SUBSCRIPTION_COPY } from "../src/lib/subscriptionCopy.ts";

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
    assert.equal(freeDestination(path), allowed ? "aloud" : "restricted");
    assert.equal(freeDestination(path + "/self"), allowed ? "self" : "restricted");
    for (const suffix of ["/listen", "/self/extra", "-copy", "%2Fself", "/../self"]) {
      assert.equal(freeDestination(path + suffix), "restricted");
    }
  }
  assert.equal(freeDestination("/pro"), "parent");
  for (const path of ["/dashboard", "/arena", "/progress", "/heroes", "/unrecognized", "/read/own-upload", "/read/"]) {
    assert.equal(freeDestination(path), "restricted");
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
  "@/components/FamilyReaders": 'export const FamilyReaders = ({children}) => children, useFamilyReaders = () => ({ profiles: fixture.profiles })',
  "@/components/ParentAccess": "export const ParentAccessProvider = ({children}) => children, useParentAccess = () => ({access: {}, unlocked: fixture.unlocked, captureApproval: () => () => !!fixture.unlocked})",
  "@/components/ParentGate": 'export const ParentGate = ({purpose}) => "pin-" + purpose',
  "@/lib/parentGate": "export const needsSetupAtSignIn = () => false",
  "@/components/classroom/StudentPanel": 'export default () => "student-zone"',
  "@/lib/classroom": 'export const useClassroom = (query) => ({data: query.action === "teacher" ? {classes: []} : fixture.seat, now:1000})',
  "@/lib/classPlans": 'export const EDUCATION = [{id:"bookser_class_monthly",plan:"class",kzt:19990},{id:"bookser_school_monthly",plan:"school",kzt:149990}], activateClassPlan = null, prepareClassPlans = null',
  "@/lib/appleMonthly": 'export const openManageSubscription = null',
  "./Classroom.css": "",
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
  "@/shyrak/state": "export const markIntroSeen = () => {}, startWithIntro = () => !!fixture.launchFilm",
  "@/shyrak/IntroStory": 'export default () => "opening-film"',
  "@/components/ReadingWorld": 'export const BookserWordmark = () => "Bookser"',
  "@/components/ThemeToggle": "export const ThemeToggle = () => null",
  "@/shyrak/SkinPractice": "export const SkinPractice = () => null",
  "@/components/DeleteAccountCard": "export const DeleteAccountCard = () => null",
  "@/lib/licensedLibrary": "export const libraryShelf = fixture.libraryShelf",
  "@/lib/purchases": "export const billingMessage = null, getSubscriptionStatus = null, loadCustomPaywall = null, preferredPaywall = null, presentNativePaywall = null, purchasePlan = null, restorePurchases = null",
};

for (const page of ["ProfileSelectPage", "ReadingPage", "BookModePage"]) mocks["./" + page] = mocks["@/pages/" + page];

const result = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import { Router } from "wouter";
    import { renderToReadableStream } from "react-dom/server.browser";
    import App from "./src/App";
    import EducationPlans from "./src/pages/EducationPlans";
    export async function render() {
      const stream = await renderToReadableStream(<Router ssrPath={fixture.path}>{fixture.offersScreen ? <EducationPlans back={() => {}}/> : <App />}</Router>);
      await stream.allReady;
      return new Response(stream).text();
    }` },
  bundle: true, platform: "node", format: "cjs", jsx: "automatic", write: false,
  external: ["react", "react-dom", "lucide-react"], alias: { "@": resolve("src") },
  define: { "import.meta.env": "fixture.env" },
  plugins: [{ name: "free-reading", setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path }) => {
      if (Object.hasOwn(mocks, path) || path.startsWith("@/pages/") && !["PaywallPage", "FreeShelf", "ClassroomAccess"].includes(path.split("/").at(-1))
        || ["@/shyrak/ShyrakHome", "./FreeShelf.css"].includes(path)) return { path, namespace: "fixture" };
    });
    b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ resolveDir: process.cwd(), contents: mocks[path] ?? "export default () => null" }));
  } }],
});

const instantiate = new Function("module", "require", "fixture", "window", "location", result.outputFiles[0].text);
function render(path, options = {}) {
  const fixture = { path, language: "ru", ios: true, consent: true, libraryShelf, profiles: [{id: "abc"}],
    user: { uid: "family", isAnonymous: true }, access: "locked", env: { VITE_IOS_STOREKIT_MONTHLY: "1" }, ...options };
  const location = new URL(path, "https://localhost");
  const mod = { exports: {} };
  const require = createRequire(import.meta.url);
  // Fire a real button handler during the server render. React renders the new
  // state again, so this exercises the menu without a DOM or a store account.
  const taps = [...(options.taps ?? [])];
  function load(id) {
    if (id !== "react/jsx-runtime" || !taps.length) return require(id);
    const runtime = require(id);
    const interact = create => (tag, props, key) => {
      if (tag === "button" && !props.disabled && taps.length) {
        const children = [].concat(props.children);
        if (props["aria-label"] === taps[0] || children.some(node => node?.props?.children === taps[0])) {
          taps.shift();
          props.onClick();
        }
      }
      return create(tag, props, key);
    };
    return { ...runtime, jsx: interact(runtime.jsx), jsxs: interact(runtime.jsxs) };
  }
  instantiate(mod, load, fixture, { location }, location);
  return mod.exports.render();
}

test("monthly iOS starts with the film even during session restore, and still allows replay", async () => {
  for (const path of ["/", "/index.html"]) {
    const first = { user: null, launchFilm: true, access: "checking" };
    assert.equal(await render(path, first), "opening-film");
    assert.equal(await render(path, { ...first, launchFilm: false }), "sign-in");
  }
  assert.equal(await render("/intro", { user: null }), "opening-film");
  assert.doesNotMatch(await render("/profiles", { launchFilm: true }), /opening-film/);
});

test("sign-in and relaunch open the three stories without pricing, including during StoreKit outages", async () => {
  for (const language of ["kk", "en", "ru"]) {
    assert.doesNotMatch(FREE_COPY[language].welcome, /Bookser Pro|тариф|жазылым|subscription|₸/i);
    for (const access of ["locked", "unreachable"]) {
      for (const provider of ["guest", "apple", "google"]) {
        const user = { uid: provider, isAnonymous: provider === "guest" };
        for (const path of ["/", "/index.html"]) {
          const html = await render(path, { access, language, user });
          assert.ok(html.includes(FREE_COPY[language].title));
          assert.ok(html.includes(FREE_COPY[language].parent));
          assert.equal(html.match(/<li>/g)?.length, 3);
          assert.doesNotMatch(html, /Bookser Pro|тариф|жазылым|subscription|₸|full-library|reports|pin-dashboard/i);
          assert.ok(!html.includes(paid.title));
        }
      }
    }
  }
  assert.match(await render("/", { consent: false }), /parent-consent/);
  assert.match(await render("/", { access: "checking" }), /checking/);
  assert.match(await render("/profiles"), /free-profiles/);
  assert.match(await render("/profiles?class=1"), /free-profiles/);
  assert.doesNotMatch(await render("/", { env: {} }), /Выбери сказку/);
});

test("new and shared families can pick a free book before choosing their reader", async () => {
  for (const profiles of [[], [{id: "a"}, {id: "b"}]]) {
    const html = await render("/", { profiles });
    assert.equal(html.match(/<li>/g)?.length, 3);
    assert.doesNotMatch(html, /Bookser Pro|₸|full-library|reports|pin-dashboard/);
  }
  for (const id of FREE_BOOK_IDS) for (const self of [true, false]) {
    const pick = freeStoryLink(id, self);
    assert.ok(pick.startsWith("/profiles?story="));
    const read = afterReaderSelection(pick.split("?")[1], "abc");
    assert.equal(read, freeStoryLink(id, self, "abc"));
    assert.ok((await render(read)).includes((self ? "self-" : "microphone-") + id));
  }
  for (const story of [paid.id, "https://example.com", FREE_BOOK_IDS[0] + "/listen", "../pro", ""]) {
    assert.equal(freeStoryLink(story, false, "abc"), "/");
    assert.equal(afterReaderSelection("story=" + encodeURIComponent(story), "abc"), "/library?profile=abc");
  }
});

test("entering the parent PIN opens family controls, not the offer, even during a StoreKit outage", async () => {
  assert.match(await render("/pro?profile=abc"), /pin-dashboard/);
  assert.doesNotMatch(await render("/pro"), /Bookser Pro/);
  assert.match(await render("/pro", { consent: false, unlocked: true }), /parent-consent/);
  const billing = /Bookser Pro|тариф|оплат|покупк|подписк|төлем|сатып алу|жазылым|subscription|payment|purchase|₸/i;
  for (const [language, choice] of [["ru", "Полная библиотека и восстановление доступа"],
    ["kk", "Толық кітапхана және қолжетімділікті қалпына келтіру"], ["en", "Explore the full library or restore access"]]) {
    const pin = gateCopy[language];
    assert.doesNotMatch([pin.createWhy, pin.why, pin.purpose.review, pin.purpose.dashboard].join(" "), billing);
    for (const access of ["locked", "unreachable"]) {
      const approved = await render("/pro", { unlocked: true, language, access });
      assert.doesNotMatch(approved, billing);
      assert.ok(approved.includes(PARENT_COPY[language].dashboard));
      assert.ok(approved.includes(PARENT_COPY[language].deleteAccount));
      assert.ok(approved.includes(choice));
      assert.ok(approved.includes('href="/credits"'));
      assert.ok(!approved.includes(SUBSCRIPTION_COPY[language].headline));
      if (access === "unreachable") assert.ok(approved.includes(SUBSCRIPTION_COPY[language].retry));
    }
    const details = await render("/pro", { unlocked: true, language, taps: [choice] });
    assert.match(details, /Bookser Pro/);
    const c = SUBSCRIPTION_COPY[language];
    for (const text of [c.restore, c.select, c.headline]) assert.ok(details.includes(text));
    const back = await render("/pro", { unlocked: true, language, taps: [choice, c.back] });
    assert.ok(back.includes(choice));
    assert.doesNotMatch(back, billing);
  }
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
  for (const path of [paidLink, "/dashboard", "/arena", "/unknown", "/read/" + paid.id + "/self?profile=abc"]) {
    assert.doesNotMatch(await render(path), /Bookser Pro|microphone-|self-bookser|full-library|reports|pin-dashboard/);
  }
  assert.match(await render(paidLink, { access: "subscribed" }), /microphone-/);
  assert.match(await render("/library?profile=abc", { access: "subscribed" }), /full-library/);
  assert.match(await render("/library?profile=abc", { access: "open", ios: false }), /full-library/);
});

test("teacher dashboard requires its own PIN and offers no prices before choosing to view subscriptions", async () => {
  const teacher = {uid:"adult", isAnonymous:false};
  assert.match(await render("/classroom", {user:teacher, consent:false}), /pin-dashboard/);
  const dashboard = await render("/classroom", {user:teacher, consent:false, unlocked:true});
  assert.match(dashboard, /Кабинет учителя/);
  assert.match(dashboard, /Тарифы и восстановление покупок/);
  assert.doesNotMatch(dashboard, /₸|Bookser Pro|Education|student-zone/);
  assert.match(await render("/class-library?profile=abc", {consent:false, user:teacher}), /parent-consent/);
});

test("class books require both current parental consent and an unexpired seat approval", async () => {
  const student = "/classroom?profile=abc";
  const room = "/class-library?profile=abc";
  const read = "/read/" + paid.id + "?profile=abc&class=1";
  const seat = {now:950, expiresAt:2000, status:"approved"};
  for (const path of [student, room, read]) {
    assert.match(await render(path, {seat, consent:false}), /parent-consent/);
    assert.doesNotMatch(await render(path, {seat, consent:false}), /Bookser Pro|full-library|microphone-|student-zone/);
  }
  assert.match(await render(student), /student-zone/);
  for (const invalid of [{status:"pending"}, {status:"none"}, {expiresAt:999}, {now:-40000}]) {
    assert.match(await render(read, {seat:{...seat,...invalid}}), /Не удалось подтвердить доступ/);
  }
  assert.match(await render(room, {seat}), /Библиотека класса/);
  assert.ok((await render(read, {seat})).includes("microphone-" + paid.id));
});

test("no fallback prices are shown while waiting for StoreKit, with separate billing disclosed in each language", async () => {
  for (const [language,notice] of [["ru","Оплата списывается отдельно"],["kk","Төлем бөлек алынады"],["en","billed separately"]]) {
    const html = await render("/classroom", {language,unlocked:true,offersScreen:true});
    assert.ok(html.includes(notice));
    assert.ok(html.includes("Bookser Pro"));
    assert.ok(html.indexOf(notice) < html.indexOf("<article"));
    assert.doesNotMatch(html, /₸|19 990|149 990/);
  }
});
