/**
 * The child's home in the campfire shell (VITE_SHELL=shyrak): the night forest with Shyraq, the HUD
 * (level, daily goal, streak, coins, Market, read / talk / sound) and, beside the scene, the current
 * book or the talk prompt with the wooden microphone. Everything comes from data the app already
 * keeps; reading itself happens in the unchanged reader (/read/:id), talking in the existing
 * Shyraq chat. Landscape: scene full-bleed, panel on the right. Portrait: scene on top.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import "./shyrak.css";
import "./art.css";
import "./light.css";
import { useAuth } from "@/hooks/useAuth";
import { useShelfBooks } from "@/hooks/useShelfBooks";
import { startedCopies } from "@/lib/libraryDedupe";
import { dailyGoalMinutes, dayKey, readingPath, readingStreak, readToday, type PathNode } from "@/lib/childHome";
import { dayCount, LIBRARY_COPY } from "@/lib/childCopy";
import { missionActive, readFirstRun } from "@/lib/firstRun";
import { PICK_BLOCK_MESSAGE } from "@/lib/readingLevel";
import { ChildSkeleton, ChildTabBar, ReaderUnavailable, useReader } from "@/components/ChildShell";
import { RewardSheet, useRewardMoment } from "@/components/RewardSheet";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { useToast } from "@/components/Toast";
import { useShyraqChat } from "@/components/ShyraqChat";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { idleLine } from "@/lib/shyraqLines";
import { talkLines } from "@/lib/talkSession";
import type { Book } from "@/lib/types";
import { isOwnBook, ReadModeChooser } from "@/components/MyBooks";
import type { QuickAddHandle } from "@/components/QuickAdd";
import { BookJacket } from "@/components/BookJacket";
import { getOwnBooks } from "@/lib/firestore";
import { quickAddCopy } from "@/lib/quickAddCopy";
import { Camera, FileUp, Type } from "lucide-react";
import { SHYRAK_COPY } from "./copy";
import { levelFor, xpFor } from "./progress";
import { ForestScene } from "./ForestScene";
import { SHYRAK_ASSETS } from "./assets";
import { ShyrakSprite } from "./ShyrakSprite";
import { CoinMedallion, MarketButton, CoinPill, FlameIcon, Hourglass, LevelBadge, MicButton, QuestScroll, RoundButton, WoodButton } from "./ui";
import { saveSoundWanted, setFire, soundWanted } from "./fireSound";
import { introSeen, wornSkin } from "./state";

const MarketModal = lazy(() => import("./MarketModal"));
const QuestModal = lazy(() => import("./QuestModal"));
const IntroStory = lazy(() => import("./IntroStory"));

type Mode = "read" | "talk";

export default function ShyrakHome() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const profileId = new URLSearchParams(useSearch()).get("profile") ?? "";
  const { profile, sessions, achievements, unavailable, setProfile } = useReader(profileId);
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  const toast = useToast();
  const { books: shelf, unavailable: loadFailed, reload: reloadShelf } = useShelfBooks(user?.uid, language);
  const books = shelf ?? (loadFailed ? [] : null);
  const [reward, closeReward] = useRewardMoment(profile, achievements, language);
  const firstRun = useMemo(() => { try { return readFirstRun(localStorage, profileId); } catch { return null; } }, [profileId]);
  const path = useMemo(() => profile && books && sessions
    ? readingPath({ books: startedCopies(books, sessions), sessions: sessions.filter(s => s.language === language), profile, missionBookId: missionActive(firstRun) ? firstRun?.bookId : null }) : null,
  [books, sessions, profile, firstRun, language]);
  const byId = useMemo(() => new Map((books ?? []).flatMap(book => [book, ...(book.copies ?? [])]).map(book => [book.id, book])), [books]);
  const guideVoice = useGuideVoice();
  const current = path?.find(node => node.state === "current") ?? null;
  const chat = useShyraqChat({ language, profileId, voice: guideVoice, title: current?.reason === "open" ? current.title : undefined });

  const [mode, setMode] = useState<Mode>("read");
  // The reader's «Маркет» comes back here with ?market=1.
  const [market, setMarket] = useState(() => new URLSearchParams(window.location.search).get("market") === "1");
  const [quest, setQuest] = useState(false);
  const [intro, setIntro] = useState(() => !introSeen());
  const [sound, setSound] = useState(soundWanted);
  const [touched, setTouched] = useState(false);
  const [skin, setSkin] = useState(() => wornSkin(profileId));
  const add = useRef<QuickAddHandle>(null);
  const [own, setOwn] = useState<Book[]>([]);
  const uid = user?.uid;
  const loadOwn = useCallback(() => { if (uid) void getOwnBooks(uid).then(setOwn).catch(() => {}); }, [uid]);
  useEffect(loadOwn, [loadOwn]);
  const [chooser, setChooser] = useState<Book | null>(null);

  // The fire plays only after a first tap, only here, and never while a microphone may be open.
  const hold = chat.active || intro || guideVoice.playing;
  useEffect(() => { if (touched) void setFire(sound && !hold); }, [touched, sound, hold]);
  useEffect(() => () => { void setFire(false); }, []);
  useEffect(() => {
    const first = () => setTouched(true);
    window.addEventListener("pointerdown", first, { once: true, capture: true });
    window.addEventListener("keydown", first, { once: true, capture: true });
    return () => { window.removeEventListener("pointerdown", first, true); window.removeEventListener("keydown", first, true); };
  }, []);

  if (unavailable) return <ReaderUnavailable />;
  if (!profile || !sessions || !achievements) return <ChildSkeleton cards={2} />;

  const now = new Date();
  const today = readToday(sessions, dayKey(now));
  const goal = dailyGoalMinutes(profile.age);
  const streak = readingStreak(sessions, profile, now);
  const level = levelFor(xpFor(profile));
  const coins = profile.coins ?? 0;
  const book: Book | undefined = current ? byId.get(current.bookId) : undefined;
  const session = current ? sessions.find(s => s.bookId === current.bookId && !s.completed) : undefined;
  const page = Math.min(Math.max(0, session?.currentPage ?? 0), Math.max(0, (book?.pages.length ?? 1) - 1));
  const preview = book?.pages[page]?.split(/\s+/).filter(Boolean).slice(0, 34) ?? [];

  const open = (node: PathNode | null, picked?: Book) => {
    if (!node) { setMarket(true); return; }
    // An own book asks how to read it (aloud, listen, alone), as on the shelf (#117).
    const target = picked ?? byId.get(node.bookId);
    if (target && isOwnBook(target)) { setChooser(target); return; }
    if (node.block) {
      toast({ icon: "📘", title: LIBRARY_COPY[language].chooseAge, description: PICK_BLOCK_MESSAGE[node.block][language] });
      return;
    }
    void setFire(false);
    navigate(`/read/${node.bookId}?profile=${encodeURIComponent(profile.id)}`);
  };
  const q = quickAddCopy[language];
  const toggleSound = () => { setTouched(true); setSound(on => { saveSoundWanted(!on); return !on; }); };
  const talk = () => { setMode("talk"); chat.open(); };

  return <main lang={language} className="shyrak-home" data-mode={mode}>
    <ForestScene label={c.talkPrompt} onMascot={talk} media={skin === "classic" ? SHYRAK_ASSETS.forest : null}
      mascot={<ShyrakSprite skin={skin} mood={mode === "talk" ? "listen" : today.minutes >= goal ? "celebrate" : "hello"} fps={hold ? 12 : 30} />} />

    <header className="sh-hud">
      <div className="sh-hud-left">
        <span className="sh-back"><RoundButton icon="back" tone="wood" label={c.readers} onClick={() => navigate("/profiles")} /></span>
        <LevelBadge level={level.level} rank={c.ranks[level.rank]} xp={level.xp} from={level.from} to={level.to} levelLabel={c.level(level.level)} xpLabel={c.xp} />
        <div className="sh-stats">
          <div className="sh-stat" role="group" aria-label={`${c.goal}: ${c.goalValue(today.minutes, goal)}`}>
            <Hourglass />
            <span aria-hidden="true"><small>{c.goal}</small><b className="sh-stat-pill">{c.goalValue(Math.min(today.minutes, 999), goal)}</b></span>
          </div>
          <div className="sh-stat" role="group" aria-label={`${c.streak}: ${dayCount(language, streak)}`}>
            <FlameIcon lit={streak > 0} />
            <span aria-hidden="true"><small>{c.streak}</small><b>{dayCount(language, streak)}</b></span>
          </div>
        </div>
      </div>
      <div className="sh-hud-right">
        <div className="sh-hud-row sh-wallet">
          <CoinMedallion coins={coins} label={c.coins(coins)} />
          <MarketButton label={c.market} language={language} onClick={() => setMarket(true)} />
        </div>
        <div className="sh-hud-row sh-modes" role="group">
          <RoundButton icon="book" tone="wood" label={c.readMode} active={mode === "read"} pressed={mode === "read"} onClick={() => setMode("read")} />
          <RoundButton icon="talk" label={c.talkMode} active={mode === "talk"} pressed={mode === "talk"} onClick={() => setMode("talk")} />
          <RoundButton icon={sound ? "music" : "music-off"} label={sound ? c.soundOff : c.soundOn} pressed={sound} onClick={toggleSound} />
        </div>
      </div>
    </header>

    {/* Shyraq's line, as in the prototype: the existing idle line on the shelf, the talk greeting in talk mode. */}
    <button type="button" className="sh-says" onClick={mode === "talk" ? chat.open : () => open(current)}>
      <FlameIcon />
      <span>{mode === "talk"
        ? (current ? talkLines[language].greetingBook(current.title) : talkLines[language].greeting)
        : idleLine({ screen: "library", mission: missionActive(firstRun), streak, resumeTitle: session ? current?.title : undefined, suggestTitle: current?.title }, language)}</span>
    </button>

    <section className="sh-side" aria-live="polite">
      {mode === "read" ? <>
        {/* The app's main thing: the child's own text, read aloud by Bookser. */}
        <div className="sh-add" role="group" aria-label={q.title}>
          {([["photo", Camera, q.photo], ["text", Type, q.text], ["file", FileUp, q.file]] as const).map(([id, Icon, label]) =>
            <button key={id} type="button" data-source={id} onClick={() => add.current?.start(id)}>
              <span aria-hidden="true"><Icon size={26} strokeWidth={2.4} /></span>{label}
            </button>)}
        </div>
        {path === null ? <span className="sh-skeleton" role="status" aria-label="…" />
          : current && book ? <button type="button" className="sh-book" onClick={() => open(current)}>
            <span className="sh-caption">{session ? `${q.resume}: ` : ""}{current.title} · {c.pageOf(page + 1, book.pages.length)}</span>
            <span className="sh-preview" lang={book.language}>{preview.map((word, i) => <span key={i} className={i === 0 ? "sh-word-now" : undefined}>{word} </span>)}{preview.length >= 34 ? "…" : ""}</span>
          </button>
          : <p className="sh-prompt">{c.emptyShelf}</p>}
      </> : <>
        <p className="sh-caption">{c.talkKicker}</p>
        <button type="button" className="sh-prompt" onClick={chat.open}>{c.talkPrompt}</button>
      </>}
    </section>

    {mode === "read" && own.length > 0 && <section className="sh-own" aria-label={q.mine}>
      <h2>{q.mine}</h2>
      <ul>{own.slice(0, 20).map(item => <li key={item.id}>
        <button type="button" data-book-id={item.id} aria-label={item.title} onClick={() => setChooser(item)}>
          <BookJacket book={item} sizes="96px" /><span aria-hidden="true" lang={item.language}>{item.title}</span>
        </button></li>)}</ul>
    </section>}

    <footer className="sh-actions">
      {current && <QuestScroll label={c.quest} fresh={!session} onClick={() => setQuest(true)} />}
      <MicButton label={mode === "read" ? c.micRead : c.micTalk} hint={mode === "read" ? c.micRead : c.micTalk}
        onClick={mode === "read" ? () => open(current) : chat.open} live={chat.active} />
    </footer>

    <ChildTabBar profileId={profile.id} current="home" addRef={add} onAdded={() => { loadOwn(); void reloadShelf(); }} />

    {chat.sheet}
    <Suspense fallback={null}>
      {market && <MarketModal open={market} onClose={() => setMarket(false)} profile={profile} setProfile={setProfile}
        books={books} skin={skin} onSkin={setSkin} onAddBook={() => { setMarket(false); add.current?.choose(); }}
        onRead={picked => { setMarket(false); open({ bookId: picked.id, title: picked.title, state: "current", reason: "open", percent: 0, block: null }, picked); }} />}
      {quest && current && <QuestModal open={quest} onClose={() => setQuest(false)} node={current} book={book} session={session} onStart={() => { setQuest(false); open(current); }} />}
      {intro && <IntroStory onDone={() => setIntro(false)} />}
    </Suspense>
    {chooser && <ReadModeChooser book={chooser} profileId={profile.id} closeLabel={c.close} onClose={() => setChooser(null)} />}
    <RewardSheet reward={reward} onClose={closeReward} />
  </main>;
}
