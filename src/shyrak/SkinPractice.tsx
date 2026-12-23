import { useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, LockKeyhole } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { purchaseAvatar } from "@/lib/firestore";
import { WISHES } from "@/lib/childCopy";
import { successFeedback } from "@/lib/haptics";
import type { ChildProfile, Language } from "@/lib/types";
import { SKINS, SKIN_PREFIX, type SkinId } from "./drawShyrak";
import { FlamePortrait } from "./FlamePortrait";
import { SHYRAK_COPY } from "./copy";
import { saveWornSkin, wornSkin } from "./state";
import { Coin } from "./ui";
import { grantSkin, ownedSkins, pick, practiceCopy, steps, stories, type PracticeSkin, type Progress } from "./skinPracticeData";
import "./skin-practice.css";

interface Props {
  profile: ChildProfile;
  language: Language;
  shop?: boolean;
  setProfile?: (update: (current: ChildProfile | null) => ChildProfile | null) => void;
}

interface MarketProps extends Props {
  skin: string;
  onSkin: (skin: string) => void;
}

// The shelf is intentionally self-contained. It cannot open the full Market.
export function SkinPractice(props: Props) {
  return <Collection key={props.profile.id} {...props} />;
}

export function MarketSkins(props: MarketProps) {
  return <Collection key={props.profile.id} {...props} shop market />;
}

