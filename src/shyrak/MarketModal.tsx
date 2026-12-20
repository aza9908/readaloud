/**
 * «Маркет»: Shyraq's flames (bought through the same transaction as heroes, `purchaseAvatar`),
 * the tale shelf, and the parents' rewards (a request; coins go only when the parent approves,
 * `approveRewardRequest`). «Родителям» opens the parent area behind the parent code.
 */
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { BookOpen, Camera, ChevronRight, Gift } from "lucide-react";
import { giftCopy } from "./flameGifts";
import { useAuth } from "@/hooks/useAuth";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getPendingRequests, getRewards, purchaseAvatar, requestReward } from "@/lib/firestore";
import { bandForBook } from "@/lib/readingLevel";
import { prizeTitle } from "@/lib/parentDashboardCopy";
import { LIBRARY_COPY, WISHES } from "@/lib/childCopy";
import { myBooksCopy } from "@/lib/myBooksCopy";
import { feedLabels } from "@/components/BookFeed";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { BookJacket } from "@/components/BookJacket";
import { BookserIcon } from "@/components/BookserIcon";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { useParentAccess } from "@/components/ParentAccess";
import { useToast } from "@/components/Toast";
import { successFeedback } from "@/lib/haptics";
import type { Book, ChildProfile, Language, ParentReward } from "@/lib/types";
import { isOwnBook } from "@/lib/myBooks";
import { SHYRAK_COPY } from "./copy";
import { SKINS, SKIN_PREFIX, type SkinId } from "./drawShyrak";
import { saveWornSkin } from "./state";
import { ShyrakSprite } from "./ShyrakSprite";
import { SHYRAK_ASSETS } from "./assets";
import { CloseX, Coin, CoinPill, GoldButton, Panel, PillTabs } from "./ui";
import "./market-tales.css";

type Tab = "skins" | "tales" | "rewards";

export default function MarketModal({ open, onClose, profile, setProfile, books, skin, onSkin, onRead, onAddBook, onGifts }: {
  open: boolean; onClose: () => void; profile: ChildProfile;
  setProfile: (update: (current: ChildProfile | null) => ChildProfile | null) => void;
  books: (Book & { copies?: Book[] })[] | null; skin: string; onSkin: (skin: string) => void; onRead: (book: Book) => void;
  /** «Мои книги»: photos or a file, the same flow as the shelf (OwnTaleDialog, behind the parent code). */
  onAddBook: () => void;
  onGifts: () => void;
}) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const parent = useParentAccess();
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  const wishes = WISHES[language];
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("skins");
  const [busy, setBusy] = useState<string | null>(null);
  const coins = profile.coins ?? 0;
  const uid = user?.uid;

  const owned = useMemo(() => new Set(["classic", ...(profile.unlockedAvatars ?? [])
    .filter(id => id.startsWith(SKIN_PREFIX)).map(id => id.slice(SKIN_PREFIX.length))]), [profile.unlockedAvatars]);

  const wear = (id: SkinId) => { saveWornSkin(profile.id, id); onSkin(id); };
  const buy = async (id: SkinId, price: number) => {
    if (!uid || busy) return;
    if (coins < price) { toast({ icon: "🪙", title: wishes.notEnough, description: wishes.read }); return; }
    setBusy(id);
    try {
      const result = await purchaseAvatar(uid, profile.id, SKIN_PREFIX + id, price);
      if (result.ok || result.reason === "already_owned") {
        setProfile(current => current && { ...current, coins: result.coinsLeft ?? current.coins,
          unlockedAvatars: Array.from(new Set([...(current.unlockedAvatars ?? []), SKIN_PREFIX + id])) });
        wear(id);
        successFeedback();
        toast({ icon: "🔥", title: c.skinBought, description: c.skins[id] });
      } else if (result.reason === "not_enough") {
        toast({ icon: "🪙", title: wishes.notEnough, description: wishes.read });
      }
    } finally { setBusy(null); }
  };

  const toParents = () => { parent.lock(); onClose(); navigate("/dashboard?profile=" + encodeURIComponent(profile.id)); };

  return <Panel open={open} onClose={onClose} labelledBy="sh-market-title" className="sh-market">
    <div className="sh-panel-head">
      <h2 id="sh-market-title">{c.market}</h2>
      <CoinPill coins={coins} label={c.coins(coins)} />
      <button type="button" className="sh-pill sh-parents" onClick={toParents}>{c.parents}</button>
      <span className="sh-theme"><ThemeToggle /></span>
      <CloseX label={c.close} onClick={onClose} />
    </div>
    <PillTabs<Tab> label={c.market} current={tab} onChange={setTab}
      tabs={[{ id: "skins", label: c.tabs.skins }, { id: "tales", label: c.tabs.tales }, { id: "rewards", label: c.tabs.rewards }]} />
    <div key={tab} className="sh-panel-body" role="tabpanel" id={"sh-panel-" + tab} aria-labelledby={"sh-tab-" + tab} tabIndex={0}>
      {tab === "skins" && <button className="xp-link" type="button" onClick={onGifts} aria-haspopup="dialog">
        <Gift size={22} aria-hidden="true" />{giftCopy[language].title}<ChevronRight size={20} aria-hidden="true" />
      </button>}
      {tab === "skins" && <ul className="sh-grid">
        {SKINS.map(s => {
          const have = owned.has(s.id), on = skin === s.id;
          return <li key={s.id} className="sh-card" data-on={on || undefined}>
            <span className="sh-card-art"><SkinPicture id={s.id} /></span>
            <strong>{c.skins[s.id]}</strong>
            <span className="sh-card-sub">{on ? c.skinWorn : c.skinNew}</span>
            {on ? <span className="sh-worn">{c.wearing}</span>
              : have ? <GoldButton onClick={() => wear(s.id)}>{c.wear}</GoldButton>
              : <GoldButton disabled={busy === s.id} onClick={() => void buy(s.id, s.price)} aria-label={`${c.skins[s.id]} · ${s.price}`}><Coin />{s.price}</GoldButton>}
          </li>;
        })}
      </ul>}
      {tab === "tales" && <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
        <Tales books={books} c={c} onRead={onRead} onAdd={onAddBook} language={language}
          shelf={() => { onClose(); navigate("/library?profile=" + encodeURIComponent(profile.id)); }} />
      </IllustrationAgeProvider>}
      {tab === "rewards" && uid && <Rewards uid={uid} profile={profile} />}
    </div>
  </Panel>;
}

