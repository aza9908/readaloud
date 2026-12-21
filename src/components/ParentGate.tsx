/**
 * ParentGate — родительский замок: код, контрольный вопрос и Face ID.
 *
 * Закрывает награды, оплату и настройки от самого ребёнка. Без кода в семье
 * предлагает придумать его (дважды), затем выбрать контрольный вопрос для
 * пути «Забыли код?» и, где есть датчик, включить Face ID. Код остаётся
 * источником правды: Face ID только удобство на этом устройстве.
 *
 * Состояние разрешения и счётчик попыток живут в ParentAccess.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Delete, Lock, ScanFace, ShieldCheck } from "lucide-react";
import { RoomSheet } from "./RoomControls";
import { useParentAccess } from "./ParentAccess";
import { useGuidePreferences } from "./GuidePreferences";
import {
  attemptsLeft, hashAnswer, hashPin, isLockedOut, isValidAnswer, isValidPin, lockoutSecondsLeft,
  registerFailure, registerSuccess, RECOVERY_QUESTIONS, type RecoveryQuestion,
} from "@/lib/parentGate";
import { biometricAvailable, enrollBiometric, forgetBiometric, hasBiometric, verifyBiometric } from "@/lib/parentBiometric";
import { saveParentAccess, setParentRecovery } from "@/lib/firestore";
import { gateCopy, type GatePurpose } from "@/lib/parentCopy";
import { prepareParentProof } from "@/lib/parentSignIn";
import { hasParentSignIn, reauthenticateParent } from "@/lib/auth";

interface Props {
  onUnlocked?: () => void;
  /** Без onCancel окно не закрыть: так выглядит обязательный шаг после входа. */
  onCancel?: () => void;
  purpose?: GatePurpose;
}

type Stage = "enter" | "create" | "confirm" | "question" | "face" | "forgot";

const faceDeclinedKey = (uid: string) => "bookser.parentFaceIdDeclined." + uid;
/** Отложенный вопрос не спрашиваем снова до перезагрузки. */
const questionLater = new Set<string>();

