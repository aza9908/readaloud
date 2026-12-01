import { useState } from "react";
import { Mic } from "lucide-react";
import { ParentGate } from "./ParentGate";
import { RoomSheet } from "./RoomControls";
import { setKazakhSpeechOptIn } from "@/lib/firestore";
import { KAZAKH_RECORDING_INFO } from "@/lib/kazakhSpeech";

export function KazakhSpeechSetup({ uid, profileId, onClose }: { uid: string; profileId: string; onClose: () => void }) {
  const [unlocked, setUnlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  if (!unlocked) return <ParentGate uid={uid} onUnlocked={() => setUnlocked(true)} onCancel={onClose} />;

  const allow = async () => {
    setSaving(true);
    setError(false);
    try {
      await setKazakhSpeechOptIn(uid, profileId, true);
      onClose();
    } catch { setError(true); setSaving(false); }
  };

  return <RoomSheet title="Чтение вслух на казахском" className="voice-setup" onClose={saving ? undefined : onClose}>
    <div className="voice-setup-icon"><Mic size={24} aria-hidden="true" /></div>
    <h2>Чтение вслух на казахском</h2>
    <p>{KAZAKH_RECORDING_INFO}</p>
    <p>Разрешение можно отключить в родительском отчёте.</p>
    {error && <p role="alert">Не удалось сохранить разрешение. Попробуйте ещё раз.</p>}
    <button type="button" className="btn-primary w-full" disabled={saving} onClick={() => void allow()}>
      {saving ? "Сохраняем…" : "Разрешить запись"}
    </button>
    <button type="button" className="btn-ghost w-full" disabled={saving} onClick={onClose}>Продолжить без записи</button>
  </RoomSheet>;
}
