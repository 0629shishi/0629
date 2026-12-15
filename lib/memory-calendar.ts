import { estimateTokens } from "./token-counter";
import { loadMemoryConfig } from "./memory-storage";
import { formatIsoDate, getWeekDates, getWeekStartIso } from "./calendar-utils";
import { FACING_MAP_PREFIX, loadFacingAtlas, mapPlacePath } from "./facing-map-storage";
import { kvGet, kvKeysWithPrefix, kvUpdatePersisted, registerDynamicPrefix } from "./kv-db";
import { loadStoryMessages, loadStorySessions } from "./story-storage";
import type { NativeTimelineEntry } from "./short-term-assembler";

export const MEMORY_CALENDAR_PREFIX = "ai_phone_memory_calendar_v1:";
registerDynamicPrefix(MEMORY_CALENDAR_PREFIX);
export const MEMORY_CALENDAR_CHANGED = "memory-calendar-changed";
export const CALENDAR_SOURCES = { chat: "私聊", group: "群聊", story: "剧情", facing: "面对面", map: "地图", game: "游戏", moments: "朋友圈", manual: "手动" } as const;
export type CalendarSource = keyof typeof CALENDAR_SOURCES;
export const CALENDAR_TAGS = [
  { id: "chat", name: "聊天", icon: "💬" }, { id: "plan", name: "约定", icon: "📅" },
  { id: "event", name: "记录", icon: "📝" }, { id: "meet", name: "见面", icon: "👥" },
  { id: "trip", name: "出行", icon: "📍" }, { id: "about", name: "关于我", icon: "👤" },
  { id: "date", name: "约会", icon: "💗" }, { id: "intimate", name: "爱爱", icon: "♡" },
];
export const CALENDAR_ICONS = ["📝", "🎮", "🌙", "🍽", "🎬", "🎵", "📍", "📅", "💬", "👥", "👤", "♡"];

export type MemoryCalendarTag = {
  id: string; name: string; icon: string; color?: string; visible?: boolean; automatic: boolean; rule: string; sources: CalendarSource[];
};
export type CalendarMemory = {
  id: string; date: string; title: string; tags: string[]; source: CalendarSource; sourceId?: string;
  status: "record" | "planned" | "done" | "cancelled"; important?: boolean; edited?: boolean;
  // Keep provenance for matching, without folding the original timeline into this card.
  separate?: boolean;
  sourceIds?:string[]; summary?:string; startTime?:string; endTime?:string; endDate?:string; rescheduled?:boolean;
  first?: boolean; anniversary?: boolean; sessionId?: string;
  previousPlan?: { date: string; status: "planned" };
};
export type CalendarMode = "off" | "local" | "smart";
export type CalendarAppearance = { size: number; columns: number; rows: number; height: number };
export type MemoryCalendarState = {
  mode: CalendarMode; smartSources: CalendarSource[]; appearance: CalendarAppearance;
  proactiveRecall?: boolean;
  showFirst: boolean; showCycle: boolean;
  view: "month" | "week"; sources: CalendarSource[]; autoPlans: boolean;
  tags: MemoryCalendarTag[]; records: CalendarMemory[]; hidden: string[]; scans: Record<string, string[]>;
};
export type Scope = { characterId: string; identityId?: string | null };
const empty = (): MemoryCalendarState => ({
  mode: "local", smartSources: ["chat","story","facing"], showFirst: true, showCycle: false,
  appearance: { size: 5, columns: 3, rows: 2, height: 58 },
  view: "month", sources: Object.keys(CALENDAR_SOURCES) as CalendarSource[], autoPlans: true,
  tags: [], records: [], hidden: [], scans: {},
});
const key = ({ characterId, identityId }: Scope) => MEMORY_CALENDAR_PREFIX + JSON.stringify([characterId, identityId ?? null]);

function parse(raw: string | null) {
  try { return { ...empty(), ...JSON.parse(raw || "{}") } as MemoryCalendarState; }
  catch { return empty(); }
}

