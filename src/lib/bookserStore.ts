import * as cloud from "firebase/firestore";
import { db as firebaseDb } from "./firebase";
import { LOCAL_DATA, LocalDataError, localRequest } from "./localData";

type Data = cloud.DocumentData;
type Part = { path: string };
type Collection = Part & { kind: "collection" };
type Document = Part & { kind: "document"; id: string };
type Filter = { kind: "filter"; field: string; value: unknown };
type Sort = { kind: "sort"; field: string; direction: "asc" | "desc" };
type Limit = { kind: "limit"; count: number };
type Constraint = Filter | Sort | Limit;
type Query = { kind: "query"; path: string; filters: Filter[]; sort?: Sort; limit?: number };
type Row = { path: string; data: Data | null; revision: number };
type Write = { kind: "set" | "update" | "delete"; path: string; data?: Data; merge?: boolean };

export const db: Part = { path: "" };

function child(parent: Part, parts: string[]) { return [parent.path, ...parts].filter(Boolean).join("/"); }
export function collection(parent: Part, ...parts: string[]): Collection { return { kind: "collection", path: child(parent, parts) }; }
export function doc(parent: Part, ...parts: string[]): Document {
  const path = child(parent, parts.length ? parts : [crypto.randomUUID()]);
  return { kind: "document", id: path.slice(path.lastIndexOf("/") + 1), path };
}
export function where(field: string, operator: "==", value: unknown): Filter {
  if (operator !== "==") throw new Error("Only equality filters are supported.");
  return { kind: "filter", field, value };
}
export function orderBy(field: string, direction: "asc" | "desc" = "asc"): Sort { return { kind: "sort", field, direction }; }
export function limit(count: number): Limit { return { kind: "limit", count }; }
export function query(ref: Collection, ...options: Constraint[]): Query {
  return { kind: "query", path: ref.path, filters: options.filter(opt => opt.kind === "filter"),
    sort: options.find(opt => opt.kind === "sort"), limit: options.find(opt => opt.kind === "limit")?.count };
}

class DocumentSnapshot {
  constructor(readonly row: Row) {}
  get id() { return this.ref.id; }
  get ref() { return doc(db, this.row.path); }
  exists() { return this.row.data !== null; }
  data() { return (this.row.data ?? undefined) as Data; }
  get(field: string): Data[string] { return field.split(".").reduce<Data[string]>((value, key) => value?.[key], this.data()); }
}
class CollectionSnapshot {
  readonly docs: DocumentSnapshot[];
  constructor(rows: Row[]) { this.docs = rows.map(row => new DocumentSnapshot(row)); }
  get empty() { return this.docs.length === 0; }
  get size() { return this.docs.length; }
}

const cloudDoc = (ref: Document) => cloud.doc(firebaseDb, ref.path);
function cloudQuery(ref: Collection | Query) {
  const source = cloud.collection(firebaseDb, ref.path);
  if (ref.kind === "collection") return source;
  const options: cloud.QueryConstraint[] = ref.filters.map(f => cloud.where(f.field, "==", f.value));
  if (ref.sort) options.push(cloud.orderBy(ref.sort.field, ref.sort.direction));
  if (ref.limit) options.push(cloud.limit(ref.limit));
  return cloud.query(source, ...options);
}
const cloudRow = (snap: cloud.DocumentSnapshot): Row => ({ path: snap.ref.path, data: snap.data() ?? null, revision: 0 });
const read = (ref: Document, signal?: AbortSignal) => localRequest<Row>("store", { kind: "read", path: ref.path }, signal);
const list = (ref: Collection | Query, signal?: AbortSignal) =>
  localRequest<Row[]>("store", { kind: "query", query: ref }, signal);
const commit = (writes: Write[], reads: Pick<Row, "path" | "revision">[] = []) => localRequest("store", { kind: "commit", writes, reads });

export async function getDoc(ref: Document) {
  return new DocumentSnapshot(LOCAL_DATA ? await read(ref) : cloudRow(await cloud.getDoc(cloudDoc(ref))));
}
export async function getDocs(ref: Collection | Query) {
  return new CollectionSnapshot(LOCAL_DATA ? await list(ref) : (await cloud.getDocs(cloudQuery(ref))).docs.map(cloudRow));
}
export async function setDoc(ref: Document, data: Data, options?: { merge: boolean }) {
  if (LOCAL_DATA) { await commit([{ kind: "set", path: ref.path, data, merge: options?.merge }]); return; }
  if (options) await cloud.setDoc(cloudDoc(ref), data, options);
  else await cloud.setDoc(cloudDoc(ref), data);
}
export async function updateDoc(ref: Document, data: Data) {
  if (LOCAL_DATA) { await commit([{ kind: "update", path: ref.path, data }]); return; }
  await cloud.updateDoc(cloudDoc(ref), data);
}
export async function deleteDoc(ref: Document) {
  if (LOCAL_DATA) { await commit([{ kind: "delete", path: ref.path }]); return; }
  await cloud.deleteDoc(cloudDoc(ref));
}
export async function addDoc(ref: Collection, data: Data) {
  const entry = doc(ref);
  await setDoc(entry, data);
  return entry;
}

