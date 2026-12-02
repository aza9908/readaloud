// Удаление данных аккаунта на эмуляторах Firebase с настоящими firestore.rules.
// Запуск: npm run test:emulator (нужна Java). В npm test не входит.
import { transform } from "esbuild";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, deleteUser, getAuth, signInAnonymously } from "firebase/auth";
import {
  addDoc, collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, setDoc, where,
} from "firebase/firestore";

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const dbHost = process.env.FIRESTORE_EMULATOR_HOST;
// Без эмулятора тест писал бы в рабочий проект — не запускаемся.
if (!authHost || !dbHost) {
  console.error("Запускайте через npm run test:emulator");
  process.exit(1);
}

const compiled = "test/.accountData.compiled.mjs";
const { code } = await transform(readFileSync("src/lib/accountData.ts", "utf8"), { loader: "ts", format: "esm" });
writeFileSync(compiled, code);
const { eraseAccountData } = await import("./.accountData.compiled.mjs").finally(() => rmSync(compiled));

function client(name) {
  const app = initializeApp({ apiKey: "fake", projectId: process.env.GCLOUD_PROJECT }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const db = getFirestore(app);
  const [host, port] = dbHost.split(":");
  connectFirestoreEmulator(db, host, Number(port));
  return { auth, db };
}

let fail = 0;
const ok = (name, cond) => { console.log(`${cond ? "  ok  " : "  FAIL"} ${name}`); if (!cond) fail++; };

const book = (uid, i) => ({
  title: `Книга ${i}`, language: "ru", pages: ["текст"], isCustom: true, ownerId: uid,
});

async function seed({ auth, db }) {
  const { user } = await signInAnonymously(auth);
  const uid = user.uid;
  await setDoc(doc(db, "users", uid), { parentPinHash: "x" });
  const p = await addDoc(collection(db, "users", uid, "profiles"), { name: "Аня" });
  await addDoc(collection(p, "sessions"), { words: 1 });
  await setDoc(doc(p, "achievements", "first"), { at: 1 });
  for (const c of ["rewards", "rewardRequests", "mathSolutions"]) {
    await addDoc(collection(db, "users", uid, c), { profileId: p.id });
  }
  await setDoc(doc(db, "leaderboard", p.id), { name: "Аня", coins: 5 });
  await addDoc(collection(db, "books"), book(uid, 0));
  return { user, uid, pid: p.id };
}

const a = client("a");
const b = client("b");
const A = await seed(a);
const B = await seed(b);
// Больше одного пакета: проверяем разбиение на порции.
await Promise.all(Array.from({ length: 450 }, (_, i) => addDoc(collection(a.db, "books"), book(A.uid, i))));
const match = await addDoc(collection(a.db, "matches"), {
  playerIds: [A.pid, B.pid],
  players: [
    { profileId: A.pid, name: "Аня", avatar: "🦊", team: "A" },
    { profileId: B.pid, name: "Боря", avatar: "🐻", team: "B" },
  ],
});

await eraseAccountData(a.db, A.uid);

console.log("\n── своё стёрто ──");
const user = doc(a.db, "users", A.uid);
ok("документ родителя", !(await getDoc(user)).exists());
for (const c of ["profiles", "rewards", "rewardRequests", "mathSolutions"]) {
  ok(c, (await getDocs(collection(user, c))).empty);
}
for (const c of ["sessions", "achievements"]) {
  ok(`profiles/*/${c}`, (await getDocs(collection(user, "profiles", A.pid, c))).empty);
}
ok("рейтинг", !(await getDoc(doc(a.db, "leaderboard", A.pid))).exists());
ok("книги (больше 400)", (await getDocs(query(collection(a.db, "books"), where("ownerId", "==", A.uid)))).empty);
const players = (await getDoc(match)).data().players;
ok("имя в матче убрано", players[0].name === "Игрок" && players[0].avatar !== "🦊");

console.log("\n── чужое цело ──");
ok("соперник в матче", players[1].name === "Боря");
ok("профиль", (await getDoc(doc(b.db, "users", B.uid, "profiles", B.pid))).exists());
ok("рейтинг", (await getDoc(doc(b.db, "leaderboard", B.pid))).exists());
ok("книги", !(await getDocs(query(collection(b.db, "books"), where("ownerId", "==", B.uid)))).empty);

console.log("\n── повтор и запись входа ──");
await eraseAccountData(a.db, A.uid).then(() => ok("повтор безопасен", true), (e) => ok(`повтор: ${e.code}`, false));
let foreign = "";
await eraseAccountData(a.db, B.uid).catch((e) => { foreign = e.code; });
ok("чужой аккаунт стереть нельзя", foreign === "permission-denied");
await deleteUser(A.user);
ok("вход удалён", a.auth.currentUser === null);

console.log(fail ? `\n${fail} упало` : "\nвсё прошло");
process.exit(fail ? 1 : 0);
