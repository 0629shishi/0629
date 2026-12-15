import { addCalendarDays, calendarCounts, calendarDate, firstEvents, type CalendarMemory } from "./memory-calendar";
import type { NativeTimelineEntry } from "./short-term-assembler";

export const palettes = [
  ["琥珀手札", "#fff5df", "#412a25", "#9f4623", "#edbd75"],
  ["深夜星图", "#111936", "#f3f1ff", "#abcaff", "#37538f"],
  ["青苔花园", "#e8f1e3", "#163f38", "#24644f", "#a5c798"],
  ["樱桃汽水", "#ffedea", "#582134", "#ab2654", "#f8a7a8"],
  ["蓝调海岸", "#e0f4f6", "#133c53", "#13639a", "#83c6dc"],
  ["黑白胶片", "#1c1d20", "#faf9f2", "#e4dfcb", "#585a60"],
] as const;
export type Chapter = {
  id: string;
  title: string;
  lead: string;
  lines: string[];
  copy: string;
  image?: string;
  note?: string;
};
export type Review = {
  id: string;
  year: number;
  characterId: string;
  identityId: string | null;
  account: string | null;
  name: string;
  user: string;
  avatar?: string;
  theme: number;
  chapters: Chapter[];
  createdAt: string;
  music?: Blob;
  musicOmitted?: boolean;
  author: "local" | "ai" | "companion";
};
export type Snapshot = { date: string; label: string; url: string };
export type Facts = ReturnType<typeof summarizeYear>;

function keywords(texts: string[], names: string[]) {
  const ignored = new Set([
    ...names,
    "自己",
    "我们",
    "你们",
    "这个",
    "什么",
    "没有",
    "一个",
    "今天",
    "就是",
    "然后",
    "现在",
    "可以",
    "还是",
    "怎么",
    "那个",
    "一下",
    "知道",
    "时候",
    "已经",
    "不会",
    "喜欢",
    "不是",
    "真的",
    "觉得",
    "好像",
    "有点",
    "但是",
    "一起",
    "因为",
    "这样",
    "那么",
    "他们",
    "这里",
    "什么",
    "消息",
    "图片",
    "语音",
    "表情包",
    "聊天",
    "用户",
    "私聊",
    "面对面",
  ]);
  const counts = new Map<string, number>();
  const tokenizer = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh", { granularity: "word" }) : null;
  for (const raw of texts) {
    const text = raw
      .replace(/https?:\S+|\[[^\]]*\]|【[^】]*】|<[^>]*>/g, " ")
      .replace(/^[^：:\n]{0,25}[：:]/, "")
      .slice(0, 350);
    const words = tokenizer
      ? Array.from(tokenizer.segment(text), (x) => x.segment)
      : (text.match(/[\p{L}]{2,10}/gu) ?? []);
    for (const word of new Set(words)) {
      if (!/^[\p{L}]{2,12}$/u.test(word) || ignored.has(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w, n]) => w + " × " + n);
}