const defaultsKey = MEMORY_CALENDAR_PREFIX + "defaults";
export const globalCalendar = () => parse(kvGet(defaultsKey));
const inherits = (raw:string|null) => !raw || !/"mode"\s*:/.test(raw);
export const followsDefault = (scope:Scope) => inherits(kvGet(key(scope)));
export const loadMemoryCalendar = (scope: Scope) => {
  const raw = kvGet(key(scope)), local = parse(raw), base = globalCalendar();
  const merged = new Map(base.tags.map(t => [t.id, t]));
  for (const t of local.tags) merged.set(t.id, t);
  return { ...local, mode: inherits(raw) ? base.mode : local.mode, tags: [...merged.values()] };
};
export async function setCalendarMode(scope: Scope, mode: CalendarMode | "inherit", global = false) {
  await kvUpdatePersisted(global ? defaultsKey : key(scope), raw =>
    JSON.stringify({...parse(raw), mode: mode === "inherit" ? undefined : mode}));
  window.dispatchEvent(new Event(MEMORY_CALENDAR_CHANGED));
}
export async function setGlobalCalendarTag(tag: MemoryCalendarTag, remove = false) {
  await kvUpdatePersisted(defaultsKey, raw => {
    const data = parse(raw);
    data.tags = data.tags.filter(t=>t.id!==tag.id);
    if (!remove) data.tags.push(tag);
    return JSON.stringify(data);
  });
  window.dispatchEvent(new Event(MEMORY_CALENDAR_CHANGED));
}
export function calendarTags(state: MemoryCalendarState): MemoryCalendarTag[] {
  const colors = ["#509673","#577cd3","#a48c74","#dc9155","#389aa7","#986db7","#ce6284","#bd4959"];
  const rules: Record<string,string> = { meet:"实际见面", trip:"共同外出", date:"实际约会", intimate:"已发生的亲密互动", about:"明确的个人喜好、习惯、身份或工作", plan:"双方确认的约定" };
  const builtins = CALENDAR_TAGS.map((t,i): MemoryCalendarTag => ({
    ...t, color: colors[i], automatic:true, sources:Object.keys(CALENDAR_SOURCES) as CalendarSource[],
    rule:rules[t.id] || "",
  }));
  const map = new Map(builtins.map(t=>[t.id,t]));
  for(const t of state.tags) map.set(t.id,{...map.get(t.id),...t});
  return [...map.values()];
}
export const isSmart = (state:MemoryCalendarState, source:CalendarSource) =>
  state.mode === "smart" && state.smartSources.includes(source);


export async function updateMemoryCalendar(scope: Scope, change: (state: MemoryCalendarState) => void) {
  await kvUpdatePersisted(key(scope), raw => {
    const state = parse(raw);
    change(state);
    return JSON.stringify(inherits(raw) && state.mode === "local" ? {...state,mode:undefined} : state);
  });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MEMORY_CALENDAR_CHANGED));
}

export function calendarDate(value: string, fallback = "") {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + "T12:00:00");
    return !Number.isNaN(+date) && formatIsoDate(date) === value ? value : fallback;
  }
  const date = new Date(value);
  return Number.isNaN(+date) ? fallback : formatIsoDate(date);
}

export function addCalendarDays(date: string, days: number) {
  const next = new Date(date + "T12:00:00");
  next.setDate(next.getDate() + days);
  return formatIsoDate(next);
}

const record = (id: string, date: string, title: string, tags: string[], source: CalendarSource, sourceId?: string): CalendarMemory =>
  ({ id, date, title, tags, source, sourceId, status: "record" });

