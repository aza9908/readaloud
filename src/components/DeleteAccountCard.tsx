import { useState } from "react";
import { accountDeletionAvailable, deleteAccount } from "@/lib/accountDeletion";
import type { LocalUser } from "@/hooks/useLocalAuth";
import { billingEnabled, openManageSubscription } from "@/lib/purchases";

/**
 * Удаление аккаунта (App Store Guideline 5.1.1(v)). Показывать только за
 * родительским кодом. Есть и в дашборде, и на экране подписки: у того, кто не
 * подписался, аккаунт тоже есть, а в дашборд без подписки не попасть.
 */
export function DeleteAccountCard({ user }: { user: LocalUser }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const remove = async () => {
    setError("");
    setBusy(true);
    try {
      await deleteAccount(user);
      // Дальше сменится семья в useLocalAuth и откроется стартовый экран.
    } catch (e) {
      console.error("deleteAccount", e);
      setError("Не удалось удалить аккаунт. Проверьте интернет и попробуйте ещё раз.");
      setBusy(false);
    }
  };

  if (!accountDeletionAvailable) return null;

  return (
    <div className="card p-4 mt-4">
      <p className="font-display font-bold text-ink dark:text-white mb-1">🗑️ Удаление аккаунта</p>
      <p className="text-sm text-ink-soft dark:text-ink-faint">
        Сотрёт профили детей, историю чтения, монеты, награды и добавленные книги. Вернуть их нельзя.
      </p>
      {billingEnabled && (
        <p className="text-sm text-ink-soft dark:text-ink-faint mt-2">
          Подписку это не отменит: её списывает Apple. Сначала отмените её, если она больше не нужна.{" "}
          <button className="font-bold text-brand-500" onClick={() => void openManageSubscription(user.uid)}>
            Управлять подпиской
          </button>
        </p>
      )}
      {error && <p className="text-sm text-red-500 mt-2">{error}</p>}

      {confirming ? (
        <div className="flex gap-2 mt-3">
          <button
            className="flex-1 rounded-2xl py-2 text-sm font-bold bg-red-500 text-white disabled:opacity-50"
            disabled={busy}
            onClick={() => void remove()}
          >
            {busy ? "Удаляю…" : "Удалить навсегда"}
          </button>
          <button className="btn-ghost !py-2 text-sm" disabled={busy} onClick={() => setConfirming(false)}>
            Отмена
          </button>
        </div>
      ) : (
        <button className="w-full mt-3 min-h-12 py-2 text-sm font-bold text-red-500" onClick={() => setConfirming(true)}>
          Удалить аккаунт
        </button>
      )}
    </div>
  );
}
