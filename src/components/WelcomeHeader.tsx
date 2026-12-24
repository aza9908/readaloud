import { ArrowLeft, ChevronDown, Globe2 } from "lucide-react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { LANGUAGES, type Language } from "@/lib/types";
import "./WelcomeHeader.css";

const copy = {
  ru: { language: "Язык", back: "Назад" },
  kk: { language: "Тіл", back: "Артқа" },
  en: { language: "Language", back: "Back" },
};

export function WelcomeHeader({ back, disabled, onLanguage }: {
  back?: () => void; disabled?: boolean; onLanguage?: () => void;
}) {
  const { language, setLanguage } = useGuidePreferences();
  const c = copy[language];
  return <header className="bs-start-head">
    {back && <button type="button" className="bs-prev" aria-label={c.back} disabled={disabled} onClick={back}>
      <ArrowLeft size={23} aria-hidden />
    </button>}
    <div className="bs-brand"><img width="34" height="34" src="/icon-180.png" alt="" />Bookser</div>
    <label className="bs-language">
      <Globe2 size={17} aria-hidden />{language === "kk" ? "ҚАЗ" : language.toUpperCase()}<ChevronDown size={14} aria-hidden />
      <select aria-label={c.language} disabled={disabled} value={language} onChange={e => {
        onLanguage?.();
        setLanguage(e.currentTarget.value as Language);
      }}>{LANGUAGES.map(({value, label}) => <option key={value} value={value} lang={value}>{label}</option>)}</select>
    </label>
  </header>;
}
