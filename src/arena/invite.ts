import type { Language } from "@/lib/types";
import { db, doc, getDoc, onSnapshot, runTransaction } from "@/lib/bookserStore";
import { type Action, canJoin, checkRoom, InviteTooLate, MatchClosed, move, newRoom, type Room, type Seat } from "./match";

// The existing matches collection is NOT private. It must never get a code,
// family ID, name, text, audio, profile photo or readable score. A random
// one-match key travels between the parents, never in a link or local storage.
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const makeCode = () => encode(random(16));
export const tidyCode = (text: string) => text.replace(/\s/g, "");
export const validCode = (code: string) => /^[A-Za-z0-9_-]{21}[AQgw]$/.test(code);

type Box = { iv: string; payload: string };
export interface Channel {
  address: string;
  seal(room: Room): Promise<Box>;
  open(data: unknown, allowExpired?: boolean): Promise<Room>;
}

export async function invite(code: string): Promise<Channel> {
  if (!validCode(code)) throw new MatchClosed();
  const raw = decode(code);
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const address = "reading1_" + encode(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)));
  return {
    address,
    async seal(room) {
      const iv = random(12);
      const payload = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
        new TextEncoder().encode(JSON.stringify(checkRoom(room))));
      return { iv: encode(iv), payload: encode(new Uint8Array(payload)) };
    },
    async open(data, allowExpired = false) {
      try {
        const { iv, payload } = data as Box;
        if (typeof payload !== "string" || payload.length > 1600 || typeof iv !== "string" || iv.length !== 16) throw new MatchClosed();
        const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv) }, key, decode(payload));
        const room: Room = JSON.parse(new TextDecoder().decode(bytes));
        return checkRoom(room, allowExpired ? Math.min(Date.now(), room.until - 1) : Date.now());
      } catch { throw new MatchClosed(); }
    },
  };
}

export type Ticket = { channel: Channel; id: string; seat: Seat; code: string };
export async function connect(lang: Language, supplied?: string) {
  const code = supplied ?? makeCode();
  const ticket: Ticket = { channel: await invite(code), id: crypto.randomUUID(), seat: supplied ? 1 : 0, code };
  let room: Room | null;
  try {
    room = supplied ? await send(ticket, { type: "join" }) : await create(ticket, lang);
  } catch (error) {
    if (error instanceof MatchClosed) throw error;
    // A lost response may hide a successful commit. Resume only our own seat.
    const saved = await getDoc(ref(ticket));
    if (!saved.exists()) throw error;
    room = await ticket.channel.open(saved.data());
    if (room.seats[ticket.seat] !== ticket.id) throw error;
  }
  if (!room) throw new MatchClosed();
  // A delayed acknowledgement or resumed tab may outlive the room. Never
  // hand an expired session to the reader, even after a successful commit.
  if (room.until <= Date.now()) {
    void send(ticket, { type: "leave" }).catch(() => {});
    throw new MatchClosed();
  }
  return { ticket, room };
}

const ref = (ticket: Ticket) => doc(db, "matches", ticket.channel.address);

async function create(ticket: Ticket, lang: Language) {
  const room = newRoom(lang, ticket.id);
  const box = await ticket.channel.seal(room);
  await runTransaction(db, async tx => {
    if ((await tx.get(ref(ticket))).exists()) throw new MatchClosed();
    tx.set(ref(ticket), box);
  });
  return room;
}
export function send(ticket: Ticket, action: Action) {
  return runTransaction(db, async tx => {
    const snapshot = await tx.get(ref(ticket));
    const room = await ticket.channel.open(snapshot.data(), action.type === "leave");
    if (action.type === "leave" && room.until <= Date.now() && room.seats[ticket.seat] === ticket.id) {
      tx.delete(ref(ticket));
      return null;
    }
    const next = move(room, ticket.seat, ticket.id, action);
    if (!next) tx.delete(ref(ticket));
    else if (next !== room) {
      const box = await ticket.channel.seal(next);
      if (action.type === "join" && !canJoin(next.until)) throw new InviteTooLate();
      tx.set(ref(ticket), box);
    }
    return next;
  });
}

export function watch(ticket: Ticket, update: (room: Room) => void, failure: (closed: boolean) => void) {
  let serial = 0;
  const stop = onSnapshot(ref(ticket), snapshot => {
    const n = ++serial;
    void ticket.channel.open(snapshot.data()).then(room => {
      if (n !== serial) return;
      if (room.seats[ticket.seat] !== ticket.id) failure(true);
      else update(room);
    }, () => { if (n === serial) failure(true); });
  }, () => failure(false));
  return () => { serial++; stop(); };
}
