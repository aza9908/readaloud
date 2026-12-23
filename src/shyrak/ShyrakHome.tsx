/** Campfire home. The current book opens the reader, the mascot opens the chat,
 * and the same three controls lead to home, uploads and the shelf on every child page. */
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import "./shyrak.css";
import "./art.css";
import "./light.css";
import "./home-shelf.css";
import { Mic, ScrollText } from "lucide-react";
import { BookJacket } from "@/components/BookJacket";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { useAuth } from "@/hooks/useAuth";
import { useShelfBooks } from "@/hooks/useShelfBooks";
import { startedCopies } from "@/lib/libraryDedupe";
import { dailyGoalMinutes, dayKey, liveStreak, readingPath, readToday, type PathNode } from "@/lib/childHome";
import { dayCount, LIBRARY_COPY } from "@/lib/childCopy";
import { missionActive, readFirstRun } from "@/lib/firstRun";
import { bandForBook, pickBlockReason, readerAge, PICK_BLOCK_MESSAGE } from "@/lib/readingLevel";
import { ChildSkeleton, ChildTabBar, ReaderUnavailable, useReader } from "@/components/ChildShell";
import { RewardSheet, useRewardMoment } from "@/components/RewardSheet";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { useToast } from "@/components/Toast";
import { useShyraqChat } from "@/components/ShyraqChat";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { idleLine } from "@/lib/shyraqLines";
import type { Book } from "@/lib/types";
import { isOwnBook, ReadModeChooser } from "@/components/MyBooks";
import { OwnTaleDialog } from "@/components/OwnTaleDialog";
import { SHYRAK_COPY } from "./copy";
import { levelFor, readingLight, xpFor } from "./progress";
import { ForestScene } from "./ForestScene";
import { FlameFinery } from "./FlameFinery";
import { giftCopy, gifts, loadWardrobe, saveWardrobe, wearable, type Outfit } from "./flameGifts";
import { SHYRAK_ASSETS } from "./assets";
import { ShyrakSprite } from "./ShyrakSprite";
import { ownedSkins } from "./skinPracticeData";
import { CoinMedallion, MarketButton, FlameIcon, Hourglass, LevelBadge, RoundButton } from "./ui";
import { saveSoundWanted, setFire, soundWanted } from "./fireSound";
import { wornSkin } from "./state";

const MarketModal = lazy(() => import("./MarketModal"));
const QuestModal = lazy(() => import("./QuestModal"));
const FlameWardrobe = lazy(() => import("./FlameWardrobe").then(m => ({ default: m.FlameWardrobe })));

export default function ShyrakHome() {
  const profileId = new URLSearchParams(useSearch()).get("profile") ?? "";
  return <ReaderHome key={profileId} profileId={profileId} />;
}