export function increment(amount: number) {
  return LOCAL_DATA ? { __bookserTransform: "increment", amount } : cloud.increment(amount);
}
export function serverTimestamp() {
  return LOCAL_DATA ? { __bookserTransform: "timestamp" } : cloud.serverTimestamp();
}

type PendingWrites = {
  set(ref: Document, data: Data, options?: { merge: boolean }): void;
  update(ref: Document, data: Data): void;
  delete(ref: Document): void;
};
interface Transaction extends PendingWrites { get(ref: Document): Promise<DocumentSnapshot> }

function pending(writes: Write[]): PendingWrites {
  return {
    set: (ref, data, options) => { writes.push({ kind: "set", path: ref.path, data, merge: options?.merge }); },
    update: (ref, data) => { writes.push({ kind: "update", path: ref.path, data }); },
    delete: ref => { writes.push({ kind: "delete", path: ref.path }); },
  };
}

function wrapCloud(writer: {
  set(ref: cloud.DocumentReference, data: Data, options?: cloud.SetOptions): unknown;
  update(ref: cloud.DocumentReference, data: Data): unknown;
  delete(ref: cloud.DocumentReference): unknown;
}): PendingWrites {
  return {
    set: (ref, data, options) => {
      if (options) writer.set(cloudDoc(ref), data, options);
      else writer.set(cloudDoc(ref), data);
    },
    update: (ref, data) => { writer.update(cloudDoc(ref), data); },
    delete: ref => { writer.delete(cloudDoc(ref)); },
  };
}

export function writeBatch(_db: Part) {
  if (!LOCAL_DATA) {
    const batch = cloud.writeBatch(firebaseDb);
    return { ...wrapCloud(batch), commit: () => batch.commit() };
  }
  const writes: Write[] = [];
  return { ...pending(writes), commit: () => commit(writes) };
}

export async function runTransaction<T>(_db: Part, work: (tx: Transaction) => Promise<T>): Promise<T> {
  if (!LOCAL_DATA) return cloud.runTransaction(firebaseDb, tx => work({
    ...wrapCloud(tx), get: async ref => new DocumentSnapshot(cloudRow(await tx.get(cloudDoc(ref)))),
  }));
  for (let attempt = 0; ; attempt++) {
    const expected = new Map<string, Promise<Row>>();
    const writes: Write[] = [];
    const result = await work({ ...pending(writes), get: async ref => {
      if (!expected.has(ref.path)) expected.set(ref.path, read(ref));
      return new DocumentSnapshot(await expected.get(ref.path)!);
    } });
    const rows = await Promise.all(expected.values());
    try {
      await commit(writes, rows.map(({ path, revision }) => ({ path, revision })));
      return result;
    } catch (error) {
      if (!(error instanceof LocalDataError) || error.status !== 409 || attempt >= 4) throw error;
      await new Promise(resolve => window.setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}

export function onSnapshot(ref: Document, notify: (snapshot: DocumentSnapshot) => void, onError?: () => void): () => void;
export function onSnapshot(ref: Collection | Query, notify: (snapshot: CollectionSnapshot) => void, onError?: () => void): () => void;
export function onSnapshot(ref: Document | Collection | Query, notify: ((snap: DocumentSnapshot) => void) | ((snap: CollectionSnapshot) => void), onError?: () => void) {
  const notifyDoc = notify as (snap: DocumentSnapshot) => void;
  const notifyList = notify as (snap: CollectionSnapshot) => void;
  if (!LOCAL_DATA) {
    return ref.kind === "document" ? cloud.onSnapshot(cloudDoc(ref), snap => notifyDoc(new DocumentSnapshot(cloudRow(snap))), onError)
      : cloud.onSnapshot(cloudQuery(ref), snap => notifyList(new CollectionSnapshot(snap.docs.map(cloudRow))), onError);
  }
  const stop = new AbortController();
  let last: string | undefined;
  let timer: number | undefined;
  async function poll() {
    try {
      if (ref.kind === "document") {
        const row = await read(ref, stop.signal);
        const version = String(row.revision);
        if (!stop.signal.aborted && last !== version) { last = version; notifyDoc(new DocumentSnapshot(row)); }
      } else {
        const rows = await list(ref, stop.signal);
        const version = JSON.stringify(rows.map(row => [row.path, row.revision]));
        if (!stop.signal.aborted && last !== version) { last = version; notifyList(new CollectionSnapshot(rows)); }
      }
    } catch {
      if (stop.signal.aborted) return;
      last = undefined;
      onError?.();
    } finally {
      if (!stop.signal.aborted) timer = window.setTimeout(poll, document.hidden ? 12000 : 2500);
    }
  }
  void poll();
  return () => { stop.abort(); window.clearTimeout(timer); };
}
