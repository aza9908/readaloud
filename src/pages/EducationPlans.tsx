import { useEffect, useRef, useState } from "react";
import { ArrowLeft, GraduationCap, School } from "lucide-react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { useParentAccess } from "@/components/ParentAccess";
import { SUBSCRIPTION_COPY } from "@/lib/subscriptionCopy";
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import { activateClassPlan, EDUCATION, prepareClassPlans, type Plans } from "@/lib/classPlans";
import type { EducationOffer } from "@/lib/appleMonthly";
import { openManageSubscription } from "@/lib/appleMonthly";

const labels = {
  ru: {
    title: "Bookser для учителя", class: "Класс", school: "Школа", period: "в месяц",
    seats: ["1 класс · до 20 учеников", "10 классов · до 200 учеников"],
    body: "Отдельное место для каждого ученика, библиотека и соревнования по чтению. Вход без почты после одобрения учителя.",
    separate: "Bookser Education продлевается каждый месяц. Оплата списывается отдельно. Семейная подписка Bookser Pro продолжит действовать и оплачиваться, пока вы её не отмените.",
    active: "Действует", manage: "Управление подписками", buy: "Оформить",
    terms: "Условия", privacy: "Конфиденциальность", off: "Покупка пока недоступна. Списания не будет.",
    sync: "Не удалось подтвердить доступ. Если покупка уже прошла, восстановите её с этим же аккаунтом учителя.",
    pending: "Покупка ожидает подтверждения. После одобрения восстановите её здесь.",
  },
  kk: {
    title: "Мұғалімге арналған Bookser", class: "Сынып", school: "Мектеп", period: "айына",
    seats: ["1 сынып · 20 оқушыға дейін", "10 сынып · 200 оқушыға дейін"],
    body: "Әр оқушыға жеке орын, кітапхана және оқу жарыстары. Оқушылар мұғалім мақұлдағаннан кейін поштасыз кіреді.",
    separate: "Bookser Education ай сайын автоматты түрде жаңарады. Төлем бөлек алынады. Отбасылық Bookser Pro жазылымын тоқтатпасаңыз, оның төлемі де алына береді.",
    active: "Белсенді", manage: "Жазылымдарды басқару", buy: "Жазылу",
    terms: "Шарттар", privacy: "Құпиялық", off: "Сатып алу әзірше қолжетімсіз. Ақша алынбайды.",
    sync: "Қолжетімділікті растау мүмкін болмады. Төлем жасалса, мұғалімнің сол аккаунтымен сатып алуды қалпына келтіріңіз.",
    pending: "Сатып алу растауды күтуде. Мақұлданғаннан кейін осы жерден қалпына келтіріңіз.",
  },
  en: {
    title: "Bookser for teachers", class: "Class", school: "School", period: "per month",
    seats: ["1 class · up to 20 students", "10 classes · up to 200 students"],
    body: "Individual seats, a library and reading competitions. Students join without email after teacher approval.",
    separate: "Bookser Education renews monthly and is billed separately. It does not cancel your Bookser Pro family subscription.",
    active: "Active", manage: "Manage subscriptions", buy: "Subscribe",
    terms: "Terms", privacy: "Privacy", off: "Purchases are currently unavailable. You won’t be charged.",
    sync: "Access could not be verified. If you already paid, restore with the same teacher account.",
    pending: "Approval is pending. After approval, restore the purchase here.",
  },
};

export default function EducationPlans({ back }: { back: () => void }) {
  const { captureApproval, uid } = useParentAccess();
  const openLinks = captureApproval();
  const { language } = useGuidePreferences();
  const c = labels[language], common = SUBSCRIPTION_COPY[language];
  const [plans, setPlans] = useState<Plans | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const live = useRef(false);
  useEffect(() => {
    const approved = captureApproval();
    let current = true;
    live.current = true;
    setPlans(undefined);
    setError("");
    void prepareClassPlans(approved).then(async result => {
      if (!current || !approved()) return;
      if (!result.grant) {
        const status = await activateClassPlan(result, "resume", approved);
        if (!current || !approved()) return;
        if (status === "active") { back(); return; }
      }
      setPlans(result);
    }).catch(() => { if (current) setPlans(null); });
    return () => { live.current = false; current = false; };
  }, [attempt, captureApproval, back]);

  async function activate(offer: EducationOffer | "restore") {
    if (busy || !plans) return;
    const approved = captureApproval();
    setBusy(true);
    setError("");
    try {
      const status = await activateClassPlan(plans, offer, approved);
      if (!live.current) return;
      if (status === "active") back();
      else if (status === "empty") setError(common.none);
    } catch (e) {
      if (live.current) setError((e as { code?: string }).code === "PENDING" ? c.pending : c.sync);
    } finally { if (live.current) setBusy(false); }
  }

  return <main className="world-shell py-8">
    <section className="max-w-lg mx-auto space-y-4">
      <button type="button" className="bar-link" disabled={busy} onClick={back}><ArrowLeft size={18} />{common.back}</button>
      <h1 className="text-3xl font-display font-extrabold">{c.title}</h1>
      <p>{c.body}</p>
      <p className="rounded-2xl bg-black/5 dark:bg-white/10 p-3 text-sm font-semibold">{c.separate}</p>
      {EDUCATION.map(({ id, plan }, index) => {
        const offer = plans?.offers.find(o => o.productId === id);
        const active = plans?.grant?.plan === plan;
        const Icon = index ? School : GraduationCap;
        return <article key={id} className="rounded-3xl border p-5 space-y-2 bg-white/50 dark:bg-white/5">
          <h2 className="flex items-center gap-3 font-bold text-xl"><Icon aria-hidden="true" />{c[plan]}</h2>
          <p>{c.seats[index]}</p>
          {offer && <p className="font-semibold">{offer.price} {c.period}</p>}
          {!active && !offer && !!plans?.offers.length && <p>{common.unavailable}</p>}
          {active ? <strong>{c.active}</strong> : offer && <button className="btn-primary w-full" disabled={busy}
            onClick={() => void activate(offer)}>{c.buy} · {offer.price} {c.period}</button>}
        </article>;
      })}
      <p className="text-sm">{common.terms}</p>
      {plans === undefined ? <p role="status">{common.loading}</p> : !plans?.offers.length &&
        <p role="status">{c.off} <button className="underline" onClick={() => retry(n => n+1)}>{common.retry}</button></p>}
      {error && <p role="alert">{error}</p>}
      {plans && <div className="flex gap-2 flex-wrap">
        <button className="world-secondary" disabled={busy} onClick={() => void activate("restore")}>{common.restore}</button>
        <button className="bar-link" disabled={busy} onClick={() => void openManageSubscription(uid, language, captureApproval())}>{c.manage}</button>
      </div>}
      <nav className="flex flex-wrap gap-4 text-sm underline"
        onClickCapture={event => { if (!openLinks()) event.preventDefault(); }}>
        <a href={TERMS_URL} target="_blank" rel="noreferrer">{c.terms}</a>
        <a href={PRIVACY_URL} target="_blank" rel="noreferrer">{c.privacy}</a>
      </nav>
    </section>
  </main>;
}
