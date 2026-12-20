import { useEffect, useRef, useState } from "react";
import { Check, Gift as GiftIcon, LockKeyhole, Sparkles, X } from "lucide-react";
import type { Language } from "@/lib/types";
import type { LevelInfo } from "./progress";
import { SHYRAK_COPY } from "./copy";
import { FlamePortrait } from "./FlamePortrait";
import { CloseX, GoldButton, Panel } from "./ui";
import { FlameFinery } from "./FlameFinery";
import { gifts, giftCopy, xpNeeded, giftTier, tierNames, type Gift, type Outfit } from "./flameGifts";
import "./flameWardrobe.css";

export function FlameWardrobe({ level, language, skin, outfit, seen, onClose, onApply }: {
  level: LevelInfo; language: Language; skin: string; outfit: Outfit; seen: number;
  onClose: () => void; onApply: (outfit: Outfit) => void;
}) {
  const c = SHYRAK_COPY[language];
  const t = giftCopy[language];
  const last = [...gifts].reverse().find(g => g.level <= level.level && g.level > seen);
  const next = gifts.find(g => g.level > level.level);
  const [slot, setSlot] = useState<Gift["slot"]>(last?.slot ?? "charm");
  const [draft, setDraft] = useState<Outfit>(outfit);
  const [preview, setPreview] = useState<Gift | null>(null);
  const shelf = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const grid = shelf.current;
    if (!grid) return;
    const focus = [...gifts].reverse().find(g => g.slot === slot && g.level <= level.level && g.level > seen);
    const id = focus?.id ?? outfit[slot];
    const item = id ? grid.querySelector<HTMLElement>(`[data-gift="${id}"]`) : null;
    grid.scrollTop = item && item.closest("[data-tier]")?.getAttribute("data-tier") !== "0" && item.offsetTop + item.offsetHeight > grid.clientHeight ?
      item.offsetTop - (grid.clientHeight - item.offsetHeight) / 2 : 0;
  }, [slot, seen, level.level, outfit]);
  const hint = preview ?? next;
  const wearing = preview ? { ...draft, [preview.slot]: preview.id } : draft;
  const needed = hint && xpNeeded(hint.level, level.xp);
  const select = (gift?: Gift) => {
    if (gift && gift.level > level.level) { setPreview(gift); return; }
    setPreview(null);
    setDraft({ ...draft, [slot]: gift?.id });
  };
  return <Panel open onClose={onClose} labelledBy="xp-title" className="xp-panel">
    <header className="xp-head">
      <h2 id="xp-title"><GiftIcon size={22} aria-hidden="true"/>{t.title}</h2>
      <CloseX label={c.close} onClick={onClose} />
    </header>
    <div className="xp-body">
      <section className="xp-view">
        <div className="xp-stage">
          <svg className="xp-sky" viewBox="0 0 180 160" aria-hidden="true">
            {[[18,60,1],[46,29,.5],[136,42,.7],[151,97,.5],[25,107,.4],[123,20,.35]].map(([x,y,s]) =>
              <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9" fill="#ffe7ac" />)}
          </svg>
          <div className="xp-model">
            <FlamePortrait skin={skin} charm={wearing.charm}/>
            <FlameFinery outfit={wearing} />
          </div>
        </div>
        <div className="xp-summary">
          <div className="xp-count"><strong>{c.level(level.level)}</strong>
            <span>{level.level === 99 ? level.xp : `${level.xp - level.from} / ${level.to - level.from}`} XP</span>
          </div>
          <progress aria-label={c.xp} max={level.to-level.from} value={Math.min(level.xp-level.from,level.to-level.from)} />
          <p>{t.experience}</p>
        </div>
      </section>
      <section className="xp-picker">
        <div className="xp-select" role="group" aria-label={t.title}>
          {(["charm", "glow"] as const).map(id => <button type="button" key={id} aria-pressed={slot === id}
            onClick={() => { setPreview(null); setSlot(id); }}>
            {id === "charm" ? <GiftIcon size={16} aria-hidden="true"/> : <Sparkles size={16} aria-hidden="true"/>}
            {t[id]}{slot !== id && gifts.some(g => g.slot === id && g.level > seen && g.level <= level.level)
              && <span className="xp-dot" aria-label={t.newGift} role="img" />}
          </button>)}
        </div>
        <div className="xp-shelf" ref={shelf}>
          {tierNames[language].map((name, tier) => {
            const items = gifts.filter(g => g.slot === slot && giftTier(g.level) === tier);
            return <section key={name} data-tier={tier}>
              <h3>{name}<span>{items.filter(item => item.level <= level.level).length} / {items.length}</span></h3>
              <div className="xp-list" data-pair={items.length === 2 || undefined}>
                {tier === 0 && <button type="button" aria-pressed={!preview && !draft[slot]} onClick={() => select()}>
                  <X className="xp-none" aria-hidden="true" /><span className="xp-name">{t.clear}</span>
                </button>}
                {items.map(g => {
                  const locked = g.level > level.level;
                  const selected = !preview && draft[slot] === g.id;
                  return <button key={g.id} data-gift={g.id} type="button" aria-pressed={selected} data-trying={preview === g || undefined}
                    aria-label={locked ? t.preview + " · " + g[language] + " · " + c.level(g.level) : g[language]} onClick={() => select(g)}>
                    <FlameFinery sample outfit={{ [slot]: g.id }} />
                    <span className="xp-name">{language === "kk" && g.id === "orbit" ? <>Шоқ&shy;жұлдыз</>
                      : language === "kk" && g.id === "rainbow" ? <>Кемпір&shy;қосақ</>
                      : language === "kk" && g.id === "planets" ? <>Ғалам&shy;шарлар</>
                      : language === "kk" && g.id === "polaris" ? <>Темір&shy;қазық</>
                      : language === "ru" && g.id === "orbit" ? <>Со&shy;звез&shy;дие</> : g[language]}</span>
                    {locked ? <b className="xp-lock"><LockKeyhole size={12} aria-hidden="true"/>{g.level}</b>
                      : selected ? <Check className="xp-check" size={17} aria-hidden="true"/>
                      : g.level > seen && <span className="xp-dot" role="img" aria-label={t.newGift} />}
                  </button>;
                })}
              </div>
            </section>;
          })}
        </div>
      </section>
    </div>
    <footer className="xp-footer">
      <p aria-live="polite">{hint ? <>
        <small>{preview ? t.preview : t.next} · +{needed} XP</small>
        {hint[language]} <span className="xp-level">{c.level(hint.level)}</span>
      </> : t.all}</p>
      {preview ? <button className="sh-dark-pill" type="button" onClick={() => setPreview(null)}>{c.close}</button>
        : <GoldButton onClick={() => onApply(draft)}><Check size={18} aria-hidden="true"/>{t.apply}</GoldButton>}
    </footer>
  </Panel>;
}
