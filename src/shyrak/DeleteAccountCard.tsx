import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { PARENT_COPY } from "@/lib/parentDashboardCopy";
import { useState } from "react";
import { prepareParentProof } from "@/lib/parentSignIn";
import { accountDeletionAvailable, deleteAccount, IncompleteAccountDeletion } from "@/lib/accountDeletion";
import { useToast } from "./Toast";
import type { LocalUser } from "@/hooks/useLocalAuth";
import { billingEnabled, openManageSubscription } from "@/lib/purchases";
import { useParentAccess } from "./ParentAccess";

/**
 * Удаление аккаунта (App Store Guideline 5.1.1(v)). Показывать только за
 * родительским кодом. Есть и в дашборде, и на экране подписки: у того, кто не
 * подписался, аккаунт тоже есть, а в дашборд без подписки не попасть.
 */
export function DeleteAccountCard({ user }: { user: LocalUser }) {
  const { language } = useGuidePreferences();
  const approved = useParentAccess().captureApproval();
  const toast = useToast();
  const c = PARENT_COPY[language];
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const remove = async () => {
    if (busy || !approved()) return;
    setError("");
    setBusy(true);
    try {
      await deleteAccount(user);
      // Дальше сменится семья в useLocalAuth и откроется стартовый экран.
    } catch (cause) {
      // The family switch unmounts this card before Firebase finishes.
      if (cause instanceof IncompleteAccountDeletion) {
        toast({ title: c.deletePartial });
        return;
      }
      setError(c.deleteError);
      setBusy(false);
    }
  };

  if (!accountDeletionAvailable) return null;

  return (
    <div className="card p-4 mt-4">
      <p className="font-display font-bold text-ink dark:text-white mb-1">🗑️ {c.deleteTitle}</p>
      <p className="text-sm text-ink-soft dark:text-ink-faint">
        {c.deleteText}
      </p>
      {billingEnabled && (
        <p className="text-sm text-ink-soft dark:text-ink-faint mt-2">
          {c.deleteWarn}{" "}
          <button className="font-bold text-brand-500" onClick={() => void openManageSubscription(user.uid, language, approved)}>
            {c.manage}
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
            {busy ? c.deleting : c.deleteFinal}
          </button>
          <button className="btn-ghost !py-2 text-sm" disabled={busy} onClick={() => setConfirming(false)}>
            {c.cancel}
          </button>
        </div>
      ) : (
        <button className="w-full mt-3 min-h-12 py-2 text-sm font-bold text-red-500" onClick={() => {
          if (!user.isAnonymous) prepareParentProof(user.uid);
          setConfirming(true);
        }}>
          {c.deleteAccount}
        </button>
      )}
    </div>
  );
}
