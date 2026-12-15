// No outbound connections. Exercise UI confirmation, parser, real IndexedDB and the speech hook.
const { load, mock, React, act, createRoot, tick, props, assert } = require("./helpers/component-test-env.cjs");
global.fetch = async () => {
  throw Error("unexpected request");
};
const scope = { characterId: "demo", identityId: "user" };
const timeline = Array.from({ length: 2363 }, (_, i) => ({
  id: "story_projection_" + i,
  sourceApp: "story",
  sourceDetail: "story",
  storySessionId: i === 4 ? "second" : "first",
  timestamp: "2026-12-12T09:" + ["06", "18", "31", "36", "40", "50"][Math.min(i, 5)] + ":00",
  content: "[事件 (2026-12-12)] " + (i === 2 ? "坐摩天轮" : "游乐园约会"),
}));
let calls = 0,
  confirmations = 0,
  approve = false,
  response;
mock("lib/character-storage.ts", { loadCharacters: () => [{ id: "demo", name: "甲", persona: "secret" }] });
mock("lib/short-term-assembler.ts", { loadNativeTimelineAsync: async () => timeline });
mock("lib/settings-storage.ts", { resolveAuxiliaryApiConfig: () => ({ defaultModel: "mock" }) });
mock("lib/chat-scope-storage.ts", { loadChatScope: () => ({}) });
mock("lib/facing-map-storage.ts", { FACING_MAP_PREFIX: "map/test" });
mock("lib/story-storage.ts", { loadStorySessions: () => [] });
mock("lib/api-helpers.ts", {
  simpleLLMCall: async (api, messages, options) => {
    calls++;
    assert.equal(messages.length, 1);
    assert.equal(options.max_tokens, 4096);
    assert.doesNotMatch(messages[0].content, /story_projection|secret/);
    return response;
  },
});
window.confirm = (msg) => {
  confirmations++;
  assert.match(msg, /2363.*4096|2363.*4,096/s);
  return approve;
};
const root = createRoot(document.getElementById("root"));
async function checkCalendar() {
  const cal = load("lib/memory-calendar.ts"),
    h = load("lib/calendar-history.ts");
  await cal.setCalendarMode(scope, "smart");
  const state = cal.loadMemoryCalendar(scope);
  const records = cal.getCalendarRecords(scope, state, timeline.slice(0, 5));
  assert.deepEqual(
    h.storyGroups(records).map((g) => g.length),
    [4, 1],
  );
  const tags = cal.calendarTags(state).filter((t) => t.id === "date");
  const req = h.historyRequest(timeline, tags, () => tags, state, "甲");
  const event = {
    date: "2026-12-12",
    title: "游乐园约会",
    summary: "坐摩天轮",
    quote: "游乐园",
    ids: [1, 3],
    tags: ["date"],
    status: "record",
  };
  const json = (e = event) => JSON.stringify({ last: 2363, events: [e] });
  for (const e of [{ ids: [1, 5] }, { ids: [1, 9999] }, { tags: ["bad"] }, { quote: "没有说过" }])
    assert.throws(() => h.historyEvents(req, json({ ...event, ...e })));
  const { MemoryCalendar } = load("components/memory/memory-calendar.tsx");
  const render = () => React.createElement(MemoryCalendar, { ...scope, timeline: timeline.slice(0, 5) });
  await act(async () => root.render(render()));
  const find = (name) => [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  const click = async (b) => {
    assert.ok(b);
    await act(async () => {
      props(b).onClick();
      await tick();
    });
  };
  await click(document.querySelector('[aria-label="日历记忆设置"]'));
  await click(find("整理历史"));
  await click(find("返回"));
  assert.ok(find("标签与自动识别"));
  await click(find("整理历史"));
  await click(find("💗 约会"));
  const change = (el, value) => act(async () => props(el).onChange({ target: { value } }));
  const [ctx, out] = document.querySelectorAll('dialog input[type="number"]');
  await change(out, "4096");
  await change(ctx, "2000");
  await change(document.querySelectorAll('dialog input[type="date"]')[1], "2026-12-12");
  const scan = () => click(find("扫描历史"));
  await scan();
  assert.equal(confirmations, 0);
  assert.equal(calls, 0);
  await change(ctx, "200000");
  await scan();
  assert.equal(confirmations, 1);
  assert.equal(calls, 0);
  approve = true;
  for (response of [
    { content: json(), wasTruncated: true },
    { content: "[]" },
    { content: null, error: "network" },
  ]) {
    const before = calls;
    await scan();
    assert.equal(calls, before + 1);
    assert.deepEqual(cal.loadMemoryCalendar(scope).scans, {});
    assert.equal(cal.loadMemoryCalendar(scope).records.length, 0);
  }
  response = { content: json() };
  await scan();
  assert.equal(calls, 4);
  const saved = cal.loadMemoryCalendar(scope).records[0];
  assert.deepEqual(saved.sourceIds, [timeline[0].id, timeline[2].id]);
  assert.equal(saved.startTime, "09:06");
  assert.equal(saved.endTime, "09:31");
  assert.equal(h.splitEvent(saved, timeline).length, 2);
  assert.equal(cal.recallCalendar(scope, timeline, "来坐摩天轮吧", new Set()), "");
  assert.match(cal.recallCalendar(scope, timeline, "上次约会去了哪", new Set()), /坐摩天轮/);
  await scan();
  assert.equal(calls, 4);
  await act(async () => root.render(null));
  console.log(
    "PASS 2363 records, zero on cancel/overflow, one per confirmation, invalid/truncated/error rollback, folding, source validation and recall",
  );
}
async function voice() {
  const requests = [],
    played = [];
  mock("lib/tts-service.ts", {
    resolveVoiceConfig: (id) => id,
    synthesizeSpeech: async (text, id) => {
      requests.push([text, id]);
      return new Blob([text]);
    },
    playAudioBlobViaMediaElement: (blob) => {
      played.push(blob);
      return { abort() {}, promise: Promise.resolve() };
    },
  });
  mock("lib/facing-storage.ts", { changeFacingTurns: async (m) => m });
  mock("lib/media-cache-storage.ts", {
    storeMediaBlob: async () => "cache",
    loadMediaBlob: async (ref) => (ref === "cache" ? { blob: new Blob(["saved"]) } : null),
  });
  const { parseFacingReplyParts } = load("lib/facing-reply-format.ts");
  const { useFacingSpeech } = load("components/facing/use-facing-speech.ts");
  let speech;
  function Harness() {
    speech = useFacingSpeech(
      false,
      true,
      () => {},
      () => {},
    );
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  const marker = '【当时的场景：客厅】【当时在场角色ID：["demo-a"]】';
  const a = parseFacingReplyParts({ dialogue: marker + "（挥手）早呀。" });
  assert.equal(a.dialogue, "早呀。");
  assert.equal(a.action, "（挥手）");
  const b = parseFacingReplyParts({
    segments: [
      { type: "dialogue", text: "scene_id:demo" },
      { type: "dialogue", text: "走吧。<calendar_memory>[]</calendar_memory>" },
    ],
  });
  assert.equal(b.dialogue, "走吧。");
  const play = (text, speakerId = "a", audioRef) =>
    speech.play(
      { text, speakerId, role: "assistant", id: "t", audioRef },
      { id: "m", participantIds: ["a", "b"] },
      undefined,
      !!audioRef,
    );
  await act(async () => {
    for (const text of ["（挥手）", marker, "speaker_id:xyz", '{"scene_id":"a"}']) await play(text);
    await play("不在场", "x");
    assert.equal(requests.length, 0);
    await Promise.all([play(marker + "（挥手）早呀。"), play(marker + "（挥手）早呀。")]);
    await play(b.dialogue, "b");
    await play("我的游戏 ID 是 520。");
    await play("回放", "b", "cache");
    await play("回放", "b", "missing");
  });
  assert.deepEqual(requests, [
    ["早呀。", "a"],
    ["走吧。", "b"],
    ["我的游戏 ID 是 520。", "a"],
  ]);
  assert.equal(played.length, 4);
  console.log("PASS dialogue, actions, internal tags, cast, concurrent playback, cached/missing replay");
}
async function checks() {
  await load("lib/kv-db.ts").hydrateKvDb();
  const intro = load("lib/intro-mode.ts");
  assert.equal(intro.readIntro(), "classic");
  localStorage.setItem("momo.skipIntro", "1");
  assert.equal(intro.readIntro(), "off");
  for (const mode of ["classic", "bow", "off"]) {
    intro.saveIntro(mode);
    assert.equal(intro.readIntro(), mode);
  }
  const c = load("lib/calendar-occasions.ts");
  assert.equal(c.festivalList(2026).filter((x) => x.group === "二十四节气").length, 24);
  await c.changeConfig((x) => {
    x.policies.global = {
      active: true,
      aware: true,
      allow: ["chat"],
      individual: true,
      rules: { 七夕: { active: true, from: "12:00", to: "14:00" }, 冬至: { aware: true, active: false } },
    };
  });
  assert.deepEqual(c.todayNames(scope, "2026-08-19", "active", "12:10"), ["七夕"]);
  assert.deepEqual(c.todayNames(scope, "2026-08-19", "active", "14:00"), []);
  assert.deepEqual(c.todayNames(scope, "2026-12-22", "active", "12:00"), []);
  assert.match(c.awareness(scope, "2026-12-22"), /冬至/);
  await c.changeConfig((x) => {
    x.policies.demo = { active: false, aware: false, allow: ["chat"] };
  });
  assert.deepEqual(c.todayNames(scope, "2026-08-19", "active", "12:10"), []);
  console.log("PASS intro preferences, individual holidays, solar terms, time windows, overrides");
  await checkCalendar();
  await voice();
  await act(async () => root.unmount());
}
checks()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
