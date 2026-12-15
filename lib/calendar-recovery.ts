import Dexie from "dexie";
import {
  parseHistory,
  historyRequest,
  sourceOf,
  references,
  plainTitle,
  clock,
  type HistoryRequest,
} from "./calendar-history";
import {
  type CalendarMemory,
  calendarTags,
  calendarDate,
  type MemoryCalendarState,
  type Scope,
} from "./memory-calendar";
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
  pasted?: boolean;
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
): CalendarDraft {
  const prompt = log.messages?.[0]?.content ?? "";
  // An unverified source must never create a link. Keep the reply for manual review.
  if (!name || !prompt.startsWith("只整理用户与" + name + "共同经历"))
    throw Error("请选择当前角色的整理记录。");
  const base: CalendarDraft = {
    id: log.id,
    scope,
    at: Date.parse(log.timestamp),
    raw: log.rawResponse.replace(clipped, ""),
    truncated: clipped.test(log.rawResponse),
    legacy: true,
    rows: [],
    prior: [],
  };
  if (!history.length) return base;
  try {
    const links = matchLog(prompt, history, state, name);
    return links ? { ...base, ...links } : base;
  } catch {
    // Legacy prompt layouts can be incomplete or obsolete.
    return base;
  }
}

function matchLog(prompt: string, history: NativeTimelineEntry[], state: MemoryCalendarState, name: string) {
  const prefix = prompt.replace(clipped, "");
  const size = Number(prompt.match(clipped)?.[1] ?? prompt.length);
  const count = Number(prefix.match(/"last":(\d+)\}。ids用记录编号/)?.[1]);
  const schema = prefix.match(/标签\[id,名称,规则\](\[.*?\])。可选标签组/)?.[1];
  const legacy = prefix.includes("分组从1编号[来源,场次,日期,标签组号]");
  const header = prefix.split(legacy ? "分组从1编号[来源,场次,日期,标签组号]" : "分组从1编号[来源,场次,标签组号]")[1] ?? "";
  const groups = [...header.split("\n")[0].matchAll(/\["([a-z]+)",\d+,(?:"(\d{4}-\d{2}-\d{2})",)?(\d+)\]/g)];
  if (!count || !groups.length || !schema) return;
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
  const lines = header.split("记录[编号,分组号,时间,作者,正文]\n")[1]?.split("\n");
  const first = legacy ? groups[0][2] : lines?.[0],
    block = protectedSources(state);
  if (!first || calendarDate(first) !== first) return;
  const rows = history
    .filter(
      (e) =>
        !block.has(e.id) &&
        !block.has("story:" + e.id) &&
        e.content.trim() &&
        calendarDate(e.timestamp) >= first,
    )
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const sources = new Set(groups.map((g) => g[1]));
  const filters = sources.size === 1 ? ["", groups[0][1]] : [""];
  for (const source of filters)
    for (const omit of [true, false]) {
      const tags = (e: NativeTimelineEntry) =>
        selected.filter((t) => t.sources.includes(sourceOf(e)) && (!omit || !skip.get(t.id)?.has(e.id)));
      const candidates = rows
        .filter((e) => (!source || source === sourceOf(e)) && tags(e).length)
        .slice(0, count);
      if (candidates.length !== count) continue;
      const variants = [candidates];
      if (candidates.some((e) => e.preCorrectionContent)) variants.push(candidates.map(originalEntry));
      for (const variant of variants) {
        const req = historyRequest(variant, selected, tags, state, name, legacy);
        if (req.content.length !== size || !req.content.startsWith(prefix)) continue;
        return { rows: req.rows, prior: req.prior };
      }
    }
  // Numbering may have shifted after new messages, nickname fixes or edits.
  // Use only complete lines and unambiguous, exact matches in the current scope.
  const allowed = prefix.match(/。可选标签组（从0编号）(\[.*\])\n/)?.[1];
  if (!lines || !allowed) return;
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
  let position = 0, day = first;
  for (const line of lines) {
    if (!legacy && /^\d{4}-\d{2}-\d{2}$/.test(line)) {
      if (calendarDate(line) !== line) break;
      day = line;
      continue;
    }
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      break;
    }
    position++;
    if (
      !Array.isArray(data) ||
      data.length !== 5 ||
      data[0] !== position ||
      data[0] > count ||
      !Number.isInteger(data[1])
    )
      break;
    const [index, group, time, author, text] = data;
    const g = groups[group - 1];
    if (!g) continue;
    const row = matches.get(signature(g[1], legacy ? g[2] : day, time, author, text));
    if (!row || used.has(row.id)) continue;
    const set = Number(g[3]);
    const tags = row.tags.filter((t) => sets[set]?.includes(t));
    if (!tags.length) continue;
    used.add(row.id);
    verified.push({ ...row, index, tags });
  }
  return { originalCount: count, rows: verified, prior: [] };
}