export function getCalendarRecords(scope: Scope, state: MemoryCalendarState, timeline: NativeTimelineEntry[]) {
  const items = new Map<string, CalendarMemory>();
  if(state.mode === "off") return state.records.filter(item=>!state.hidden.includes(item.id));
  const overrides = new Map(state.tags.map(tag=>[tag.id,tag]));
  const automatic = (item:CalendarMemory) => {
    item.tags = item.tags.filter(id => { const tag=overrides.get(id); return !tag || (tag.automatic && tag.sources.includes(item.source)); });
    if(item.tags.length) items.set(item.id,item);
  };
  timeline = timeline.filter(e=> e.sourceApp==="facing" ? (e.facingIdentityId??null)===(scope.identityId??null)
    : e.sourceApp!=="story" || !e.facingIdentityId || e.facingIdentityId===scope.identityId);
  const sourceIds = new Set(timeline.map(entry => entry.id));
  const trips = new Set<string>();
  const seenMeetings = new Map<string,string>();
  if (state.records.some(item => item.source === "story" && item.sourceId && !sourceIds.has(item.sourceId))) {
    for (const session of loadStorySessions()) {
      if (session.independentStory || !(session.participantIds ?? [session.characterId]).includes(scope.characterId)) continue;
      for (const message of loadStoryMessages(session.id)) sourceIds.add(message.id);
    }
  }
  for (const key of kvKeysWithPrefix(FACING_MAP_PREFIX)) {
    const atlas = loadFacingAtlas(key.slice(FACING_MAP_PREFIX.length));
    if (!atlas) continue;
    for (const visit of atlas.visits ?? []) {
      if (visit.secret || (visit.identityId ?? null) !== (scope.identityId ?? null) || !visit.characterIds.includes(scope.characterId)) continue;
      const date = calendarDate(visit.at);
      if (!date) continue;
      trips.add(visit.meetingId);
      sourceIds.add(visit.id + ":arrival");
      automatic({...record("trip:" + visit.id, date, "一起去了" + mapPlacePath(atlas, visit.placeId), ["event", "meet", "trip"], "map", visit.id + ":arrival"), sessionId:visit.meetingId});
    }
  }
  for (const entry of timeline.slice().sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp))) {
    if (!["chat","story","facing"].includes(entry.sourceApp)) continue;
    const date = calendarDate(entry.timestamp);
    if (!date) continue;
    if (entry.sourceApp === "chat" && (entry.sourceDetail === "direct" || entry.sourceDetail === "group") && entry.authorType === "user") {
      const group = entry.sourceDetail === "group";
      const id = (group ? "group:" : "chat:") + date;
      if(!items.has(id)) automatic(record(id, date, group ? "群聊互动" : "线上聊过", ["chat"], group ? "group":"chat"));
    } else if (entry.sourceApp === "facing" && !trips.has(entry.sessionId ?? "") && !entry.id.endsWith(":arrival")) {
      const key = entry.sessionId ?? entry.id;
      if (!seenMeetings.has(key)) seenMeetings.set(key,date);
      const id = "meeting:" + key + (seenMeetings.get(key) === date ? "" : ":" + date);
      if (!items.has(id)) automatic({...record(id, date, entry.content.slice(0, 140), ["event", "meet"], "facing", entry.id),sessionId:entry.sessionId});
    } else if (entry.sourceApp === "story" && entry.sourceDetail === "story") {
      automatic({...record("story:" + entry.id, date, entry.content.replace(/^\s*\[事件[^\]]*\]\s*/,"").slice(0, 160), ["event"], "story", entry.id),
        startTime:new Date(entry.timestamp).toTimeString().slice(0,5), sessionId:entry.storySessionId??entry.sessionId});
    }
  }
  const bySourceDate = new Map([...items.values()].filter(item => item.sourceId)
    .map(item => [JSON.stringify([item.sourceId, item.date]), item]));
  for (const event of state.records) {
    if (event.sourceId && !(event.sourceIds??[event.sourceId]).some(id=>sourceIds.has(id)) && event.status === "record") continue;
    if (event.separate || state.hidden.includes(event.id)) {
      items.set(event.id, event);
      continue;
    }
    for(const id of event.sourceIds??[]) items.delete("story:"+id);
    const source = bySourceDate.get(JSON.stringify([event.sourceId, event.date]));
    if (source && source.id !== event.id) items.delete(source.id);
    items.set(event.id, source ? { ...event, tags: [...new Set([...source.tags, ...event.tags])] } : event);
  }
  const hidden = new Set(state.hidden);
  return [...items.values()].filter(item => !hidden.has(item.id) && (!item.sourceId || !hidden.has(item.sourceId)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type CalendarReply = {
  tag?: string; text?: string; date?: string; evidence?: string; sourceId?: string;
  id?: string; action?: "record" | "plan" | "reschedule" | "cancel" | "complete";
};
const TAG = "calendar_memory";

export function splitCalendarReply(text: string): { text: string; actions: CalendarReply[] } {
  const marker = "<" + TAG + ">";
  const i = text.indexOf(marker);
  if (i < 0) return { text, actions: [] };
  const end = text.indexOf("</" + TAG + ">", i);
  try {
    const actions: unknown = JSON.parse(text.slice(i + marker.length, end < 0 ? undefined : end));
    return { text: text.slice(0, i).trimEnd(), actions: Array.isArray(actions) ? actions.slice(0, 12) : [] };
  } catch { return { text: text.slice(0, i).trimEnd(), actions: [] }; }
}

/** Keep the internal suffix out of streaming previews, including split opening tags. */
export function calendarStream(forward: (text: string) => void) {
  const marker = "<" + TAG + ">";
  let pending = "", done = false;
  return (text: string) => {
    if (done) return;
    const next = pending + text;
    const start = next.indexOf(marker);
    if (start >= 0) { forward(next.slice(0, start)); done = true; return; }
    let length = Math.min(marker.length - 1, next.length);
    while (length && !marker.startsWith(next.slice(-length))) length--;
    pending = length ? next.slice(-length) : "";
    forward(length ? next.slice(0, -length) : next);
  };
}

export function calendarRules(state: MemoryCalendarState, source: CalendarSource) {
  return calendarTags(state).filter(tag => !["event","chat"].includes(tag.id) && tag.automatic && tag.sources.includes(source) && (tag.id !== "plan" || state.autoPlans));
}

const calendarChangesPlan = (text: string) => /改|换|推迟|提前|挪|延期|取消|不去了|不约|作废|完成|说好/.test(text);

export function calendarWritePrompt(state: MemoryCalendarState, source: CalendarSource, input: string, date: string, jsonOutput = false) {
  if (!isSmart(state,source)) return "";
  const rules = calendarRules(state, source).map(({ id, name, rule }) => ({ id, name, rule }));
  if (!input.trim() || !rules.length) return "";
  const plansOn = rules.some(t=>t.id==="plan");
  const plans = plansOn && calendarChangesPlan(input) ? state.records.filter(item => item.status === "planned" && item.date >= date
    && !state.hidden.includes(item.id) && (source === "story") === (item.source === "story")).slice(0, 12)
    .map(({ id, date, title }) => ({ id, date, title })) : [];
  return [
    "【记忆日历操作】对话基准日期：" + date + "。仅按用户原话或本轮剧情中明确发生的事实记录，猜测、否定和未确认的提议都跳过。",
    "匹配规则：" + JSON.stringify(rules) + "。只有确实匹配才记录，tag 用规则 id；同一事件有多个标签时每个标签一项，沿用同一摘要与证据。回忆按实际日期，时间不明则跳过。普通寒暄不记。",
    plansOn ? "待完成约定：" + JSON.stringify(plans) + "。明确约定用 plan，改期用 reschedule，取消用 cancel，明确完成用 complete。后三种只能指定列表中能唯一确定的 id，有歧义就先询问。日期必须明确，用 YYYY-MM-DD。" : "本轮只能记录已发生的事件。",
    (jsonOutput ? "仅在有操作时于回复 JSON 顶层附 calendar_memory 数组。" : "仅在有操作时，于正常正文末尾附 <calendar_memory>JSON数组</calendar_memory>。"),
    source === "story" ? "事实证据可引用当前正文原句；约定的证据必须来自用户本轮原话。" : "证据必须来自用户本轮原话。",
    '数组每项为 {"action":"record","tag":"规则id","text":"一句话","date":"YYYY-MM-DD","evidence":"连续原文片段","id":"仅修改约定时的原ID"}。',
  ].join("\n");
}

export async function applyCalendarReply(scope: Scope, source: CalendarSource, sourceId: string, input: string, date: string, actions: unknown, allowHistoricalTag?: string, narrative = "") {
  if (!Array.isArray(actions) || !actions.length || !sourceId || !input.trim()) return;
  await updateMemoryCalendar(scope, state => {
    const current = loadMemoryCalendar(scope);
    if (!isSmart(current,source) && !(allowHistoricalTag && current.mode==="smart")) return;
    const allowed = new Set(calendarRules(current, source).map(tag => tag.id));
    if (allowHistoricalTag && calendarTags(current).some(tag => tag.id === allowHistoricalTag && tag.sources.includes(source))) allowed.add(allowHistoricalTag);
    for (const action of actions.slice(0, 12) as CalendarReply[]) {
      if (!action || typeof action.evidence !== "string" || action.evidence.trim().length < 2) continue;
      const evidence = action.evidence.trim();
      if (!input.includes(evidence) && !(source === "story" && action.action === "record" && narrative.includes(evidence))) continue;
      const eventDate = typeof action.date === "string" ? calendarDate(action.date) : "";
      const title = typeof action.text === "string" ? action.text.trim().slice(0, 160) : "";
      if (action.action === "reschedule" || action.action === "cancel" || action.action === "complete") {
        const event = state.records.find(item => item.id === action.id && item.status === "planned" && (source === "story") === (item.source === "story"));
        if (!event || event.edited || !allowed.has("plan") || !state.autoPlans || state.hidden.includes(event.id)) continue;
        if (/要不要|也许|可能|如果/.test(evidence)) continue;
        const previousDate = event.date;
        if (action.action === "reschedule" && eventDate >= date && /改|换|推迟|提前|挪|延期/.test(evidence)) { event.date = eventDate; event.rescheduled=true; }
        if (action.action === "cancel" && /取消|不去|不约|作废|不去了/.test(evidence)) event.status = "cancelled";
        if (action.action === "complete" && /完成|玩了|去了|见过|见了|做完|结束/.test(evidence)) event.status = "done";
        if (event.date !== previousDate || event.status !== "planned") event.previousPlan = { date: previousDate, status: "planned" };
        continue;
      }
      if (!title || state.hidden.includes(sourceId)) continue;
      const planned = action.action === "plan" && state.autoPlans && allowed.has("plan") && eventDate >= date;
      if (!planned && (action.action !== "record" || eventDate > date || !eventDate)) continue;
      const when = planned ? eventDate : eventDate && eventDate <= date ? eventDate : date;
      const tag = planned ? "plan" : action.tag === "about" ? "about" : action.tag;
      if (!tag || (tag === "about" && /经期|月经|生理期/.test(title + evidence)) || !allowed.has(tag)) continue;
      const id = ["auto",source,sourceId,tag,when,title].join(":");
      const previous = state.records.find(item=>item.sourceId===sourceId && item.date===when && item.title===title);
      if (previous && !previous.edited && !state.hidden.includes(previous.id) && !planned) {
        if (!previous.tags.includes(tag)) previous.tags.push(tag);
        continue;
      }
      if (state.hidden.includes(id) || state.records.some(item=>item.id===id || (item.sourceId===sourceId && item.edited && item.tags.includes(tag))
        || (item.date===when && item.title===title && item.tags.includes(tag)))) continue;
      state.records.push({ ...record(id, when, title, planned ? ["plan"] : ["event", tag], source, sourceId), status: planned ? "planned" : "record" });
    }
  });
}

/** Counts refer to distinct local dates. Individual records remain editable. */
export function calendarCounts(items: CalendarMemory[]) {
  const days = new Map<string,Set<string>>();
  for (const item of items) {
    if (item.status === "cancelled") continue;
    for (const id of item.tags) {
      if(!days.has(id)) days.set(id,new Set());
      days.get(id)!.add(item.date);
    }
  }
  return days;
}

export function firstEvents(items:CalendarMemory[]) {
  const first = new Map<string,CalendarMemory>();
  for (const item of items) {
    if (!["record","done"].includes(item.status) || item.first === false) continue;
    for (const id of item.tags) {
      if(["chat","plan","about","event"].includes(id)) continue;
      const prior = first.get(id);
      if (!prior || (!prior.first && (item.first || item.date < prior.date))) first.set(id,item);
    }
  }
  return new Set([...first.values()].map(item=>item.id));
}
export function calendarIndex(items:CalendarMemory[],showFirst=true) {
  const first = showFirst ? firstEvents(items) : new Set<string>();
  return items.filter(item => item.status !== "cancelled" && (item.first || item.important || first.has(item.id) || item.anniversary))
    .sort((a,b)=>Number(!!b.important)-Number(!!a.important)||b.date.localeCompare(a.date));
}
function calendarPeriod(query:string, now:Date) {
  const year=Number(query.match(/(\d{4})年/)?.[1] || now.getFullYear() - Number(query.includes("去年")));
  const month=query.match(/(?:^|\D)(1[0-2]|0?[1-9])月(?:(\d{1,2})[日号])?/);
  if (month) return [year,month[1].padStart(2,"0"),month[2]?.padStart(2,"0")].filter(Boolean).join("-");
  if (/本周|这周|上周|上星期|这星期/.test(query)) return getWeekDates(addCalendarDays(getWeekStartIso(now),/上周|上星期/.test(query)?-7:0));
  if (/上个?月|本月|这个?月/.test(query)) return formatIsoDate(new Date(now.getFullYear(),now.getMonth()-Number(/上个?月/.test(query)),1)).slice(0,7);
  if (/去年|今年|\d{4}年/.test(query)) return String(year);
  const day = query.match(/昨天|前天|今天|明天|后天/);
  return day ? addCalendarDays(formatIsoDate(now), ["前天","昨天","今天","明天","后天"].indexOf(day[0])-2) : query.match(/\d{4}-\d{2}-\d{2}/)?.[0];
}
function keywords(text:string) {
  return new Set((text.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z]{3,}/g)??[]).flatMap(word =>
    /^[a-z]/.test(word) ? [word] : Array.from({length:word.length-1},(_,i)=>word.slice(i,i+2)))
    .filter(word=>!["我们","你们","记得","那天","一起","今天","昨天","还有","那个","的是","什么","之前","时候"].includes(word)));
}
export function recallCalendar(scope: Scope, timeline: NativeTimelineEntry[], query: string, sentIds: Set<string>, afterTimestamp?: string, source="chat", context="") {
  if (!query.trim()) return "";
  const state = loadMemoryCalendar(scope);
  if(!isSmart(state,source as CalendarSource)) return "";
  const now = new Date(), today=formatIsoDate(now), period=calendarPeriod(query,now);
  const tags = calendarTags(state);
  const hints:Record<string, RegExp>={trip:/出去|去了哪|出门|旅行/,chat:/聊过|私聊/,date:/约会/,intimate:/亲密互动/,meet:/见过|见面/,about:/喜欢|不吃|工作|身份|习惯/,plan:/约了|约好|安排|周末|改期/};
  const matches=tags.filter(t=>query.includes(t.name)||hints[t.id]?.test(query)||t.rule.split(/[、，；。\s]+/).some(word=>word.length>=2&&query.includes(word)));
  const records=getCalendarRecords(scope,state,timeline).filter(item=>item.status!=="cancelled" &&
    (!afterTimestamp||item.date>=calendarDate(afterTimestamp)) &&
    (item.status!=="planned" || (source==="story")===(item.source==="story")));
  const inRange=period ? records.filter(r=>typeof period==="string"?r.date.startsWith(period):period.includes(r.date)):records;
  const limit=Math.min(10000,Math.max(100,loadMemoryConfig().calendarTokenBudget??1000));
  const lines:string[]=[], used=new Set<string>();
  const asked=/回忆|还记得|记不记得|之前|曾经|以前|上次|那次|当时|那天|第一次|首次|最早|几号|哪天|何时|什么时候|过吗|了吗|去过|做过|去了哪|几次|多少次|几天|多少天|哪里|哪些|什么|吗|[?？]/.test(query);
  const guidance=state.proactiveRecall?"只在话题自然相关时提及，避免重复。":"仅作背景，可沿用偏好。未被问及不要主动提起往事。";
  let cost=estimateTokens(guidance+"\n");
  function add(line:string){
    const n=estimateTokens(line+"\n");
    if(cost+n>limit) return false;
    lines.push(line);cost+=n;return true;
  }
  if (/几次|多少次|几天|多少天|统计|频率/.test(query)) {
    const counts=calendarCounts(inRange);
    for(const t of matches.length ? matches : tags.filter(t=>counts.has(t.id)&&t.id!=="event")){
      const dates=[...counts.get(t.id)??[]];
      add(t.name+"共 "+dates.length+" 天（同日合计一次）"+(dates.length && dates.length<=10?" "+dates.join("、"):""));
    }
  }
  const words=keywords(query + (/那天|上次|那次|之前|当时/.test(query)?" "+context.slice(-240):""));
  const oldest=/第一次|最早|首次/.test(query), latest=/上次|上一次|最近一次/.test(query);
  const overlap=(r:CalendarMemory)=>(r.sourceIds??(r.sourceId?[r.sourceId]:[])).some(id=>sentIds.has(id));
  const priority=firstEvents(inRange);
  const scored=inRange.flatMap(item=>{
    if (item.status==="planned"&&state.autoPlans&&calendarChangesPlan(query)) return [];
    if (overlap(item)&&!oldest&&!latest&&!/哪天|几号/.test(query)) return [];
    if(!state.proactiveRecall&&!asked&&!item.tags.includes("about")&&item.status!=="planned")return [];
    const haystack=(item.title+" "+(item.summary??"")).toLowerCase();
    const lexical=[...words].filter(word=>haystack.includes(word)).length;
    const exact=matches.some(t=>item.tags.includes(t.id));
    const imminent=item.status==="planned"&&item.date>=today&&item.date<=addCalendarDays(today,7);
    if (!exact&&!lexical&&!imminent&&(!period||matches.length)) return [];
    return [{item,score:lexical*3+Number(exact)*5+Number(!!item.important)+Number(priority.has(item.id))+Number(imminent)}];
  });
  scored.sort((a,b)=>{
    const byDate=b.item.date.localeCompare(a.item.date);
    return (oldest?-byDate:latest?byDate:0)||b.score-a.score||Number(!!b.item.summary)-Number(!!a.item.summary)||byDate;
  });
  for(const {item} of scored){
    const key=JSON.stringify([item.date,item.title,item.status]);
    if(used.has(key))continue;
    if(add(item.date+(item.status==="planned"?"（已约定）":"")+" "+(overlap(item)?"（上文已提及）":item.title.slice(0,160)+(item.summary?" · "+item.summary:"")))) used.add(key);
  }
  if(lines.length)lines.unshift(guidance);
  return lines.join("\n");
}