export function ParentGate({ onUnlocked, onCancel, purpose = "dashboard" }: Props) {
  const parent = useParentAccess();
  const { uid, access, gate, setGate } = parent;
  const { language } = useGuidePreferences();
  const c = gateCopy[language];

  const [stage, setStage] = useState<Stage | null>(() =>
    !access ? null : access.pinHash ? "enter" : "create");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  /** Новый код после «Забыли код?»: другой заголовок, вопрос уже есть. */
  const [resetting, setResetting] = useState(false);
  /** Хеш нового кода ждёт контрольного вопроса, чтобы сохранить их одной записью. */
  const [pendingHash, setPendingHash] = useState<string | null>(null);
  /** Вопрос предложен после ввода старого кода: его можно отложить. */
  const [optionalQuestion, setOptionalQuestion] = useState(false);
  const [question, setQuestion] = useState<RecoveryQuestion>(RECOVERY_QUESTIONS[0]);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [faceReady, setFaceReady] = useState(false);
  const autoFace = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const locked = isLockedOut(gate, now);

  // Первый экран зависит от того, есть ли у семьи код.
  useEffect(() => {
    if (access && stage === null) setStage(access.pinHash ? "enter" : "create");
  }, [access, stage]);

  useEffect(() => { void biometricAvailable().then(setFaceReady); }, []);

  useEffect(() => {
    if (stage === "forgot" && hasParentSignIn()) prepareParentProof(uid);
  }, [stage, uid]);

  // Живой обратный отсчёт паузы.
  useEffect(() => {
    if (!isLockedOut(gate, Date.now())) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [gate]);

  // Face ID включён на этом устройстве: пробуем его сразу, при неудаче остаётся код.
  useEffect(() => {
    if (stage !== "enter" || autoFace.current || !hasBiometric(uid) || isLockedOut(gate, Date.now())) return;
    autoFace.current = true;
    void tryFace();
  }, [stage, uid]);

  const finish = () => {
    // A late biometric result must not reopen a cancelled prompt. Setting
    // the first code or approving one story never opens the family dashboard.
    if (!mounted.current || document.hidden) return;
    if (purpose !== "setup" && purpose !== "upload" && purpose !== "share" && purpose !== "review" && purpose !== "arena") parent.unlock();
    onUnlocked?.();
  };

  const offerFaceOrFinish = (fresh: boolean) => {
    let declined = false;
    try { declined = localStorage.getItem(faceDeclinedKey(uid)) === "1"; } catch { /* Спросим снова. */ }
    if (faceReady && !hasBiometric(uid) && (fresh || !declined)) setStage("face");
    else finish();
  };

  /** Код подтверждён или создан: дальше вопрос (если его нет), Face ID, вход. */
  const afterCode = (fresh: boolean) => {
    setPin(""); setConfirmPin(""); setError("");
    if (!access?.recovery && !questionLater.has(uid)) {
      setOptionalQuestion(!fresh);
      setStage("question");
      return;
    }
    offerFaceOrFinish(fresh);
  };

  async function tryFace() {
    if (busy) return;
    setBusy(true);
    const ok = await verifyBiometric(uid);
    setBusy(false);
    if (ok) {
      setGate(registerSuccess());
      afterCode(false);
    }
  }

  const fail = (message: (left: number) => string) => {
    const at = Date.now();
    const next = registerFailure(gate, at);
    setGate(next);
    setNow(at);
    setError(isLockedOut(next, at) ? c.tooMany : message(attemptsLeft(next)));
  };

  const press = (digit: string) => {
    if (locked || busy) return;
    setError("");
    const target = stage === "confirm" ? confirmPin : pin;
    if (target.length >= 4) return;
    const next = target + digit;
    if (stage === "confirm") setConfirmPin(next);
    else setPin(next);
    if (next.length === 4) void submit(next);
  };

  const erase = () => {
    setError("");
    if (stage === "confirm") setConfirmPin((v) => v.slice(0, -1));
    else setPin((v) => v.slice(0, -1));
  };

  const submit = async (value: string) => {
    if (stage === "create") {
      if (!isValidPin(value)) { setError(c.mismatch); setPin(""); return; }
      setStage("confirm");
      return;
    }
    if (stage === "confirm") {
      if (value !== pin) {
        setError(c.mismatch);
        setPin(""); setConfirmPin(""); setStage("create");
        return;
      }
      const hash = await hashPin(value, uid);
      if (!access?.recovery) {
        // Код без вопроса не сохраняем: сначала вопрос, потом всё вместе.
        setPendingHash(hash);
        afterCode(true);
        return;
      }
      setBusy(true);
      try {
        await saveParentAccess(uid, hash);
        parent.setAccess({ pinHash: hash, recovery: access.recovery });
        afterCode(true);
      } catch {
        setError(c.saveFailed);
        setConfirmPin("");
      } finally {
        setBusy(false);
      }
      return;
    }
    // stage === "enter"
    const hash = await hashPin(value, uid);
    if (hash === access?.pinHash) {
      setGate(registerSuccess());
      afterCode(false);
    } else {
      setPin("");
      fail(c.wrongCode);
    }
  };

  const saveQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!isValidAnswer(answer)) { setError(c.answerShort); return; }
    setBusy(true);
    setError("");
    try {
      const recovery = { question, answerHash: await hashAnswer(answer, uid) };
      if (pendingHash) await saveParentAccess(uid, pendingHash, recovery);
      else await setParentRecovery(uid, recovery);
      parent.setAccess({ pinHash: pendingHash ?? access?.pinHash ?? null, recovery });
      setPendingHash(null);
      setAnswer("");
      offerFaceOrFinish(!optionalQuestion);
    } catch {
      setError(c.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const skipQuestion = () => {
    questionLater.add(uid);
    setError("");
    offerFaceOrFinish(false);
  };

  const checkAnswer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || locked || !access?.recovery) return;
    if (!isValidAnswer(answer)) { setError(c.answerShort); return; }
    setBusy(true);
    const hash = await hashAnswer(answer, uid);
    setBusy(false);
    if (hash !== access.recovery.answerHash) { fail(c.wrongAnswer); return; }
    setGate(registerSuccess());
    startReset();
  };

  /** Право на новый код подтверждено: Face ID старого кода забываем. */
  const startReset = () => {
    forgetBiometric(uid);
    setAnswer(""); setPin(""); setConfirmPin(""); setError("");
    setResetting(true);
    setStage("create");
  };

  const reauth = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await reauthenticateParent();
      startReset();
    } catch {
      setError(c.reauthFailed);
    } finally { setBusy(false); }
  };

  const enableFace = async () => {
    setBusy(true);
    await enrollBiometric(uid, c.enterTitle);
    setBusy(false);
    finish();
  };

  const declineFace = () => {
    try { localStorage.setItem(faceDeclinedKey(uid), "1"); } catch { /* Спросим в следующий раз. */ }
    finish();
  };

  if (access === null) {
    return (
      <RoomSheet title={c.enterTitle} onClose={onCancel} className="pin-sheet text-center">
        <p role="alert" className="text-sm text-ink-faint my-4">{c.loadFailed}</p>
        <button className="btn-primary w-full" onClick={parent.reload}>{c.retry}</button>
        {onCancel && <button className="btn-ghost w-full mt-2" onClick={onCancel}>{c.cancel}</button>}
      </RoomSheet>
    );
  }

  if (!access || stage === null) {
    return (
      <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 backdrop-blur-sm" role="status">
        <p className="text-white/80 text-sm">{c.loading}</p>
      </div>
    );
  }

  const icon = (Icon: typeof Lock) => (
    <div className="pin-icon w-14 h-14 rounded-2xl bg-brand-500/10 grid place-items-center mx-auto mb-3">
      <Icon className="w-7 h-7 text-brand-500" strokeWidth={2.2} aria-hidden="true" />
    </div>
  );
  const messages = (
    <>
      {error && <p role="alert" className="text-sm font-bold text-red-500 mb-3">{error}</p>}
      {locked && <p className="text-sm text-ink-faint mb-3">{c.wait(lockoutSecondsLeft(gate, now))}</p>}
    </>
  );

  if (stage === "question") {
    return (
      <RoomSheet title={c.questionTitle} onClose={onCancel} className="pin-sheet">
        {icon(ShieldCheck)}
        <h2 className="font-display font-extrabold text-xl text-ink dark:text-white text-center">{c.questionTitle}</h2>
        <p className="text-sm text-ink-faint mt-1 mb-4 text-center">{c.questionHint}</p>
        <form onSubmit={saveQuestion} className="grid gap-2">
          <div className="grid gap-2" role="group" aria-label={c.questionTitle}>
            {RECOVERY_QUESTIONS.map((q) => (
              <button key={q} type="button" aria-pressed={question === q} onClick={() => setQuestion(q)}
                className={`min-h-14 rounded-2xl px-4 text-left font-bold border-2 ${question === q ? "border-brand-500 bg-brand-500/10" : "border-black/10 dark:border-white/15"}`}>
                {c.questions[q]}
              </button>
            ))}
          </div>
          <label htmlFor="parent-answer" className="text-sm font-bold mt-2">{c.answer}</label>
          <input id="parent-answer" className="input" value={answer} maxLength={80} autoComplete="off"
            onChange={(e) => { setAnswer(e.target.value); setError(""); }} />
          {messages}
          <button className="btn-primary w-full" disabled={busy}>{c.save}</button>
          {optionalQuestion && <button type="button" className="btn-ghost w-full" onClick={skipQuestion}>{c.later}</button>}
        </form>
      </RoomSheet>
    );
  }

  if (stage === "face") {
    return (
      <RoomSheet title={c.faceTitle} onClose={finish} className="pin-sheet text-center">
        {icon(ScanFace)}
        <h2 className="font-display font-extrabold text-xl text-ink dark:text-white">{c.faceTitle}</h2>
        <p className="text-sm text-ink-faint mt-1 mb-5">{c.faceHint}</p>
        <button className="btn-primary w-full" disabled={busy} onClick={() => void enableFace()}>{c.faceOn}</button>
        <button className="btn-ghost w-full mt-2" disabled={busy} onClick={declineFace}>{c.later}</button>
      </RoomSheet>
    );
  }

  if (stage === "forgot") {
    const recovery = access.recovery;
    return (
      <RoomSheet title={c.forgot} onClose={onCancel} className="pin-sheet">
        {icon(ShieldCheck)}
        <h2 className="font-display font-extrabold text-xl text-ink dark:text-white text-center">{c.forgot}</h2>
        {recovery ? (
          <form onSubmit={checkAnswer} className="grid gap-2 mt-3">
            <p className="text-sm text-ink-faint text-center mb-2">{c.forgotHint}</p>
            <label htmlFor="parent-recovery" className="text-sm font-bold">{c.questions[recovery.question]}</label>
            <input id="parent-recovery" className="input" value={answer} maxLength={80} autoComplete="off" disabled={locked}
              onChange={(e) => { setAnswer(e.target.value); setError(""); }} />
            {messages}
            <button className="btn-primary w-full" disabled={busy || locked}>{c.check}</button>
          </form>
        ) : (
          <p className="text-sm text-ink-faint text-center my-3">{c.noQuestion}</p>
        )}
        {!recovery && messages}
        {hasParentSignIn() && <button className="btn-ghost w-full mt-2" disabled={busy} onClick={() => void reauth()}>{c.reauth}</button>}
        <button className="btn-ghost w-full mt-2" onClick={() => { setStage("enter"); setAnswer(""); setError(""); }}>{c.back}</button>
      </RoomSheet>
    );
  }

  const shown = stage === "confirm" ? confirmPin : pin;
  const title = stage === "create" ? (resetting ? c.resetTitle : c.createTitle) : stage === "confirm" ? c.confirmTitle : c.enterTitle;
  const subtitle = stage === "create" ? c.createWhy : stage === "confirm" ? c.confirmHint : c.purpose[purpose];
  const digitClass = "h-14 rounded-2xl bg-black/[0.04] dark:bg-white/5 font-display font-bold text-xl text-ink dark:text-white active:scale-95 transition-transform disabled:opacity-40";

  return (
    <RoomSheet title={title} onClose={onCancel} className="pin-sheet text-center">
      {icon(stage === "enter" ? Lock : ShieldCheck)}
      <h2 className="font-display font-extrabold text-xl text-ink dark:text-white">{title}</h2>
      <p className="text-sm text-ink-faint mt-1 mb-5">{subtitle}</p>

      {/* Точки вместо цифр, чтобы код нельзя было подсмотреть */}
      {/* Four dots pulse once when the code is complete; a wrong code shakes them (CSS only). */}
      <div className="pin-dots flex justify-center gap-3 mb-5" aria-hidden="true"
        data-full={shown.length === 4 || undefined} data-error={!!error || undefined}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`w-3.5 h-3.5 rounded-full transition-all ${i < shown.length ? "bg-brand-500 scale-110" : "bg-black/10 dark:bg-white/15"}`} />
        ))}
      </div>

      {messages}

      <div className="grid grid-cols-3 gap-2" role="group" aria-label={c.digits}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} onClick={() => press(d)} disabled={locked || busy} className={digitClass}>{d}</button>
        ))}
        {onCancel
          ? <button onClick={onCancel} className="h-14 rounded-2xl text-sm font-bold text-ink-faint">{c.cancel}</button>
          : <span />}
        <button onClick={() => press("0")} disabled={locked || busy} className={digitClass}>0</button>
        <button onClick={erase} aria-label={c.erase} disabled={locked || busy}
          className="h-14 rounded-2xl grid place-items-center text-ink-faint disabled:opacity-40">
          <Delete className="w-5 h-5" strokeWidth={2.2} />
        </button>
      </div>

      {stage === "enter" && (
        <>
          {hasBiometric(uid) && (
            <button className="btn-ghost w-full mt-4 flex items-center justify-center gap-2" disabled={busy || locked} onClick={() => void tryFace()}>
              <ScanFace className="w-5 h-5" aria-hidden="true" />{c.faceUse}
            </button>
          )}
          <button className="bar-link mx-auto mt-3" onClick={() => { setStage("forgot"); setError(""); }}>{c.forgot}</button>
          <p className="text-xs text-ink-faint mt-2 leading-relaxed">{c.why}</p>
        </>
      )}
    </RoomSheet>
  );
}
