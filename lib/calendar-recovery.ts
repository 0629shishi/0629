import Dexie from "dexie";
import { historyRequest, sourceOf, references, plainTitle, clock, type HistoryRequest } from "./calendar-history";
import { calendarTags, calendarDate, type MemoryCalendarState, type Scope } from "./memory-calendar";
import type { NativeTimelineEntry } from "./short-term-assembler";
import type { DebugInfo } from "./api-log-store";

export type CalendarDraft = {
  id: string;
  scope: string;
  at: number;
  raw: string;
  truncated: boolean;
  rows: HistoryRequest["rows"];
  prior: HistoryRequest["prior"];
  legacy?: boolean;
  originalCount?: number;
};
export function draftScope(s: Scope, account?: string | null) {
  return JSON.stringify([s.characterId, s.identityId ?? null, account ?? null]);
}
// Keep replies off the shared API log ring and out of normal KV exports.
const db = new Dexie("AiPhoneCalendarDrafts");
db.version(1).stores({ drafts: "id,scope" });
const drafts = db.table<CalendarDraft, string>("drafts");
export const listDrafts = (scope: string) =>
  drafts
    .where("scope")
    .equals(scope)
    .sortBy("at")
    .then((items) => items.reverse());
export const deleteDraft = (id: string) => drafts.delete(id);
export async function storeDraft(draft: CalendarDraft) {
  await db.transaction("rw", drafts, async () => {
    await drafts.put(draft);
    const old = (await listDrafts(draft.scope)).slice(3);
    if (old.length) await drafts.bulkDelete(old.map((x) => x.id));
  });
}

export function inScope(e: NativeTimelineEntry, s: Scope, account: string | null) {
  if (e.sourceApp === "chat" && (e.chatAccountId ?? null) !== account) return false;
  if (e.sourceApp === "facing" || (e.sourceApp === "story" && e.facingIdentityId))
    return (e.facingIdentityId ?? null) === (s.identityId ?? null);
  return true;
}

export function protectedSources(state: MemoryCalendarState) {
  return new Set([
    ...state.hidden,
    ...state.records.filter((r) => r.edited || state.hidden.includes(r.id)).flatMap(references),
  ]);
}

export function sourceText(e: NativeTimelineEntry) {
  return e.sourceApp === "story"
    ? plainTitle(e.content)
    : e.sourceApp === "chat"
      ? e.content.replace(/^\s*\[(?:私聊|群聊)[^\]]*\]\s*/, "")
      : e.content;
}

function originalEntry(e: NativeTimelineEntry) {
  return e.preCorrectionContent ? { ...e, content: e.preCorrectionContent } : e;
}

