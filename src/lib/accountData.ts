/**
 * accountData.ts — стирает всё, что аккаунт оставил в Firestore.
 *
 * Работает с клиента под обычными правилами, а не через функцию: функции
 * требуют тарифа Blaze и могут быть не развёрнуты, а удаление аккаунта обязано
 * работать всегда (App Store Guideline 5.1.1(v)). Firestore приходит
 * параметром, чтобы проверять модуль на эмуляторе с настоящими правилами:
 * npm run test:emulator.
 *
 * Добавляете новую коллекцию с данными семьи — добавьте её и сюда: Firestore
 * не удаляет вложенные коллекции вместе с документом.
 */
import {
  collection, doc, getDocs, query, runTransaction, where, writeBatch,
  type DocumentReference, type Firestore,
} from "firebase/firestore";

/** Коллекции под users/{uid}, кроме профилей — у тех есть свои вложенные. */
const USER_COLLECTIONS = ["rewards", "rewardRequests", "mathSolutions"];
const PROFILE_COLLECTIONS = ["sessions", "achievements"];

/** В пакете Firestore не больше 500 операций. */
const BATCH_SIZE = 400;

async function deleteAll(db: Firestore, refs: DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + BATCH_SIZE)) batch.delete(ref);
    await batch.commit();
  }
}

/**
 * Матч общий с другими детьми, поэтому его не удаляем, а убираем из него имя
 * и аватар. Матчи без playerIds (созданные до этого поля) так не найти.
 */
async function anonymizeMatches(db: Firestore, profileId: string): Promise<void> {
  const snap = await getDocs(
    query(collection(db, "matches"), where("playerIds", "array-contains", profileId)),
  );
  for (const m of snap.docs) {
    await runTransaction(db, async (tx) => {
      const fresh = await tx.get(m.ref);
      if (!fresh.exists()) return;
      const players = (fresh.data().players ?? []) as { profileId: string }[];
      tx.update(m.ref, {
        players: players.map((p) =>
          p.profileId === profileId ? { ...p, name: "Игрок", avatar: "🙂" } : p,
        ),
      });
    });
  }
}

/**
 * Порядок важен: сначала публичное и вложенное, профили и сам документ
 * родителя — в конце. Оборвалась связь — повторное удаление найдёт по
 * оставшимся профилям всё, что не успело стереться.
 */
export async function eraseAccountData(db: Firestore, uid: string): Promise<void> {
  const user = doc(db, "users", uid);
  const profiles = (await getDocs(collection(user, "profiles"))).docs.map((d) => d.ref);

  for (const profile of profiles) await anonymizeMatches(db, profile.id);

  const nested = await Promise.all([
    ...profiles.flatMap((p) => PROFILE_COLLECTIONS.map((name) => getDocs(collection(p, name)))),
    ...USER_COLLECTIONS.map((name) => getDocs(collection(user, name))),
    getDocs(query(collection(db, "books"), where("ownerId", "==", uid))),
  ]);

  await deleteAll(db, [
    ...profiles.map((p) => doc(db, "leaderboard", p.id)),
    ...nested.flatMap((snap) => snap.docs.map((d) => d.ref)),
  ]);
  await deleteAll(db, [...profiles, user]);
}
