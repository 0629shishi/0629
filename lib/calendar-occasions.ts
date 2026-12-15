import { getChinaCalendarMark } from "./calendar-china";
import { formatIsoDate, parseIsoDate } from "./calendar-utils";
import { kvGet, kvUpdatePersisted } from "./kv-db";
import { loadMemoryCalendar, type Scope } from "./memory-calendar";

const fixed: Record<string, string> = {
  "01-01": "元旦",
  "02-14": "情人节",
  "03-08": "妇女节",
  "03-12": "植树节",
  "03-14": "白色情人节",
  "04-01": "愚人节",
  "05-01": "劳动节",
  "05-04": "青年节",
  "05-20": "520",
  "06-01": "儿童节",
  "09-10": "教师节",
  "10-01": "国庆节",
  "10-31": "万圣夜",
  "11-11": "双十一",
  "12-24": "平安夜",
  "12-25": "圣诞节",
  "12-31": "跨年夜",
};
const traditional: Record<string, string> = {
  "1/1": "春节",
  "1/15": "元宵节",
  "2/2": "龙抬头",
  "5/5": "端午节",
  "7/7": "七夕",
  "7/15": "中元节",
  "8/15": "中秋节",
  "9/9": "重阳节",
  "12/8": "腊八节",
  "12/23": "北方小年",
  "12/24": "南方小年",
};
const lunar = new Intl.DateTimeFormat("en-u-ca-chinese", {
  month: "numeric",
  day: "numeric",
});
const cache = new Map<string, string[]>();
export function festivals(iso: string) {
  const known = cache.get(iso);
  if (known) return known;
  const d = parseIsoDate(iso),
    month = d.getMonth() + 1,
    week = Math.ceil(d.getDate() / 7),
    day = d.getDay();
  const names = [fixed[iso.slice(5)], getChinaCalendarMark(iso).solarTerm];
  if (lunar.resolvedOptions().calendar === "chinese") {
    const date = lunar.format(d);
    names.push(traditional[date]);
    if (
      date.startsWith("12/") &&
      lunar.format(new Date(d.getFullYear(), month - 1, d.getDate() + 1)) ===
        "1/1"
    )
      names.push("除夕");
  }
  if (month === 5 && week === 2 && !day) names.push("母亲节");
  if (month === 6 && week === 3 && !day) names.push("父亲节");
  if (month === 11 && week === 4 && day === 4) names.push("感恩节");
  const result = names.filter((n): n is string => !!n);
  cache.set(iso, result);
  return result;
}
export const permissions = {
  chat: "私聊",
  moment: "朋友圈",
  invite: "见面邀请函",
  gift: "礼物卡片",
  offline: "面对面送礼",
};
export type Action = keyof typeof permissions;
export type HolidayRule = {
  visible?: boolean;
  aware?: boolean;
  active?: boolean;
  from?: string;
  to?: string;
};
export type Policy = {
  // Attribution only. Applied policies remain independent snapshots.
  appliedPresetId?: string;
  allowSilence?: boolean;
  aware: boolean;
  active: boolean;
  allow: Action[];
  from?: string;
  to?: string;
  individual?: boolean;
  rules?: Record<string, HolidayRule>;
};
export type Occasion = {
  id: string;
  date: string;
  title: string;
  kind: "生日" | "纪念日" | "约定";
  memory?: boolean;
  memoryId?:string;
  note?:string;
  yearless?:boolean;
  proposed?:boolean;
};
export type HolidayPreset = { id: string; name: string; settings: Policy };
type Config = {
  presets: HolidayPreset[];
  policies: Record<string, Policy>;
  dates: Record<string, Occasion[]>;
};
const key = "ai_phone_occasions_v1";
function parse(raw: string | null): Config {
  try {
    const v = JSON.parse(raw || "{}");
    return {
      presets: Array.isArray(v.presets) ? v.presets : [],
      policies: v.policies ?? {},
      dates: v.dates ?? {},
    };
  } catch {
    return { presets: [], policies: {}, dates: {} };
  }
}
export const config = () => parse(kvGet(key));
const seasons = ["立春", "立夏", "立秋", "立冬", "冬至"];
const rule = (active: boolean, aware = false): HolidayRule => ({
  visible: true,
  aware: active || aware,
  active,
});
function defaults(): Policy {
  return {
    aware: false,
    active: false,
    individual: true,
    allow: ["chat"],
    allowSilence: true,
    rules: Object.fromEntries(seasons.map((key) => [key, rule(true)])),
  };
}
export function rawPolicy(id: string): Policy {
  const p = config().policies;
  return p[id] ?? p.global ?? defaults();
}
// Old versions could enable every date, or active contact without awareness.
// Do not grant a new paid permission on upgrade. Keep the saved choices for review.
export function needsReview(p: Policy) {
  return (
    p.active &&
    (!p.individual ||
      !p.aware ||
      Object.values(p.rules ?? {}).some((r) => r.active && r.aware === false))
  );
}
export function policy(id: string): Policy {
  const p = rawPolicy(id);
  if (!needsReview(p)) return p;
  const rules = Object.fromEntries(
    Object.entries(p.rules ?? {}).map(([key, r]) => [
      key,
      r.active && r.aware === false ? { ...r, active: false } : r,
    ]),
  );
  return { ...p, rules, active: false, individual: true };
}
export function builtInPreset(lovers: boolean): HolidayPreset {
  const active = [
    "元旦",
    "除夕",
    "春节",
    "端午节",
    "中秋节",
    "跨年夜",
    ...seasons,
  ];
  const extra = [
    "元宵节",
    "儿童节",
    "七夕",
    "国庆节",
    "平安夜",
    "圣诞节",
    "情人节",
    "520",
  ];
  if (lovers) active.push(...extra, "白色情人节");
  const aware = ["万圣夜", ...extra];
  const settings = defaults();
  settings.rules = Object.fromEntries(
    [...new Set([...active, ...aware])].map((name) => [
      name,
      rule(active.includes(name), aware.includes(name)),
    ]),
  );
  settings.allow = lovers
    ? ["chat", "moment", "invite", "gift", "offline"]
    : ["chat", "moment"];
  return {
    id: lovers ? "builtin-lover" : "builtin-friend",
    name: lovers ? "恋人" : "朋友",
    settings,
  };
}

