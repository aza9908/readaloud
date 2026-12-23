import { useCallback, useEffect, useRef, useState } from "react";
import { localRequest, LocalDataError } from "./localData";
import type { Language } from "./types";

export type Result = { seat: number; wpm: number | null; correct: number | null };
export type Match = {
  id: string; language: Language; state: "live" | "ended"; startsAt: number; endsAt: number; startedAt?: number;
  title: string; text: string; wordCount: number; results: Result[];
  questions?: { text: string; options: string[] }[];
};
export type Room = {
  id: string; number: number; match: Match | null;
  seats: { seat: number; requestId?:string; status: "empty" | "invited" | "pending" | "approved" }[];
};
export type Code = { classId:string; seat: number; code: string; expiresAt: number };
export type Teacher = {
  now: number; plan: "class" | "school" | null; expiresAt: number | null;
  maxClasses: number; classes: Room[]; codes?: Code[];
};
export type Student = {
  now: number; status: "none" | "pending" | "approved"; seat?: number; number?: number;
  expiresAt?: number; match?: Match | null;
};
export type TeacherAction =
  | { action: "teacher" }
  | { action: "create"; size: number }
  | { action: "approve"; classId: string; seat: number; requestId: string }
  | { action: "delete"; classId: string }
  | { action: "issue" | "revoke"; classId: string; seat: number }
  | { action: "start"; classId: string; language: Language }
  | { action: "end"; classId: string; matchId: string };
export type StudentAction =
  | { action: "student" | "leave" }
  | { action: "join"; code: string }
  | { action: "begin" | "read"; matchId: string }
  | { action: "answer"; matchId: string; answers: number[] };

// Only one operation per page. Polls yield to mutations and never overwrite a
// newer approval, revocation or saved answer. Never replay a mutation on timeout.
export function useClassroom<T extends Teacher | Student, A extends TeacherAction | StudentAction>(
  query: A, profileId?: string,
) {
  const [snapshot, set] = useState<{ data:T; offset:number }>();
  const [busy, setBusy] = useState(false);
  const [problem, error] = useState("");
  const [offline, network] = useState(false);
  const current = useRef<{ controller:AbortController; poll:boolean }>();
  const send = useCallback(async (body: A, poll = false) => {
    if (current.current && (poll || !current.current.poll)) return;
    current.current?.controller.abort();
    const controller = new AbortController();
    current.current = {controller, poll};
    if (!poll) { setBusy(true); error(""); }
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const data = await localRequest<T>("classroom", profileId === undefined ? body : { ...body, profileId }, controller.signal);
      if (current.current?.controller !== controller) return;
      set({ data, offset: data.now - Date.now() });
      network(false);
      if (poll) error(prev => ["network", "permission-denied", "plan-required", "unauthenticated"].includes(prev) ? "" : prev);
      return data;
    } catch (e) {
      if (current.current?.controller !== controller) return;
      const key = e instanceof LocalDataError ? e.code : "network";
      if (key === "permission-denied" || key === "plan-required" || key === "unauthenticated") set(undefined);
      if (!poll || key === "permission-denied") error(key);
      if (poll || key === "network") network(true);
    } finally {
      window.clearTimeout(timeout);
      if (current.current?.controller === controller) {
        current.current = undefined;
        if (!poll) setBusy(false);
      }
    }
  }, [profileId]);
  useEffect(() => {
    const poll = () => { if (!document.hidden) void send(query, true); };
    poll();
    const timer = window.setInterval(poll, 3500);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
      current.current?.controller.abort();
      current.current = undefined;
    };
  }, [send, query]);
  const [clock, tick] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  return { data:snapshot?.data, now: Math.max(snapshot?.data.now ?? 0, clock + (snapshot?.offset ?? 0)),
    send, busy, problem, offline, retry: () => void send(query) };
}