function ReaderHome({ profileId }: { profileId: string }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const { profile, sessions, achievements, unavailable, setProfile } = useReader(profileId);
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  const toast = useToast();
  const { books: shelf, unavailable: loadFailed, reload: reloadShelf } = useShelfBooks(user?.uid, language);
  const books = shelf ?? (loadFailed ? [] : null);
  const [reward, closeReward] = useRewardMoment(profile, achievements, language);
  const firstRun = useMemo(() => { try { return readFirstRun(localStorage, profileId); } catch { return null; } }, [profileId]);
  const editions = useMemo(() => books && sessions ? startedCopies(books, sessions) : books, [books, sessions]);
  const path = useMemo(() => profile && editions && sessions
    ? readingPath({ books: editions, sessions: sessions.filter(s => s.language === language), profile, missionBookId: missionActive(firstRun) ? firstRun?.bookId : null }) : null,
  [editions, sessions, profile, firstRun, language]);
  const byId = useMemo(() => new Map((books ?? []).flatMap(book => [book, ...(book.copies ?? [])]).map(book => [book.id, book])), [books]);
  const guideVoice = useGuideVoice();
  const current = path?.find(node => node.state === "current") ?? null;
  const chat = useShyraqChat({ language, profileId, readingLight: readingLight(profile?.totalWords), voice: guideVoice, title: current?.reason === "open" ? current.title : undefined });

  // The reader's «Маркет» comes back here with ?market=1.
  const [market, setMarket] = useState(() => new URLSearchParams(window.location.search).get("market") === "1");
  const [quest, setQuest] = useState(false);
  const [sound, setSound] = useState(soundWanted);
  const [touched, setTouched] = useState(false);
  const [selectedSkin, setSkin] = useState(() => wornSkin(profileId));
  const [showGifts, setShowGifts] = useState(false);
  const [wardrobe, setWardrobe] = useState(() => loadWardrobe(profileId, 99));
  const [upload, setUpload] = useState(false);
  const [chooser, setChooser] = useState<Book | null>(null);
  // A book saved from «Добавить свою книгу» opens its «Как будем читать?» chooser once the shelf has it.
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    const book = added ? byId.get(added) : undefined;
    if (book) { setAdded(null); setChooser(book); }
  }, [added, byId]);

  // The fire plays only after a first tap, only here, and never while a microphone may be open.
  const hold = chat.active || guideVoice.playing;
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

  const skin = ownedSkins(profile).find(s => s.id === selectedSkin)?.id ?? "classic";
  const now = new Date();
  const today = readToday(sessions, dayKey(now));
  const goal = dailyGoalMinutes(profile.age);
  const streak = liveStreak(profile, now);
  const level = levelFor(xpFor(profile));
  const outfit = wearable(wardrobe.outfit, level.level);
  const fresh = gifts.some(g => g.level > wardrobe.seen && g.level <= level.level);
  const finishGifts = (chosen: Outfit) => {
    saveWardrobe(profileId, level.level, chosen);
    setWardrobe({ outfit: chosen, seen: level.level });
    setShowGifts(false);
  };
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
  const shelfPath = "/library?profile=" + encodeURIComponent(profile.id);
  const toggleSound = () => { setTouched(true); setSound(on => { saveSoundWanted(!on); return !on; }); };
  const read = () => current && book ? open(current) : navigate(shelfPath);

  return <main lang={language} className="shyrak-home" data-mode={chat.active ? "talk" : "read"}>
    <ForestScene readingLight={readingLight(profile.totalWords)} label={c.talkPrompt} onMascot={chat.open} media={skin === "classic" ? SHYRAK_ASSETS.forest : null}
      finery={(outfit.charm || outfit.glow) && <FlameFinery outfit={outfit} />}
      mascot={<ShyrakSprite skin={skin} charm={outfit.charm} mood={chat.active ? "listen" : today.minutes >= goal ? "celebrate" : "hello"} fps={hold ? 12 : 30} />} />

    <header className="sh-hud">
      <div className="sh-hud-left">
        <span className="sh-back"><RoundButton icon="back" tone="wood" label={c.readers} onClick={() => navigate("/profiles")} /></span>
        <LevelBadge level={level.level} rank={c.ranks[level.rank]} xp={level.xp} from={level.from} to={level.to} levelLabel={c.level(level.level)} xpLabel={c.xp}
          gifts={{ label: fresh ? giftCopy[language].newGift : giftCopy[language].title, fresh, open: () => setShowGifts(true) }} />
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
          <CoinMedallion coins={coins} label={c.coins(coins)} language={language} />
          <MarketButton label={c.market} language={language} onClick={() => setMarket(true)} />
        </div>
        <div className="sh-hud-row sh-modes" role="group">
          <RoundButton icon="talk" label={c.talkMode} onClick={chat.open} />
          <RoundButton icon={sound ? "music" : "music-off"} label={sound ? c.soundOff : c.soundOn} pressed={sound} onClick={toggleSound} />
        </div>
      </div>
    </header>

    <button type="button" className="sh-says" onClick={read}>
      <FlameIcon />
      <span>{idleLine({ screen: "library", mission: missionActive(firstRun), streak,
        resumeTitle: session ? current?.title : undefined, suggestTitle: current?.title }, language)}</span>
    </button>

    <section className="sh-side" aria-live="polite">
      {path === null ? <span className="sh-skeleton" role="status" aria-label="…" />
        : current && book ? <>
          <button type="button" className="sh-book" onClick={read}>
            <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
              <BookJacket book={book} sizes="(orientation: portrait) 112px, 144px" />
            </IllustrationAgeProvider>
            <span className="sh-book-info">
              <strong>{current.title}</strong>
              <span className="sh-caption">{c.pageOf(page + 1, book.pages.length)}</span>
            </span>
            <span className="sh-preview" lang={book.language}>{preview.map((word, i) =>
              <span key={i} className={i === 0 ? "sh-word-now" : undefined}>{word} </span>)}{preview.length >= 34 ? "…" : ""}</span>
          </button>
          <div className="sh-continue">
            <button type="button" className="sh-read-next" onClick={read}>
              <Mic size={24} aria-hidden="true" />{c.readMode}
            </button>
            <button type="button" className="sh-task" onClick={() => setQuest(true)} aria-label={c.quest} title={c.quest}>
              <ScrollText size={22} aria-hidden="true" /><span>{c.quest}</span>
            </button>
          </div>
        </> : <button type="button" className="sh-read-next" onClick={read}>{c.wholeShelf}</button>}
    </section>
    <ChildTabBar profileId={profile.id} current="home" onAdd={() => setUpload(true)} />

    {chat.sheet}
    <Suspense fallback={null}>
      {showGifts && <FlameWardrobe level={level} language={language} skin={skin} outfit={outfit} seen={wardrobe.seen}
        onApply={finishGifts} onClose={() => finishGifts(outfit)} />}
      {market && <MarketModal open={market} onClose={() => setMarket(false)} profile={profile} setProfile={setProfile}
        onGifts={() => setShowGifts(true)}
        books={editions} skin={skin} onSkin={setSkin} onAddBook={() => { setMarket(false); setUpload(true); }}
        onRead={picked => { setMarket(false); open({ bookId: picked.id, title: picked.title, state: "current", reason: "open", percent: 0,
          block: pickBlockReason(readerAge(profile.age), bandForBook(picked), profile.lastBookFit) }, picked); }} />}
      {quest && current && <QuestModal open={quest} onClose={() => setQuest(false)} node={current} book={book} session={session} onStart={() => { setQuest(false); open(current); }} />}
    </Suspense>
    {user && <OwnTaleDialog uid={user.uid} open={upload} onClose={() => setUpload(false)} onCreated={id => { setAdded(id); void reloadShelf(); }} />}
    {chooser && <ReadModeChooser book={chooser} profileId={profile.id} closeLabel={c.close} onClose={() => setChooser(null)} />}
    <RewardSheet reward={reward} onClose={closeReward} />
  </main>;
}
