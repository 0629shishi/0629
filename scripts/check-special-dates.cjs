// Offline, with isolated IndexedDB. No model, no network.
const { assert, mock, load } = require("./helpers/component-test-env.cjs");
global.fetch = async () => {
  throw Error("unexpected network request");
};
mock("lib/facing-map-storage.ts", { FACING_MAP_PREFIX: "test:" });
mock("lib/story-storage.ts", { loadStorySessions: () => [] });
const dates = load("lib/special-dates.ts"),
  intent = load("lib/anniversary-intent.ts"),
  memory = load("lib/memory-calendar.ts"),
  cal = load("lib/calendar-occasions.ts");
const scope = { characterId: "friend", identityId: "one" },
  today = "2026-12-15";
const first = {
  id: "first",
  title: "第一次约会",
  summary: "一起坐了摩天轮",
  tags: ["date"],
  source: "manual",
  status: "record",
  date: "2025-05-20",
  first: true,
};
(async () => {
  await memory.updateMemoryCalendar(scope, (s) => s.records.push(first));
  assert.equal(cal.occasions(scope).length, 0);
  const [item] = dates.choices([
    first,
    { ...first, id: "no", status: "cancelled" },
    { ...first, id: "plan", status: "planned" },
  ]);
  assert.ok(item.first);
  assert.equal(dates.choices([{ ...first, status: "planned" }]).length, 0);
  assert.equal(await dates.addSpecialDates(scope, [{ ...item, title: "初次约会纪念日" }, item]), 1);
  assert.equal(await dates.addSpecialDates(scope, [item]), 0);
  const added = cal.occasions(scope)[0];
  assert.equal(added.note, first.summary);
  assert.deepEqual(cal.occasions({ ...scope, identityId: "two" }), []);
  assert.deepEqual(cal.occasions({ ...scope, characterId: "else" }), []);
  assert.deepEqual(cal.todayNames(scope, "2026-05-20", "active", "12:00"), []);
  assert.ok(cal.occurs(added, "2026-05-20"));
  assert.ok(!cal.occurs(added, "2024-05-20"));
  await cal.changeConfig((c) => {
    c.policies.friend = {
      active: true,
      aware: true,
      individual: true,
      allow: ["chat"],
      rules: { [cal.specialKey(added)]: { active: true, aware: true } },
    };
  });
  assert.match(cal.todayNames(scope, "2026-05-20", "active", "12:00")[0], /1周年.*摩天轮/);
  await cal.changeConfig((c) => {
    c.dates[cal.dateKey(scope)] = [];
  });
  assert.deepEqual(memory.loadMemoryCalendar(scope).records, [first]);
  const emptyNote={kind:"纪念日",title:"旅行",note:" 旅行 ",date:"2025-04-07"};
  assert.equal(await dates.addSpecialDates(scope,[emptyNote]),1);
  assert.equal(cal.occasions(scope)[0].note,undefined);
  const opts = { name: "友", today, kind: "全部", prompt: "找纪念日", invent: false };
  const rows = [
    { text: "生日是2月29日。", source: "设定", date: "" },
    { text: "约会去游乐园", source: "短期", date: "2025-03-10" },
  ];
  const birthday = { kind: "生日", title: "友的生日", date: "02-29", source: 1, quote: "生日是2月29日" };
  const valid = { kind: "纪念日", title: "第一次旅行", date: "2025-03-10", source: 2, quote: "约会去游乐园" };
  const fake = { ...birthday, source: 0, quote: "" };
  const result = dates.parseDateReply(
    JSON.stringify([
      birthday,
      valid,
      { ...birthday, date: "02-30" },
      fake,
      { ...birthday, date: "03-04" },
      { ...valid, quote: "伪造" },
      { ...valid, source: 888 },
      { ...valid, date: "2024-01-01" },
    ]),
    opts,
    rows,
  );
  assert.equal(result.items.length, 2);
  assert.equal(result.skipped, 6);
  assert.equal(result.items[0].yearless, true);
  assert.doesNotMatch(cal.countdown(result.items[0], today), /岁/);
  assert.equal(
    dates.parseDateReply(JSON.stringify([fake]), { ...opts, invent: true }, rows.slice(1)).items[0].proposed,
    true,
  );
  assert.throws(() => dates.parseDateReply("broken", opts, rows));
  const req = "你还记得我们第一次在一起是什么时候吗？要不要建个纪念日？";
  assert.deepEqual(intent.chatDateDraft(req, "好的，2024年5月20日，每年都记得", today), {
    date: "2024-05-20",
    title: "恋爱纪念日",
    kind: "纪念日",
  });
  assert.equal(intent.chatDateDraft(req, "当然要记住", today).date, "");
  assert.equal(intent.chatDateDraft(req, "好的，2023年1月1日还是2024年2月1日", today).date, "");
  for (const x of ["不要建纪念日", "你还记得我们哪天在一起的吗", "别添加纪念日", "取消纪念日"])
    assert.equal(intent.chatDateDraft(x, "好的", today), undefined);
  assert.equal(intent.chatDateDraft(req, "好像不行", today), undefined);
  console.log(
    "PASS independent imports, source retention, deduplication, scope, yearly reminders, source checks, private chat intent",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
