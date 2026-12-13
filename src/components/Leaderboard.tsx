import { BookserIcon } from "@/components/BookserIcon";
import { RoomSheet, CloseButton } from "@/components/RoomControls";
/**
 * Leaderboard — общий рейтинг детей по монетам.
 *
 * Зачем: соревнование с ровесниками — сильнейший мотиватор в этом возрасте,
 * и именно на нём держатся Duolingo и подобные приложения.
 *
 * ПРИВАТНОСТЬ. Показываем только имя и монеты — ничего, по чему можно найти
 * ребёнка. Возраст, язык, книги и статистика в рейтинг не попадают: это
 * детское приложение, и лишние данные наружу выносить нельзя.
 */

import { useEffect, useState } from "react";
import { Medal, Coins } from "lucide-react";
import { getLeaderboard, type LeaderboardRow } from "@/lib/firestore";
import { CHILD_NAV, RANKING } from "@/lib/childCopy";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { ProfileAvatar } from "@/components/ProfileAvatar";

export function Leaderboard({
  open, currentProfileId, onClose,
}: { open: boolean; currentProfileId: string; onClose: () => void }) {
  const { language } = useGuidePreferences();
  const copy = RANKING[language];
  const nav = CHILD_NAV[language];
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null);

  useEffect(() => {
    if (!open) return;
    void getLeaderboard(50).then(setRows);
  }, [open]);

  if (!open) return null;

  const myIndex = rows?.findIndex((r) => r.profileId === currentProfileId) ?? -1;

  return (
    <RoomSheet title={nav.ranking} onClose={onClose}>
        <div className="sheet-toolbar">
          <div>
            <p className="eyebrow mb-1">{nav.ranking}</p>
            <p className="text-sm text-ink-soft dark:text-ink-faint">{copy.lead}</p>
          </div>
          <CloseButton label={nav.close} onClick={onClose} />
        </div>

        {rows === null ? (
          <p className="text-sm text-ink-faint text-center py-8">{nav.loading}…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-ink-faint text-center py-8">{copy.empty}</p>
        ) : (
          <>
            {/* Чемпион — отдельной большой карточкой */}
            <ChampionCard row={rows[0]} isMe={rows[0].profileId === currentProfileId} />

            <div className="space-y-2 mt-3">
              {rows.slice(1).map((r, i) => {
                const place = i + 2;
                const isMe = r.profileId === currentProfileId;
                return (
                  <div key={r.profileId}
                    className={`flex items-center gap-3 rounded-2xl p-3 ${
                      isMe ? "bg-brand-500/10 ring-2 ring-brand-400" : "bg-black/[0.02] dark:bg-white/5"
                    }`}>
                    <span className="w-7 text-center font-display font-extrabold text-ink-faint shrink-0">
                      {place <= 3 ? <Medal className="w-5 h-5 mx-auto text-amber-500" strokeWidth={2.2} /> : place}
                    </span>
                    <ProfileAvatar profileId={r.profileId} value={r.avatar} size={32} language={language} />
                    <span className="flex-1 font-bold text-ink dark:text-white truncate">
                      {r.name}{isMe && ` (${copy.me})`}
                    </span>
                    <span className="flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400 text-sm">
                      <Coins className="w-3.5 h-3.5" strokeWidth={2.4} />{r.coins}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Если ребёнок не попал в показанный список — покажем его место
                отдельно, иначе рейтинг демотивирует вместо того чтобы тянуть. */}
            {myIndex === -1 && (
              <p className="text-xs text-ink-faint text-center mt-4">
                {copy.hint}
              </p>
            )}
          </>
        )}
    </RoomSheet>
  );
}

/** Карточка чемпиона — с трофеем и приветствием. */
function ChampionCard({ row, isMe }: { row: LeaderboardRow; isMe: boolean }) {
  const { language } = useGuidePreferences();
  const copy = RANKING[language];
  return (
    <div className="rounded-3xl p-5 text-center bg-gradient-to-br from-amber-100 to-yellow-50 dark:from-amber-500/15 dark:to-yellow-500/10 border-2 border-amber-400/40">
      <BookserIcon value="cup" size={58} />
      <p className="text-xs font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-400">
        {copy.champion}
      </p>
      <div className="flex items-center justify-center gap-2 mt-2">
        <ProfileAvatar profileId={row.profileId} value={row.avatar} size={44} language={language} />
        <p className="font-display font-extrabold text-2xl text-ink dark:text-white">{row.name}</p>
      </div>
      <p className="flex items-center justify-center gap-1.5 mt-1 font-bold text-amber-600 dark:text-amber-400">
        <Coins className="w-4 h-4" strokeWidth={2.4} />{row.coins}
      </p>
      {isMe && (
        <p className="mt-2 text-sm font-bold text-amber-700 dark:text-amber-300">
          {copy.greet}
        </p>
      )}
    </div>
  );
}
