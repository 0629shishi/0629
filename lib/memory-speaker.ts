import { kvGet, kvUpdatePersisted } from "./kv-db";
import { loadChatAltAccounts } from "./chat-alt-account-storage";
import type { NativeTimelineEntry } from "./short-term-assembler";

// The original message, chat owner and native memory stay untouched. Keys
// include the exact session and old label, so a later message never matches.
type Correction = {
  id: string;
  at: number;
  session: string;
  account: string | null;
  from: string;
  to: string;
  ids: string[];
};
const storeKey = (character: string) => "memory_speakers_v1:" + character;
function read(raw: string | null): Correction[] {
  if (!raw) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r?.ids) || typeof r.to !== "string"))
    throw Error("暂时无法读取修正记录");
  return rows;
}
export function corrections(character: string) {
  return read(kvGet(storeKey(character)));
}
export function accountKinds() {
  return new Map(loadChatAltAccounts().map((a) => [a.id, a.deletedAt ? "deleted" : "active"] as const));
}
const token = (id: string, account?: string | null) => JSON.stringify([id, account || null]);
export function speakerLookup(character: string) {
  const bySession = new Map<string, Map<string, { from: string; to: string }>>();
  try {
    const rules = corrections(character);
    if (rules.length) {
      const kinds = accountKinds();
      for (const rule of rules) {
        if (rule.account && kinds.get(rule.account) === "active") continue;
        const key = token(rule.session, rule.account);
        const map = bySession.get(key) ?? new Map();
        for (const id of rule.ids) map.set(id, rule);
        bySession.set(key, map);
      }
    }
  } catch {
    /* A broken preference must never prevent reading a timeline. */
  }
  return (session: string, account?: string) => {
    const names = bySession.get(token(session, account));
    return (id: string, old: string) => {
      const rule = names?.get(id);
      return rule && rule.from === old ? rule.to : old;
    };
  };
}
export type SpeakerGroup = {
  session: string;
  account: string | null;
  kind: string;
  from: string;
  entries: NativeTimelineEntry[];
};
export function speakerGroups(entries: NativeTimelineEntry[], to: string, start: string, end: string) {
  const kinds = accountKinds(),
    groups = new Map<string, SpeakerGroup>();
  for (const e of entries) {
    const session = e.groupSessionId ?? e.sessionId,
      account = e.chatAccountId || null,
      from = e.originalSpeaker;
    if (
      !session ||
      !from ||
      from === to ||
      e.preCorrectionContent ||
      e.sourceApp !== "chat" ||
      !["direct", "group"].includes(e.sourceDetail ?? "")
    )
      continue;
    if (account && kinds.get(account) === "active") continue;
    const time = Date.parse(e.timestamp);
    if (
      !Number.isFinite(time) ||
      (start && time < new Date(start + "T00:00:00").getTime()) ||
      (end && time > new Date(end + "T23:59:59.999").getTime())
    )
      continue;
    const key = JSON.stringify([session, account, from]);
    if (!groups.has(key))
      groups.set(key, {
        session,
        account,
        from,
        kind:
          (account ? (kinds.get(account) === "deleted" ? "已删除小号" : "账号未知") : "主号") +
          (e.groupSessionId ? " · 群聊 " + (e.groupName ?? "") : " · 私聊"),
        entries: [],
      });
    groups.get(key)!.entries.push(e);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    entries: g.entries.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)),
  }));
}
export async function saveSpeakers(character: string, group: SpeakerGroup, to: string) {
  if (!to.trim() || !group.entries.length || group.from === to) throw Error("没有要修正的记录");
  if (group.account && accountKinds().get(group.account) === "active") throw Error("使用中的小号不能修正");
  const ids = group.entries.map((e) => e.id),
    incoming = new Set(ids);
  if (
    group.entries.some(
      (e) =>
        e.originalSpeaker !== group.from ||
        (e.groupSessionId ?? e.sessionId) !== group.session ||
        (e.chatAccountId || null) !== group.account ||
        e.sourceApp !== "chat",
    )
  )
    throw Error("记录不一致，请重新核对");
  await kvUpdatePersisted(storeKey(character), (raw) => {
    const rules = read(raw);
    if (
      rules.some(
        (r) => r.session === group.session && r.account === group.account && r.ids.some((id) => incoming.has(id)),
      )
    )
      throw Error("记录已修正，请重新打开");
    rules.push({
      id: crypto.randomUUID(),
      at: Date.now(),
      session: group.session,
      account: group.account,
      from: group.from,
      to,
      ids,
    });
    return JSON.stringify(rules);
  });
}
export async function undoSpeakers(character: string, id: string) {
  await kvUpdatePersisted(storeKey(character), (raw) => JSON.stringify(read(raw).filter((r) => r.id !== id)));
}