// Recheck the saved links against today's sources before accepting a replay.
export function changedSources(
  draft: CalendarDraft,
  history: NativeTimelineEntry[],
  state: MemoryCalendarState,
) {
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

// Manual recovery is deliberately separate from the automatic scan. Only the
// ordinary validator can attach a timeline entry or update an existing record.
export function recoveryKey(item: Pick<CalendarMemory, "date" | "title" | "summary">) {
  // Two different events can share a title and a day. Keep summaries distinct.
  const normalize = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  return JSON.stringify([item.date, normalize(item.title), normalize(item.summary ?? "")]);
}
function plainRecord(value: unknown, labels: Map<string, string>): CalendarMemory | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const v = value as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  const date = text(v.date ?? v["日期"]).replace(
    /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/,
    (_, y, m, d) => y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"),
  );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || calendarDate(date) !== date) return;
  const title = text(v.title ?? v["标题"]),
    summary = text(v.summary ?? v["摘要"] ?? v["概述"]);
  if (!title || title.length > 500 || summary.length > 2000) return;
  const values = v.tags ?? v["标签"] ?? v.tag;
  const tags = [
    ...new Set(
      (Array.isArray(values) ? values : text(values).split(/[,，、]/))
        .map((t) => labels.get(text(t)))
        .filter((x): x is string => !!x),
    ),
  ];
  // An unlinked copy cannot schedule a reminder, cancel or reschedule another event.
  const status = text(v.status);
  const note =
    status === "planned"
      ? "原约定，未设置提醒"
      : status === "cancelled"
        ? "已取消"
        : status === "rescheduled"
          ? "改期记录，未更改原约定"
          : "";
  const safeTags = tags.filter(
    (tag) => !(tag === "about" && /经期|月经|生理期/.test(title + summary)) && !(tag === "plan" && note),
  );
  const description = note ? "【" + note + "】" + summary : summary;
  return {
    id: "recovered:" + recoveryKey({ date, title, summary: description }),
    source: "manual",
    edited: true,
    date,
    title,
    summary: description,
    tags: safeTags.length ? safeTags : ["event"],
    status: status === "done" ? "done" : "record",
  };
}

// Accept copied model text and common provider response envelopes. Never
// interpret the prompt, role instructions or an unfinished event as a record.
function replyText(raw: string) {
  const clean = raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, "");
  try {
    const v = JSON.parse(clean);
    if (Array.isArray(v) || Array.isArray(v?.events)) return clean;
    if (Array.isArray(v?.["事件"])) return JSON.stringify(v["事件"]);
    if (v?.date || v?.["日期"] || v?.title || v?.["标题"]) return JSON.stringify([v]);
    const parts = v?.candidates?.[0]?.content?.parts ?? v?.content;
    const body =
      v?.choices?.[0]?.message?.content ??
      v?.output_text ??
      (Array.isArray(parts)
        ? parts
            .filter((p) => !p?.thought && typeof p?.text === "string")
            .map((p) => p.text)
            .join("")
        : null);
    if (typeof body === "string") return body;
  } catch {
    /* The strict parser can still extract fully closed events. */
  }
  return clean;
}

export function recoveryPreview(
  draft: CalendarDraft,
  raw: string,
  state: MemoryCalendarState,
  onlyContent = false,
) {
  const tags = calendarTags(state);
  const labels = new Map<string, string>();
  for (const t of tags) {
    labels.set(t.name, t.id);
    labels.set(t.id, t.id);
  }
  const report = parseHistory(draft, replyText(raw));
  const entries = new Map<string, CalendarMemory>();
  const existing = new Set(state.records.map(recoveryKey));
  const restored = new Set(state.records.map((r) => r.id));
  const hidden = new Set(state.hidden);
  let duplicates = 0,
    skipped = 0;
  function add(item?: CalendarMemory) {
    if (!item) {
      skipped++;
      return;
    }
    const k = recoveryKey(item);
    if (entries.has(k) || existing.has(k) || hidden.has(item.id) || hidden.has("recovered:" + k) ||
        restored.has("recovered:" + k)) {
      duplicates++;
      return;
    }
    entries.set(k, item);
  }
  for (const item of report.events) {
    // A manual import only appends. Never replace an older entry based on
    // an update directive from a log, or link text pasted from a different run.
    const matched =
      !onlyContent &&
      !draft.pasted &&
      raw === draft.raw &&
      !draft.prior.some((x) => x.id === item.id) &&
      item.tags.every((id) => tags.some((t) => t.id === id && t.sources.includes(item.source)));
    add(matched ? item : plainRecord(item, labels));
  }
  const suggestions = new Map<string, string>();
  const numbered = new Map(draft.rows.map(r => [r.index, r]));
  for (const value of report.rejected) {
    const item = plainRecord(value, labels);
    add(item);
    if (!item || draft.pasted || raw !== draft.raw) continue;
    const v = value as Record<string, unknown>;
    if (v.status !== "record" || item.tags.includes("plan") || !Array.isArray(v.ids) || !v.ids.length) continue;
    const rows = v.ids.map(id => numbered.get(Number(id)));
    const date = rows[0]?.date;
    if (!date || date === item.date || !rows.every(r => r?.date === date)) continue;
    // A date suggestion may be shown only if the corrected item passes all
    // ordinary source, tag, session, and quote validation. It remains optional.
    const sample = { ...v, date, title: item.title };
    const verified = parseHistory({ rows: rows.filter((r): r is NonNullable<typeof r> => !!r), prior: draft.prior },
      JSON.stringify({ events: [sample], last: rows.length }));
    if (verified.events.length) suggestions.set(item.id, date);
  }
  const events = [...entries.values()];
  const independent = events.filter((e) => e.source === "manual").length;
  return {
    events,
    independent,
    suggestions,
    duplicates,
    skipped,
    cut: report.incomplete.length > 0 && raw.trim().length > 0 && !/([}\]]|\x60{3})$/.test(raw.trim()),
  };
}

