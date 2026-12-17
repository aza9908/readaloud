/**
 * «Герои»: the hero shop as a page, with the other reward places (wishes from parents, cards,
 * the family rating) as big cards under it.
 */
import { useState } from "react";
import { useSearch } from "wouter";
import { ChevronRight, Gift, Layers, Trophy } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { HEROES } from "@/lib/childCopy";
import { ChildBar, ChildSkeleton, ChildTabBar, ReaderUnavailable, useReader } from "@/components/ChildShell";
import { ShyraqSays } from "@/components/ShyraqSays";
import { AvatarShop } from "@/components/AvatarShop";
import { RewardsStore } from "@/components/RewardsStore";
import { CardCollection } from "@/components/CardCollection";
import { Leaderboard } from "@/components/Leaderboard";
import { useGuidePreferences } from "@/components/GuidePreferences";

export default function HeroesPage() {
  const { user } = useAuth();
  const profileId = new URLSearchParams(useSearch()).get("profile") ?? "";
  const { profile, sessions, unavailable, setProfile } = useReader(profileId);
  const { language } = useGuidePreferences();
  const c = HEROES[language] ?? HEROES.ru;
  const [sheet, setSheet] = useState<"wishes" | "cards" | "rating" | null>(null);
  if (unavailable) return <ReaderUnavailable />;
  if (!user || !profile) return <ChildSkeleton cards={2} />;
  const places = [
    { id: "wishes" as const, icon: Gift, title: c.wishes, text: c.wishesText },
    { id: "cards" as const, icon: Layers, title: c.cards, text: c.cardsText },
    { id: "rating" as const, icon: Trophy, title: c.rating, text: c.ratingText },
  ];
  return <main lang={language} className="world-shell child-shell heroes-shell">
    <ChildBar profile={profile} sessions={sessions} />
    <ShyraqSays id="heroes-title" title={c.title}><p className="home-line">{c.lead}</p></ShyraqSays>
    <AvatarShop inline open uid={user.uid} profile={profile} language={language} onClose={() => {}}
      onChanged={(avatar, purchase) => setProfile(current => {
        if (!current) return current;
        if (!purchase) return { ...current, avatar };
        return { ...current, avatar, coins: purchase.coins, unlockedAvatars: Array.from(new Set([...(current.unlockedAvatars ?? []), purchase.id])) };
      })} />
    <section aria-labelledby="more-rewards">
      <h2 id="more-rewards" className="section-title">{c.more}</h2>
      <div className="place-cards">
        {places.map(({ id, icon: Icon, title, text }) => <button key={id} type="button" className="kid-card place-card" onClick={() => setSheet(id)}>
          <span className="place-icon" aria-hidden="true"><Icon size={30} strokeWidth={2.2} /></span>
          <span><strong>{title}</strong><span className="kid-card-meta">{text}</span></span>
          <ChevronRight size={22} aria-hidden="true" />
        </button>)}
      </div>
    </section>
    <RewardsStore open={sheet === "wishes"} uid={user.uid} profile={profile} onClose={() => setSheet(null)} />
    <CardCollection open={sheet === "cards"} owned={profile.cards ?? []} language={language} onClose={() => setSheet(null)} />
    <Leaderboard open={sheet === "rating"} currentProfileId={profile.id} onClose={() => setSheet(null)} />
    <ChildTabBar profileId={profile.id} current="heroes" />
  </main>;
}