export function copyPreset(p: Policy): Policy {
  const rules = Object.fromEntries(
    Object.entries(p.rules ?? {}).map(([name, r]) => [
      name,
      { ...r, aware: !!(r.aware ?? r.active), active: !!r.active && r.aware !== false },
    ]),
  );
  return {
    ...p,
    appliedPresetId: undefined,
    rules,
    individual: true,
    allow: [...p.allow],
    active: false,
    aware: false,
  };
}
export function applyPresetTo(current: Policy, preset: HolidayPreset): Policy {
  // Copy settings by value. Never turn on either master switch by applying a template.
  return {
    ...copyPreset(preset.settings),
    appliedPresetId: preset.id,
    active: current.active && current.aware,
    aware: current.aware,
  };
}

// Older versions saved only the settings. Compare the parts a batch applies,
// excluding master switches and the recipient's personal dates.
function matchesPreset(current: Policy, template: Policy) {
  if (
    !current.individual ||
    (current.allowSilence !== false) !== (template.allowSilence !== false) ||
    (current.from ?? "09:00") !== (template.from ?? "09:00") ||
    (current.to ?? "22:00") !== (template.to ?? "22:00") ||
    [...current.allow].sort().join(",") !== [...template.allow].sort().join(",")
  ) return false;
  const keys = new Set([...Object.keys(current.rules ?? {}), ...Object.keys(template.rules ?? {})]);
  for (const key of keys) {
    if (key.startsWith("special:")) continue;
    const actual = ruleFor(current, key);
    const expected = ruleFor(template, key);
    if (actual.visible !== expected.visible || actual.aware !== expected.aware ||
        actual.active !== expected.active || actual.from !== expected.from ||
        actual.to !== expected.to || !!current.rules?.[key]?.from !== !!template.rules?.[key]?.from)
      return false;
  }
  return true;
}