export function independentEvents(state: MemoryCalendarState) {
  const hidden = new Set(state.hidden);
  return state.records.filter(e => e.id.startsWith("recovered:") && e.source === "manual" &&
    !references(e).length && !hidden.has(e.id));
}

export type DateEvidence = { date: string; quote: string };

// Dates from conversations are review hints, never authorization to rewrite a memory.
// Only search the current character, identity and account's timeline supplied by the caller.
export function recoveryDates(
  records: CalendarMemory[],
  replies: string[],
  history: NativeTimelineEntry[],
  state: MemoryCalendarState,
) {
  const hints = new Map<string, DateEvidence>();
  const wanted = new Set(records.filter(e => e.status === "record" && !e.tags.includes("plan") &&
    !e.anniversary && e.id === "recovered:" + recoveryKey(e)).map(e => e.id));
  if (!wanted.size || !history.length) return hints;
  const hidden = new Set(state.hidden);
  const normalize = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");
  const sources = history.filter(e => !hidden.has(e.id) && !hidden.has("story:" + e.id))
    .map(e => ({ date: calendarDate(e.timestamp), text: normalize(sourceText(e)) }))
    .filter(e => e.date && e.text);
  const tags = new Map<string, string>();
  for (const t of calendarTags(state)) {
    tags.set(t.id, t.id);
    tags.set(t.name, t.id);
  }
  const quotes = new Map<string, Set<string>>();
  for (const raw of new Set(replies)) {
    // With no numbered rows, the parser returns the original events, including
    // fully closed items from truncated replies. Do not trust old numbers here.
    for (const value of parseHistory({ rows: [], prior: [] }, replyText(raw)).rejected) {
      const item = plainRecord(value, tags);
      if (!item || !wanted.has(item.id)) continue;
      const v = value as Record<string, unknown>;
      if ((v.status && v.status !== "record") || v.update != null || item.tags.includes("plan")) continue;
      if (typeof v.quote !== "string" || normalize(v.quote).length < 6) continue;
      const list = quotes.get(item.id) ?? new Set<string>();
      list.add(v.quote.trim());
      quotes.set(item.id, list);
    }
  }
  for (const [id, list] of quotes) {
    if (list.size !== 1) continue;
    const quote = [...list][0], exact = normalize(quote);
    const matches = sources.filter(e => e.text.includes(exact));
    if (matches.length === 1) hints.set(id, { quote, date: matches[0].date });
  }
  return hints;
}

export function applyRecoveryDates(
  state: MemoryCalendarState,
  before: CalendarMemory[],
  edits: Map<string, string>,
) {
  const available = new Map(independentEvents(state).map(e => [e.id, e]));
  const snapshots = new Map(before.map(e => [e.id, e]));
  const updates: { event: CalendarMemory; date: string }[] = [];
  for (const [id, date] of edits) {
    const event = available.get(id);
    if (!event || JSON.stringify(event) !== JSON.stringify(snapshots.get(id)))
      throw Error("记录已变化，请重新核对。未保存。");
    if (!date || calendarDate(date) !== date) throw Error("请填写有效日期。");
    if (date !== event.date) updates.push({ event, date });
  }
  const known = new Set(state.records.filter(e => !edits.has(e.id) || edits.get(e.id) === e.date).map(recoveryKey));
  for (const { event, date } of updates) {
    const key = recoveryKey({ ...event, date });
    if (known.has(key)) throw Error("「" + event.title + "」在目标日期已有相同记录，请取消勾选后再保存。");
    known.add(key);
  }
  for (const { event, date } of updates) event.date = date;
  return updates.length;
}