function Tales({ books, c, onRead, onAdd, language, shelf }: { books: Book[] | null; c: typeof SHYRAK_COPY.ru; onRead: (book: Book) => void; onAdd: () => void; language: Language; shelf: () => void }) {
  const own = books?.filter(isOwnBook) ?? [];
  const rest = books?.filter(book => !isOwnBook(book)) ?? [];
  const card = (book: Book) => <li key={book.id} className="sh-card sh-tale">
    <button type="button" className="sh-tale-open" onClick={() => onRead(book)}>
      <BookJacket book={book} sizes="(max-width: 559px) 46vw, (max-width: 779px) 30vw, 190px" />
      <strong lang={book.language}>{book.title}</strong>
      <span className="sh-card-sub">{c.pages(book.pages.length)} · {c.ages(bandForBook(book))}</span>
      <span className="sh-dark-pill">{c.read}</span>
    </button>
  </li>;
  return <>
    <div className="sh-tale-tools">
      <button type="button" className="sh-dark-pill sh-link" onClick={shelf}>
        <BookOpen size={20} aria-hidden="true" />{feedLabels[language].shelf}
      </button>
      <button type="button" className="sh-dark-pill" onClick={onAdd}>
        <Camera size={20} aria-hidden="true" />{myBooksCopy[language].scan}
      </button>
    </div>
    {!books && <p className="sh-muted" role="status">…</p>}
    {books?.length === 0 && <p className="sh-muted" role="status">{LIBRARY_COPY[language].empty}</p>}
    {own.length > 0 && <section aria-labelledby="sh-own" className="sh-own-books">
      <h3 id="sh-own" className="sh-row-title">{c.myBooks}</h3>
      <ul className="sh-grid sh-tale-grid">{own.map(card)}</ul>
    </section>}
    {rest.length > 0 && <section aria-labelledby="sh-all">
      <h3 id="sh-all" className="sh-row-title">{c.allTales}</h3>
      <ul className="sh-grid sh-tale-grid">{rest.map(card)}</ul>
    </section>}
  </>;
}

function Rewards({ uid, profile }: { uid: string; profile: ChildProfile }) {
  const { language } = useGuidePreferences();
  const copy = WISHES[language];
  const toast = useToast();
  const [rewards, setRewards] = useState<ParentReward[] | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all([getRewards(uid), getPendingRequests(uid)]).then(([list, requests]) => {
      if (!alive) return;
      setRewards(list.filter(r => r.active).sort((a, b) => a.price - b.price));
      setPending(new Set(requests.filter(q => q.profileId === profile.id).map(q => q.rewardId)));
    }).catch(() => { if (alive) setRewards([]); });
    return () => { alive = false; };
  }, [uid, profile.id]);
  if (!rewards) return <p className="sh-muted" role="status">…</p>;
  if (!rewards.length) return <div className="sh-empty"><p>{copy.empty}</p><p className="sh-muted">{copy.share}</p></div>;
  const ask = async (reward: ParentReward) => {
    if (busy) return;
    setBusy(reward.id);
    try {
      const result = await requestReward(uid, profile, reward);
      if (result.ok) {
        setPending(set => new Set(set).add(reward.id));
        toast({ icon: "✨", title: copy.sent, description: prizeTitle(reward, language) });
      } else if (result.reason === "not_enough") toast({ icon: "🪙", title: copy.notEnough, description: copy.read });
    } finally { setBusy(null); }
  };
  return <>
    <p className="sh-muted sh-hint">{copy.hint}</p>
    <ul className="sh-grid">
      {rewards.map(reward => <li key={reward.id} className="sh-card">
        <span className="sh-card-art">{reward.photo ? <img src={reward.photo} alt="" /> : <BookserIcon value={reward.emoji} size={84} fallback="gift" />}</span>
        <strong>{reward.title}</strong>
        {pending.has(reward.id) ? <span className="sh-worn">{copy.pending}</span>
          : <GoldButton disabled={busy === reward.id} onClick={() => void ask(reward)} aria-label={`${copy.ask} ${reward.title} · ${reward.price}`}><Coin />{reward.price}</GoldButton>}
      </li>)}
    </ul>
  </>;
}

/** The recorded picture of a flame, or the canvas rig in that colour if the file is missing. */
function SkinPicture({ id }: { id: SkinId }) {
  const [failed, setFailed] = useState(false);
  return failed ? <ShyrakSprite still skin={id} size={160} className="sh-card-sprite" />
    : <img className="sh-card-skin" src={SHYRAK_ASSETS.skinImage(id)} alt="" width={300} height={300} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