/** Avoid exposing one participant's private events or pending plans to the others. */
export function sharedCalendar(members: {id:string;name:string}[], identityId:string|null|undefined,
    source:"group"|"story"|"facing", input:string,date:string,jsonOutput=false) {
  const targets=members.flatMap(({id,name})=>{
    const scope={characterId:id,identityId};
    const state=loadMemoryCalendar(scope);
    if(!isSmart(state,source)) return [];
    const rules=calendarRules(state,source).map(({id,name,rule})=>({id,name,rule}));
    return rules.length ? [{scope,name,rules}]:[];
  });
  const prompt=targets.length && input.trim() ? [
    "【记忆日历操作】基准日期 "+date+"。只记录本轮用户和明确参与者共同发生的事件或已确认的未来约定。旁观、转述、猜测不算，无法确定参与人则跳过。每项只写实际参与者的角色 id。",
    JSON.stringify(targets.map(({scope,name,rules})=>({characterId:scope.characterId,name,rules}))),
    jsonOutput?"可选在 JSON 顶层附 calendar_memory 数组。":"有匹配时仅在正文结尾附 <calendar_memory>JSON数组</calendar_memory>。",
    '每项 {"participantIds":["角色id"],"tag":"该角色规则id","action":"record或plan","text":"一句话","date":"YYYY-MM-DD","evidence":"用户本轮原文片段"}。'+(source==="story"?"已发生事件也可引用本轮正文。":""),
  ].join("\n"):"";
  return {prompt, async write(id:string,actions:unknown,narrative=""){
    if (!prompt || !Array.isArray(actions)) return;
    for(const {scope} of targets){
      const own=actions.filter(a=>Array.isArray(a?.participantIds)&&a.participantIds.includes(scope.characterId)&&["plan","record"].includes(a.action));
      if(own.length) await applyCalendarReply(scope,source,id,input,date,own,undefined,narrative);
    }
  }};
}