function Collection({ profile: source, language, setProfile, shop, market, skin, onSkin }: Props & {
  market?: boolean; skin?: string; onSkin?: (skin: string) => void;
}) {
  const { user } = useAuth();
  const copy = practiceCopy[language], c = SHYRAK_COPY[language];
  const [saved, setSaved] = useState<{ base: ChildProfile; value: ChildProfile }>();
  const profile = saved?.base === source ? saved.value : source;
  const owned = ownedSkins(profile);
  const has = (id: string) => owned.some(s => s.id === id);
  const [localSkin, setLocalSkin] = useState(() => wornSkin(profile.id));
  const worn = has(skin ?? localSkin) ? skin ?? localSkin : "classic";
  const [selected, select] = useState<SkinId>(() => owned.find(s => s.id === worn && s.id !== "classic")?.id ?? owned[1]?.id ?? "moon");
  const [exercise, setExercise] = useState<PracticeSkin | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const coins = profile.coins ?? 0;
  const wear = (id: SkinId) => {
    saveWornSkin(profile.id, id);
    setLocalSkin(id);
    onSkin?.(id);
  };
  const buy = async (id: PracticeSkin) => {
    if (inFlight.current || has(id) || !shop) return;
    select(id);
    const item = SKINS.find(s => s.id === id);
    if (!user || !item) { setNotice(copy.error); return; }
    const wishes = WISHES[language];
    if (coins < item.price) { setNotice(wishes.notEnough + ". " + wishes.read + "."); return; }
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      const result = await purchaseAvatar(user.uid, profile.id, SKIN_PREFIX + id, item.price);
      if (!result.ok && result.reason !== "already_owned") {
        setNotice(result.reason === "not_enough" ? wishes.notEnough : copy.error);
        return;
      }
      const update = (current: ChildProfile | null) => grantSkin(current, profile.id, id, result.coinsLeft);
      if (setProfile) setProfile(update);
      else {
        const value = update(profile);
        if (value) setSaved({ base: source, value });
      }
      wear(id);
      setNotice(c.skinBought + " " + c.skins[id]);
      successFeedback();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const actions = ({ id, price }: typeof SKINS[number]) => <>
    {has(id) ? <>
      {id !== "classic" && <button type="button" className="sp-primary" disabled={busy}
        onClick={() => { setNotice(""); setExercise(id); }}>{copy.open}</button>}
      {worn === id ? <span className="sp-equipped"><Check size={16} aria-hidden />{c.wearing}</span> :
        <button type="button" disabled={busy} onClick={() => { setNotice(""); wear(id); }}>{c.wear}</button>}
    </> : shop && id !== "classic" &&
      <button type="button" className="sp-primary" disabled={busy} onClick={() => void buy(id)}
        aria-label={c.skins[id] + " · " + copy.buy(price)}><Coin size={20} />{market ? price : copy.buy(price)}</button>}
  </>;

  const challenge = exercise && has(exercise) &&
    <Exercise key={exercise + language} id={exercise} language={language} back={() => setExercise(null)} />;
  const message = <p className="sp-message" role="status">{notice}</p>;
  if (market) return <div className="skin-practice sp-market" lang={language}>
    {challenge || <>
      <p className="sp-intro">{copy.intro}</p>
      <ul className="sh-grid">
        {SKINS.map(s => <li key={s.id} className="sh-card" data-on={worn === s.id || undefined}>
          <span className="sh-card-art"><FlamePortrait skin={s.id} /></span>
          <strong>{c.skins[s.id]}</strong>
          <span className="sh-card-sub">{s.id === "classic" ? copy.classic : copy.benefit[s.id]}</span>
          <div className="sp-actions">{actions(s)}</div>
          {selected === s.id && notice && message}
        </li>)}
      </ul>
    </>}
  </div>;

  if (!shop && owned.length === 1) return null;
  const skins = shop ? SKINS : owned;
  const item = skins.find(s => s.id === selected) ?? owned[1] ?? owned[0];
  return <details className="skin-practice sp-shelf" lang={language}>
    <summary>
      <span className="sp-face"><FlamePortrait skin={worn} /></span>
      <strong>{copy.title}</strong>
      {shop && <span className="sp-coins" aria-label={c.coins(coins)}><Coin size={20} />{coins}</span>}
      <ChevronDown className="sp-expand" size={18} aria-hidden />
    </summary>
    {challenge || <>
      <p className="sp-intro">{copy.intro}</p>
      <div className="sp-choices" role="group" aria-label={copy.title}>
        {skins.map(s => <button key={s.id} type="button" disabled={busy} aria-pressed={item.id === s.id}
          aria-label={c.skins[s.id] + (has(s.id) ? "" : " · " + copy.buy(s.price))}
          onClick={() => { select(s.id); setNotice(""); }}>
          <FlamePortrait skin={s.id} />
          {!has(s.id) ? <LockKeyhole aria-hidden size={15} /> : worn === s.id && <Check aria-hidden size={15} />}
        </button>)}
      </div>
      <div className="sp-choice">
        <div><strong>{c.skins[item.id]}</strong><p>{item.id === "classic" ? copy.classic : copy.benefit[item.id]}</p></div>
        <div className="sp-actions">{actions(item)}</div>
      </div>
      {message}
    </>}
  </details>;
}

function Exercise({ id, language, back }: { id: PracticeSkin; language: Language; back: () => void }) {
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<Progress>({ step: 0 });
  const copy = practiceCopy[language];
  const story = stories[language][index];
  const question = id === "emerald" || id === "gold" ? story[id] : null;
  const done = state.step === steps(id);
  const choose = (choice: number) => setState(prev => pick(id, story, prev, choice));
  const order = [[2, 0, 1], [1, 2, 0], [2, 1, 0]][index % 3];
  const feedback = done ? id === "moon" ? copy.reread : id === "gold" ? copy.right + " " + copy.retell : copy.right
    : state.wrong !== undefined ? copy.retry : "";
  return <section className="sp-exercise" aria-label={copy.benefit[id]}>
    <div className="sp-heading">
      <button type="button" onClick={back}><ChevronLeft size={18} aria-hidden />{copy.back}</button>
      <span>{index + 1} / {stories[language].length}</span>
    </div>
    <strong>{copy.benefit[id]}</strong>
    {id === "moon" && !done && <p>{copy.flow}</p>}
    {id === "amethyst" && !done && <p>{copy.order}</p>}
    {(id !== "amethyst" || state.step > 0) && !(id === "gold" && done) &&
      <p className="sp-passage" aria-live="polite">
        {story.lines.slice(0, id === "amethyst" ? state.step : 3).map((line, i) =>
          <span key={i} data-current={id === "moon" && i === state.step || undefined}>{line} </span>)}
      </p>}
    {id === "moon" && !done && <button type="button" className="sp-primary" onClick={() => choose(state.step)}>
      {copy.next} · {state.step + 1} / 3
    </button>}
    {question && <p>{question.ask}</p>}
    {id !== "moon" && <div className="sp-answers">
      {(question ? [0, 1, 2] : order).map(i => {
        const correct = question ? done && question.answer === i : i < state.step;
        return <button type="button" key={i} disabled={done || correct} data-right={correct || undefined}
          data-wrong={state.wrong === i || undefined} onClick={() => choose(i)}>
          {correct && <Check size={18} aria-hidden />}{question ? question.choices[i] : story.lines[i]}
        </button>;
      })}
    </div>}
    <p className="sp-message" role="status">{feedback}</p>
    {done && <div className="sp-actions">
      <button type="button" onClick={() => setState({ step: 0 })}>{copy.again}</button>
      <button type="button" className="sp-primary" onClick={() => {
        setIndex((index + 1) % stories[language].length);
        setState({ step: 0 });
      }}>{copy.more}</button>
    </div>}
  </section>;
}