export function summarizeYear(
  year: number,
  records: CalendarMemory[],
  timeline: NativeTimelineEntry[],
  tags: { id: string; name: string }[],
  names: string[],
  today: string,
) {
  const valid = records
    .filter((r) => (r.status === "done" || r.status === "record") && calendarDate(r.date) && r.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const first = firstEvents(valid);
  const inYear = (date: string) => date.startsWith(year + "-") && date <= today;
  const items = valid.filter((r) => inYear(r.date));
  const counts = calendarCounts(items);
  const days = [...new Set(items.map((r) => r.date))];
  const months = Array.from({ length: 12 }, () => 0);
  let run = 0,
    streak = 0;
  days.forEach((date, i) => {
    months[Number(date.slice(5, 7)) - 1]++;
    run = i && addCalendarDays(days[i - 1], 1) === date ? run + 1 : 1;
    streak = Math.max(streak, run);
  });
  const meet = items.filter((r) => r.tags.includes("meet"));
  const custom = tags
    .filter(
      (t) =>
        !["chat", "plan", "event", "meet", "trip", "about", "date", "intimate"].includes(t.id) && counts.has(t.id),
    )
    .map((t) => t.name + " · " + counts.get(t.id)!.size + " 天");
  const memories = (list: CalendarMemory[]) =>
    list.map((r) => r.date.slice(5).replace("-", "/") + "  " + r.title.slice(0, 70));
  const chatDays = counts.get("chat") ?? new Set<string>();
  const texts = timeline
    .filter(
      (e) =>
        e.sourceApp === "chat" &&
        e.sourceDetail === "direct" &&
        e.authorType === "user" &&
        chatDays.has(calendarDate(e.timestamp)),
    )
    .map((e) => e.content);
  const highlights = items.filter((r) => r.important || r.anniversary);
  const firsts = items.filter((r) => r.first || first.has(r.id));
  const about = items.filter((r) => r.tags.includes("about"));
  return {
    days: days.length,
    months,
    streak,
    firstDay: days[0],
    lastDay: days.at(-1),
    chat: chatDays.size,
    meetDays: counts.get("meet")?.size ?? 0,
    meetings: meet.length,
    trips: counts.get("trip")?.size ?? 0,
    dates: counts.get("date")?.size ?? 0,
    custom,
    firsts: memories(firsts),
    highlights: memories(highlights),
    about: memories(about),
    manual: memories(
      items.filter(
        (r) =>
          r.source === "manual" &&
          !r.tags.includes("about") &&
          !r.important &&
          !r.anniversary &&
          !r.first &&
          !first.has(r.id),
      ),
    ),
    words: keywords(texts, names),
  };
}
function tier(days: number) {
  if (!days) return "这一页还留着空白。没有记录的日子，就让它们保持原样。";
  if (days < 7) return "几张日期，刚好夹进一本书里。翻开的时候，故事就有了开头。";
  if (days < 30) return "把这些散落的日子连起来，已经能读出一小段故事。";
  if (days < 100) return "一个个普通的日子，攒成了厚厚一叠可以重读的页码。";
  if (days < 250) return "日历上，隔几页就能遇见熟悉的名字。";
  return "一年里，大半的日子都有我们留下的字迹。";
}
export function chaptersFor(
  f: Facts,
  name: string,
  user: string,
  year: number,
  shots: Snapshot[],
  companion: boolean,
): Chapter[] {
  const pages: Chapter[] = [];
  const page = (id: string, title: string, lead: string, lines: string[], copy: string, image?: string) =>
    pages.push({ id, title, lead, lines, copy, image });
  const list = (id: string, title: string, lines: string[], copy: string) => {
    if (!lines.length) return;
    page(id, title, lines.length + " 条", lines.slice(0, 6), copy);
  };
  page(
    "cover",
    "这一年，我们",
    String(year),
    [user + "  ×  " + name],
    f.days ? "沿着日期，重读我们走过的这一年。" : "这是一份只按现有记录写下的年鉴。",
  );
  page(
    "days",
    "留下痕迹的日子",
    f.days + " 天",
    f.days
      ? [f.firstDay + "  —  " + f.lastDay, "最长连续 " + f.streak + " 天", "有聊天记录的日子 · " + f.chat + " 天"]
      : [],
    tier(f.days),
  );
  if (f.days) {
    const peak = Math.max(...f.months);
    page(
      "months",
      "一年十二格",
      peak + " 天",
      f.months.map(String),
      "记录最多的月份是 " + f.months.flatMap((n, i) => (n === peak ? [i + 1] : [])).join("、") + " 月。",
    );
  }
  if (f.meetings)
    page(
      "meet",
      "同一天，也可以见好几次",
      f.meetings + " 次",
      [
        "见面 · " + f.meetDays + " 天",
        "出行 · " + f.trips + " 天",
        ...(f.dates ? ["约会 · " + f.dates + " 天"] : []),
      ],
      "每一条见面记录都算一次，天数则按日期去重。",
    );
  list("first", "第一次的坐标", f.firsts, "从已有的全部记录里，找回落在这一年的第一次。");
  list("stars", "被圈起来的日子", f.highlights, "你给这些记忆点了星，或标上了纪念日。");
  list("custom", "我们自己的词典", f.custom, "同一个标签在一天里出现多次，只记一天。");
  list("manual", "亲手写下的片段", f.manual, "这些文字，来自你在日历里添上的记录。");
  list("about", "关于我", f.about, "关于你的那些小事，留在了日历里。");
  if (f.words.length)
    page(
      "words",
      "常挂在嘴边",
      f.words[0].split(" × ")[0],
      f.words,
      "按你的私聊消息统计，每条消息里相同的词只算一次。",
    );
  shots.forEach((shot, i) => page("cg" + i, "光影留存", shot.date, [shot.label], "", shot.url));
  const achievements = [
    f.streak >= 3 ? "连续打卡员 · 连续 " + f.streak + " 天" : "",
    f.meetings > f.meetDays ? "一日多见 · 有一天见了不止一次" : "",
    f.months.every(Boolean) ? "四季全勤 · 每个月都有记录" : "",
    f.highlights.length ? "摘星人 · " + f.highlights.length + " 个重点片段" : "",
    f.trips >= 3 ? "地图收藏家 · " + f.trips + " 天出行" : "",
    f.firsts.length ? "新篇开启 · " + f.firsts.length + " 次首次经历" : "",
    f.days ? "时光保管员 · " + f.days + " 个有记录的日子" : "",
  ].filter(Boolean);
  if (achievements.length)
    page("badges", "年度成就", achievements.length + " 枚", achievements, "每一枚，都能在本地记录里找到来处。");
  const letter = companion
    ? user +
      "，\n\n" +
      (f.days
        ? "翻过这 " +
          f.days +
          " 个有记录的日子，我在想，有些片段值得多停一会儿。" +
          (f.highlights[0] ? "比如你标下的这一条：\n「" + f.highlights[0] + "」。" : "")
        : "今年的日历还有许多留白。下一次想写下什么，就从那里开始。") +
      "\n\n愿你在新的一年里，按自己的步调过日子。\n\n" +
      name
    : user +
      "，\n\n" +
      tier(f.days) +
      "\n\n愿下一年的你，仍然愿意为那些想记住的事，留下一小行字。\n\n" +
      year +
      " 年的日历";
  page("letter", companion ? name + " 的年度来信" : "写给岁末的你", "", [], letter);
  page(
    "poster",
    "这一年，我们",
    f.days + " 天",
    [
      year + " · " + user + " × " + name,
      "聊天 " + f.chat + " 天   /   见面 " + f.meetings + " 次",
      "最长连续 " + f.streak + " 天   /   出行 " + f.trips + " 天",
      ...(f.words.length ? ["年度词 · " + f.words[0].split(" × ")[0]] : []),
    ],
    tier(f.days),
    shots[0]?.url,
  );
  return pages;
}

export function applyWriting(pages: Chapter[], raw: string, stage: "copy" | "companion") {
  const result = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ""));
  const clean = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const letter = clean(result?.letter, 700);
  if (!letter) throw Error("来信为空，请重试当前步骤。");
  return pages.map((p) => {
    const value = clean(result?.pages?.[p.id], stage === "copy" ? 100 : 65);
    if (!value)
      throw Error("缺少「" + p.title + "」的" + (stage === "copy" ? "文案" : "批注") + "，请重试当前步骤。");
    return {
      ...p,
      ...(stage === "copy" ? { copy: value } : { note: value }),
      ...(p.id === "letter" ? { copy: letter } : {}),
    };
  });
}