// Previously stored logs contain only a prefix of the input and response.
// Rebuild numbering from the original rules, date and order. Never infer links
// just from a similar event title. User review is required even on a prefix match.
const clipped = /\n…\[日志截断：原文共 (\d+) 字符\]$/;
export function legacyDraft(
  log: DebugInfo,
  name: string,
  scope: string,
  history: NativeTimelineEntry[],
  state: MemoryCalendarState,
  fullPrompt = "",
): CalendarDraft {
  const prompt = log.messages[0]?.content ?? "";
  let prefix = prompt.replace(clipped, "");
  const size = Number(prompt.match(clipped)?.[1] ?? prompt.length);
  if (fullPrompt.trim()) {
    const incoming = fullPrompt.replace(/\r\n/g, "\n").trim();
    if (!incoming.startsWith(prefix) || incoming.length !== size)
      throw Error("完整请求与这条日志的开头或长度不符，请选择同一次请求。未写入。");
    prefix = incoming;
  }
  const count = Number(prefix.match(/"last":(\d+)\}。ids用记录编号/)?.[1]);
  const schema = prefix.match(/标签\[id,名称,规则\](\[.*?\])。可选标签组/)?.[1];
  const header = prefix.split("分组从1编号[来源,场次,日期,标签组号]")[1] ?? "";
  const groups = [...header.matchAll(/\["([a-z]+)",\d+,"(\d{4}-\d{2}-\d{2})",\d+\]/g)];
  const mismatch = () =>
    new Error(
      "旧日志可核对的原文不足。可能是日志截断、来源记录或标签已变。可补充同一次完整请求。没有写入或调用 API。",
    );
  if (!count || !groups.length || !schema || !prefix.startsWith("只整理用户与" + name + "共同经历"))
    throw mismatch();
  const ids: string[] = JSON.parse(schema).map((r: string[]) => r[0]);
  const selected = calendarTags(state).filter((t) => ids.includes(t.id));
  const skip = new Map(
    selected.map((t) => [
      t.id,
      new Set(
        ["", ...t.sources].flatMap(
          (source) => state.scans[JSON.stringify([t.id, t.rule, t.name, t.sources, source])] ?? [],
        ),
      ),
    ]),
  );
  const first = groups[0][2],
    block = protectedSources(state);
  const rows = history
    .filter(
      (e) =>
        !block.has(e.id) && !block.has("story:" + e.id) && e.content.trim() && calendarDate(e.timestamp) >= first,
    )
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const sources = new Set(groups.map((g) => g[1]));
  const filters = sources.size === 1 ? ["", groups[0][1]] : [""];
  for (const source of filters)
    for (const omit of [true, false]) {
      const tags = (e: NativeTimelineEntry) =>
        selected.filter((t) => t.sources.includes(sourceOf(e)) && (!omit || !skip.get(t.id)?.has(e.id)));
      const candidates = rows.filter((e) => (!source || source === sourceOf(e)) && tags(e).length).slice(0, count);
      if (candidates.length !== count) continue;
      const variants = [candidates];
      if (candidates.some((e) => e.preCorrectionContent)) variants.push(candidates.map(originalEntry));
      for (const variant of variants) {
        const req = historyRequest(variant, selected, tags, state, name);
        if (req.content.length !== size || !req.content.startsWith(prefix)) continue;
        return {
          id: log.id,
          scope,
          at: Date.parse(log.timestamp),
          rows: req.rows,
          prior: req.prior,
          raw: log.rawResponse.replace(clipped, ""),
          truncated: clipped.test(log.rawResponse),
          legacy: true,
        };
      }
    }
  // Numbering may have shifted after new messages, nickname fixes or edits.
  // Use only complete lines and unambiguous, exact matches in the current scope.
  const lines = header.split("记录[编号,分组号,时间,作者,正文]\n")[1]?.split("\n");
  const allowed = prefix.match(/。可选标签组（从0编号）(\[.*\])\n/)?.[1];
  if (!lines || !allowed) throw mismatch();
  const sets: string[][] = JSON.parse(allowed);
  const pool = historyRequest(
    rows,
    selected,
    (e) => selected.filter((t) => t.sources.includes(sourceOf(e))),
    state,
    name,
  ).rows;
  type Row = HistoryRequest["rows"][number];
  const matches = new Map<string, Row | null>();
  const signature = (source: string, date: string, time: string, author: string, text: string) =>
    JSON.stringify([source, date, time, author, text]);
  pool.forEach((row, i) => {
    const who = row.author === "character" ? "角" : row.author === "user" ? "我" : row.author;
    for (const text of new Set([row.text, sourceText(originalEntry(rows[i]))])) {
      const k = signature(row.source, row.date, row.time, who, text);
      matches.set(k, matches.has(k) ? null : { ...row, text });
    }
  });
  const verified: Row[] = [];
  const used = new Set<string>();
  for (const [position, line] of lines.entries()) {
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      break;
    }
    if (
      !Array.isArray(data) ||
      data.length !== 5 ||
      data[0] !== position + 1 ||
      data[0] > count ||
      !Number.isInteger(data[1])
    )
      break;
    const [index, group, time, author, text] = data;
    const g = groups[group - 1];
    if (!g) continue;
    const row = matches.get(signature(g[1], g[2], time, author, text));
    if (!row || used.has(row.id)) continue;
    const set = Number(g[0].match(/,(\d+)\]$/)?.[1]);
    const tags = row.tags.filter((t) => sets[set]?.includes(t));
    if (!tags.length) continue;
    used.add(row.id);
    verified.push({ ...row, index, tags });
  }
  if (!verified.length)
    throw new Error(
      "旧请求中能读到的 " +
        lines.length +
        " 行均无法在当前身份下唯一匹配。请核对原账号或补充完整请求。未写入，未调用 API。",
    );
  return {
    id: log.id,
    scope,
    at: Date.parse(log.timestamp),
    raw: log.rawResponse.replace(clipped, ""),
    truncated: clipped.test(log.rawResponse),
    legacy: true,
    originalCount: count,
    rows: verified,
    prior: [],
  };
}

// Recheck the saved links against today's sources before accepting a replay.
export function changedSources(draft: CalendarDraft, history: NativeTimelineEntry[], state: MemoryCalendarState) {
  const changed = protectedSources(state);
  const entries = new Map(history.map((e) => [JSON.stringify([sourceOf(e), e.id]), e]));
  for (const r of draft.rows) {
    const e = entries.get(JSON.stringify([r.source, r.id]));
    if (
      !e ||
      calendarDate(e.timestamp) !== r.date ||
      clock(e.timestamp) !== r.time ||
      (sourceText(e) !== r.text && sourceText(originalEntry(e)) !== r.text) ||
      (e.sourceApp === "story"
        ? (e.storySessionId ?? e.sessionId ?? e.id)
        : e.sourceDetail === "group"
          ? (e.groupSessionId ?? e.sessionId ?? e.id)
          : e.sessionId) !== r.sessionId ||
      changed.has("story:" + r.id)
    )
      changed.add(r.id);
  }
  return changed;
}