export function currentHolidayPreset(current: Policy, presets: HolidayPreset[]) {
  if (current.appliedPresetId) {
    const preset = presets.find(t => t.id === current.appliedPresetId);
    return { preset, adjusted: !!preset && !matchesPreset(current, preset.settings) };
  }
  const matches = presets.filter(t => matchesPreset(current, t.settings));
  return { preset: matches.length === 1 ? matches[0] : undefined, adjusted: false };
}
export function editRule(p: Policy, key: string, patch: HolidayRule): Policy {
  const next = { ...p.rules?.[key], ...patch };
  if (patch.aware === false) next.active = false;
  if (next.active) next.aware = true;
  return { ...p, individual: true, rules: { ...p.rules, [key]: next } };
}
export async function changeConfig(update: (c: Config) => void) {
  await kvUpdatePersisted(key, (raw) => {
    const c = parse(raw);
    update(c);
    return JSON.stringify(c);
  });
  window.dispatchEvent(new Event("memory-calendar-changed"));
}
export const dateKey = (s: Scope) =>
  JSON.stringify([s.characterId, s.identityId ?? null]);
export function occasions(s: Scope): Occasion[] {
  const dates = config().dates;
  const personal = dates[dateKey(s)] ?? [];
  if (!s.characterId) return personal;
  const state = loadMemoryCalendar(s);
  const cards = state.records.filter(
    (r) =>
      !state.hidden.includes(r.id) &&
      (!r.sourceId || !state.hidden.includes(r.sourceId)) &&
      r.status !== "cancelled" &&
      (r.anniversary || r.status === "planned"),
  );
  return [
    ...personal,
    ...cards.map(
      (r): Occasion => ({
        id: r.id,
        date: r.date,
        title: r.title,
        kind: r.status === "planned" ? "约定" : "纪念日",
        memory: true,
      }),
    ),
  ];
}
export function occurs(o: Occasion, day: string) {
  return o.kind === "约定"
    ? o.date === day
    : day >= o.date && day.slice(5) === o.date.slice(5);
}
export function countdown(o: Occasion, today: string) {
  let date = o.date;
  if (o.kind !== "约定" && date < today) {
    for (
      let year = Number(today.slice(0, 4));
      year <= Number(today.slice(0, 4)) + 8;
      year++
    ) {
      const next = year + o.date.slice(4);
      if (next >= today && formatIsoDate(parseIsoDate(next)) === next) {
        date = next;
        break;
      }
    }
  }
  const days = (Date.parse(date) - Date.parse(today)) / 86400000;
  const years = Number(date.slice(0, 4)) - Number(o.date.slice(0, 4));
  return [
    years && !o.yearless && o.kind !== "约定"
      ? years + (o.kind === "生日" ? " 岁" : " 周年")
      : "",
    days === 0
      ? "今天"
      : days > 0
        ? "还有 " + days + " 天"
        : "已过 " + -days + " 天",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function festivalList(year: number) {
  const list: { key: string; name: string; date: string; group: string }[] = [];
  for (
    let d = new Date(year, 0, 1, 12);
    d.getFullYear() === year;
    d.setDate(d.getDate() + 1)
  ) {
    const date = formatIsoDate(d);
    for (const name of festivals(date)) {
      const group =
        getChinaCalendarMark(date).solarTerm === name
          ? "二十四节气"
          : [...Object.values(traditional), "除夕"].includes(name)
            ? "传统节日"
            : ["520", "双十一", "跨年夜"].includes(name)
              ? "特殊日期"
              : "中外节日";
      list.push({ key: name, name, date, group });
    }
  }
  return list;
}
export function ruleFor(p: Policy, key: string) {
  const rule = p.rules?.[key];
  return {
    visible: rule?.visible ?? true,
    aware: rule?.aware ?? (!!rule?.active || (!p.individual && p.aware && !key.startsWith("special:pick:"))),
    active: !!rule?.active && rule.aware !== false,
    from: rule?.from ?? p.from ?? "09:00",
    to: rule?.to ?? p.to ?? "22:00",
  };
}
// Keep saved checkboxes separate from permission to use them. Visibility and
// silence are independent of whether a calendar request is allowed.
export function effectiveHolidayRule(p: Policy, key: string) {
  const saved = ruleFor(p, key);
  const aware = !!p.aware && saved.aware;
  const active = aware && !!p.active && saved.active && p.allow.some(a => Object.hasOwn(permissions, a));
  return { ...saved, aware, active };
}
export const specialKey = (o: Occasion) => "special:" + o.id;
export function todayNames(
  scope: Scope,
  date: string,
  mode?: "aware" | "active",
  time = "",
) {
  const dates = [
    ...occasions(scope),
    ...(scope.characterId ? occasions({ ...scope, characterId: "" }) : []),
  ];
  const p = policy(scope.characterId);
  const items = [
    ...festivals(date).map((name) => ({ key: name, name })),
    ...dates
      .filter((o) => o.kind !== "约定" && occurs(o, date))
      .map((o) => ({
        key: specialKey(o),
        name: o.title + "（" + o.kind + "）" + (mode&&o.kind==="纪念日"&&date.slice(0,4)>o.date.slice(0,4)?" · "+(Number(date.slice(0,4))-Number(o.date.slice(0,4)))+"周年":"")+
          (mode&&o.note?" · 往事"+JSON.stringify(o.note.slice(0,80)):""),
      })),
  ];
  return [
    ...new Set(
      items
        .filter(({ key }) => {
          const rule = effectiveHolidayRule(p, key);
          if (mode === "aware") return rule.aware;
          if (mode === "active")
            return (
              rule.active &&
              rule.from <= time &&
              time < rule.to
            );
          return true;
        })
        .map((o) => o.name),
    ),
  ];
}
export function awareness(scope: Scope, date: string) {
  if (!policy(scope.characterId).aware) return "";
  const names = todayNames(scope, date, "aware");
  return names.length
    ? "今日日历：" + names.join("、") + "。根据关系和性格自然回应，可以不提。"
    : "";
}

export function conflicts(
  plan: Pick<Occasion, "date" | "title">,
  item: { date: string; startTime: string; endTime: string; title: string },
) {
  if (plan.date !== item.date) return false;
  if (item.title === plan.title) return true;
  // Only compare explicit clock times. A date-only promise remains in the prompt.
  const times: number[] = [];
  let period = "";
  for (const match of plan.title.matchAll(
    /(凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2})(?:[:：]([0-5]\d)|点(半|[0-5]?\d分?)?)/g,
  )) {
    let hour = Number(match[2]);
    if (hour > 23) continue;
    period = match[1] || period;
    if (/下午|傍晚|晚上/.test(period) && hour < 12) hour += 12;
    if (period === "中午" && hour < 6) hour += 12;
    if (period === "凌晨" && hour === 12) hour = 0;
    const part = match[4];
    times.push(
      hour * 60 +
        (part === "半" ? 30 : Number(match[3] || part?.replace("分", "") || 0)),
    );
  }
  if (!times.length) return false;
  const minutes = (s: string) =>
    Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const from = minutes(item.startTime),
    to = minutes(item.endTime);
  if (
    times.length === 2 &&
    times[1] > times[0] &&
    /(?:到|至|[-~—～])/.test(plan.title)
  )
    return from < times[1] && to > times[0];
  return times.some((t) => from <= t && t < to);
}
