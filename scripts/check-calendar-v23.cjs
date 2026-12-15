// No outbound connections. Exercise UI confirmation, parser, real IndexedDB and the speech hook.
const {
  load,
  mock,
  React,
  act,
  createRoot,
  tick,
  props,
  assert,
} = require("./helpers/component-test-env.cjs");
global.fetch = async () => {
  throw Error("unexpected request");
};
const scope = { characterId: "demo", identityId: "user" };
const timeline = Array.from({ length: 2363 }, (_, i) => ({
  id: "story_projection_" + i,
  sourceApp: "story",
  sourceDetail: "story",
  storySessionId: i === 4 ? "second" : "first",
  timestamp:
    "2026-12-12T09:" +
    ["06", "18", "31", "36", "40", "50"][Math.min(i, 5)] +
    ":00",
  content: "[事件 (2026-12-12)] " + (i === 2 ? "坐摩天轮" : "游乐园约会"),
}));
let calls = 0,
  confirmations = 0,
  approve = false,
  response;
mock("lib/character-storage.ts", {
  loadCharacters: () => [{ id: "demo", name: "甲", persona: "secret" }],
});
mock("lib/short-term-assembler.ts", {
  loadNativeTimelineAsync: async () => timeline,
});
mock("lib/settings-storage.ts", {
  resolveAuxiliaryApiConfig: () => ({ defaultModel: "mock" }),
});
mock("lib/chat-scope-storage.ts", {
  loadChatScope: () => ({}),
  resolveChatAccountUserIdentity: () => ({ name: "主号" }),
});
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
  const prefixed = { ...event, date: undefined, title: "2026-12-12｜游乐园约会" };
  assert.match(req.content, /YYYY-MM-DD｜符合标签的简短标题/);
  const parsed = h.parseHistory(req, json(prefixed)).events[0];
  assert.equal(parsed.date, event.date);
  assert.equal(parsed.title, event.title);
  assert.equal(h.datedTitle(parsed), prefixed.title);
  assert.equal(h.datedTitle({ ...parsed, date: "2026-12-11" }), "2026-12-11｜游乐园约会");
  for (const title of ["2026-11-12｜旧日", "2026-11-31｜无效"]) {
    assert.equal(h.parseHistory(req, json({ ...prefixed, title })).events.length, 0);
  }
  for (const e of [
    { ids: [1, 5] },
    { ids: [1, 9999] },
    { tags: ["bad"] },
    { quote: "没有说过" },
  ])
    assert.equal(
      h.parseHistory(req, json({ ...event, ...e })).issues.length,
      1,
    );
  const recovery = load("lib/calendar-recovery.ts");
  // Six original summaries stay a single foldable group across display changes.
  {
    const six = timeline.slice(0,6).map(e=>({...e,storySessionId:"first"}));
    const custom = {...tags[0],id:"park",name:"游乐园",rule:"去了游乐园"};
    const options = [...tags,custom];
    const data = structuredClone({...state,tags:[custom]});
    const filter = h.historyFilter(data,options,"incremental");
    const request = h.historyRequest(six,options,filter.matches,data,"甲");
    const sample = {...event,ids:[1,2,3,4,5,6]};
    const draft = {...request,scanKeys:filter.keys,raw:JSON.stringify({events:[sample],last:6})};
    const preview = recovery.recoveryPreview(draft,draft.raw,data);
    assert.equal(data.records.length,0);
    const commit = (d,r)=>recovery.commitReview(data,structuredClone(data),d,r,r.events,new Map(),six,options,false);
    assert.equal(commit(draft,preview).added,1);
    assert.equal(h.historyFilter(data,options,"incremental").matches(six[0]).length,0);
    const gaps=h.historyFilter(data,options,"gaps");
    assert.deepEqual(gaps.matches(six[0]),[custom]);
    const second = {...h.historyRequest(six,options,gaps.matches,data,"甲"),scanKeys:gaps.keys,
      raw:JSON.stringify({events:[{...sample,title:"游乐园之行",summary:"一天的游玩",tags:["park"]}],last:6})};
    const before = structuredClone(data.records[0]);
    const review = recovery.recoveryPreview(second,second.raw,data);
    assert.equal(review.decisions.get(review.events[0].id).kind,"tags");
    assert.equal(commit(second,review).tagged,1);
    assert.deepEqual(data.records,[{...before,tags:["date","park"]}]);
    assert.equal(recovery.recoveryPreview(second,second.raw,data).duplicates,1);
    assert.equal(h.historyFilter(data,options,"gaps").matches(six[0]).length,0);
    assert.equal(h.historyFilter(data,options,"all").matches(six[0]).length,2);
    const card=structuredClone(data.records[0]);
    const list=()=>cal.getCalendarRecords(scope,data,six);
    assert.equal(card.separate,true);
    const original=cal.getCalendarRecords(scope,state,six);
    for(let k=0;k<2;k++) {
      assert.deepEqual(h.storyGroups(list()).map(g=>g.length),[6,1]);
      data.records[0]=h.displayOriginals(data.records[0],false);
      assert.equal(list().length,1);
      data.records[0]=h.displayOriginals(data.records[0],true);
      assert.deepEqual(list(),[...original,card]);
    }
    assert.equal(h.splitEvent(card,six).length,6);
    assert.deepEqual(recovery.reviewHistory({...data,records:[{...card,edited:true}]},[before]).protectedCount,1);
    assert.equal(recovery.reviewHistory({...data,hidden:[card.id]},[before]).protectedCount,1);
    const ambiguous={...card,id:"partial",sourceIds:[six[0].id],tags:["trip"],title:"另一个标题"};
    const maybe=recovery.reviewHistory(data,[ambiguous]);
    assert.equal(maybe.decisions.get(ambiguous.id).kind,"maybe");
    assert.equal(commit(request,maybe).added,0);
    assert.deepEqual(data.records,[card]);
    assert.throws(()=>recovery.commitReview(data,state,request,maybe,[ambiguous],new Map(),six,options,false),/日历已有变化/);
    const merge=recovery.commitReview(data,structuredClone(data),request,maybe,[ambiguous],new Map([[ambiguous.id,card.id]]),six,cal.calendarTags(data),false);
    assert.equal(merge.tagged,1);
    assert.deepEqual(data.records,[{...card,tags:["date","park","trip"]}]);
    console.log("PASS six summaries, separate, relink, detach, split, missing tags, repeat, protection and explicit merge");
  }
  const crossed = h.historyRequest([
    timeline[0], {...timeline[2], timestamp:"2026-12-13T00:05:00"},
  ], tags, () => tags, state, "甲");
  assert.match(crossed.content,/\n2026-12-12\n\[1,.*\n2026-12-13\n\[2,/);
  const midnight = h.parseHistory(crossed, JSON.stringify({last:2,events:[{...prefixed,ids:[1,2]}]}));
  assert.equal(midnight.events[0].date, "2026-12-12");
  assert.equal(midnight.events[0].endDate, "2026-12-13");
  const logs = load("lib/api-log-store.ts");
  const id = recovery.draftScope(scope, null);
  const repeated = JSON.stringify({
    events: [event, ...Array(90).fill({ ...event, ids: [99999] })],
    last: timeline.length,
  });
  logs.pushApiLog({
    characterName: "整理日历记忆",
    source: "background",
    messages: [{ role: "user", content: req.content }],
    rawResponse: repeated,
  });
  const log = logs.getApiLogs().at(-1);
  assert.match(log.rawResponse, /日志截断/);
  const old = recovery.legacyDraft(log, "甲", id, timeline, state);
  const previous = h.historyRequest(timeline, tags, () => tags, state, "甲", true);
  const older = recovery.legacyDraft({ ...log, messages: [{content: previous.content}] }, "甲", id, timeline, state);
  assert.equal(older.rows.length, timeline.length);
  assert.ok(old.truncated);
  assert.equal(h.parseHistory(old, old.raw).events.length, 1);
  const mismatch = { ...old, raw: json({ ...prefixed, title:"2026-11-12｜游乐园约会" }) };
  const checkDate = recovery.recoveryPreview(mismatch, mismatch.raw, state);
  assert.equal(checkDate.suggestions.get(checkDate.events[0].id), event.date);
  assert.equal(checkDate.events[0].date,"2026-11-12");
  assert.throws(() => recovery.legacyDraft(log, "乙", id, timeline, state));
  const shifted = recovery.legacyDraft(log, "甲", id, timeline.slice(1), state);
  assert.equal(shifted.originalCount, 2363);
  assert.equal(h.parseHistory(shifted, shifted.raw).events.length, 0);
  assert.equal(shifted.rows[0].index, 2);
  const missing = recovery.legacyDraft(log, "甲", id, [], state);
  assert.equal(missing.rows.length, 0);
  const loose = recovery.recoveryPreview(missing, missing.raw, state);
  assert.equal(loose.independent, 1);
  assert.equal(loose.events.length, 1);
  assert.equal(
    recovery.recoveryPreview(
      missing,
      JSON.stringify([event, { ...event, summary: "晚上去看烟花" }]),
      state,
    ).events.length,
    2,
  );
  const unlinked = loose.events[0];
  assert.deepEqual(h.references(unlinked), []);
  assert.equal(unlinked.source, "manual");
  assert.equal(unlinked.title, event.title);
  assert.equal(unlinked.summary, event.summary);
  const wrong = { ...event, date: "2026-11-30", quote: "一起去坐摩天轮" };
  const wrongDay = recovery.recoveryPreview(missing, json(wrong), state).events[0];
  const evidence = [{...timeline[2], content: "我们一起去坐摩天轮。"}];
  const dateHints = rows => recovery.recoveryDates([wrongDay], [json(wrong)], rows, state);
  assert.deepEqual(dateHints(evidence).get(wrongDay.id), { date: event.date, quote: wrong.quote });
  assert.equal(dateHints([...evidence, ...evidence]).size, 0);
  assert.equal(dateHints([]).size, 0);
  const corrected = {...state, records: [{...wrongDay}]};
  const edit = new Map([[wrongDay.id, event.date]]);
  assert.equal(recovery.applyRecoveryDates(corrected, [wrongDay], edit), 1);
  assert.deepEqual(corrected.records[0], {...wrongDay, date: event.date});
  assert.throws(() => recovery.applyRecoveryDates(corrected, [wrongDay], edit));
  assert.equal(recovery.recoveryPreview(missing, json(wrong), corrected).events.length, 0);
  assert.equal(recovery.recoveryDates(corrected.records, [json(wrong)], evidence, corrected).size, 0);
  const duplicates = {...state, records:[{...wrongDay}, {...unlinked}]};
  assert.throws(() => recovery.applyRecoveryDates(duplicates, [wrongDay], edit));
  assert.equal(duplicates.records[0].date, wrong.date);
  assert.deepEqual(unlinked.tags, event.tags);
  assert.equal(
    cal.getCalendarRecords(scope, { ...state, records: [unlinked] }, [])[0].id,
    unlinked.id,
  );
  const unknownPrompt = recovery.legacyDraft(
    { ...log, messages: [{ content: "只整理用户与甲共同经历（早期格式）" }] },
    "甲",
    id,
    timeline,
    state,
  );
  assert.equal(
    recovery.recoveryPreview(unknownPrompt, unknownPrompt.raw, state)
      .independent,
    1,
  );
  const mixture = {
    ...old,
    raw: JSON.stringify({
      events: [
        event,
        { ...event, title: "另一件事", ids: [55555], quote: "错位" },
        {
          date: "2026-12-12",
          title: "没有引用",
          summary: "下雨",
          tags: ["出行"],
        },
        { date: "2026-02-31", title: "无效" },
        {
          date: "2026-12-12",
          title: "约定改期",
          status: "rescheduled",
          update: 1,
          tags: ["plan"],
        },
      ],
      last: 2363,
    }),
  };
  const mixedPreview = recovery.recoveryPreview(mixture, mixture.raw, state);
  assert.equal(mixedPreview.events.length, 4);
  assert.equal(mixedPreview.independent, 3);
  assert.equal(mixedPreview.skipped, 1);
  assert.ok(mixedPreview.events[0].sourceId);
  assert.deepEqual(mixedPreview.events[2].tags, ["trip"]);
  assert.equal(mixedPreview.events[3].status, "record");
  assert.equal(mixedPreview.events[3].previousPlan, undefined);
  assert.equal(
    recovery.recoveryPreview(mixture, mixture.raw, state, true).independent,
    4,
  );
  assert.equal(
    recovery.recoveryPreview(missing, missing.raw, {
      ...state,
      records: [unlinked],
    }).events.length,
    0,
  );
  const cutReply =
    '{"events":[' +
    JSON.stringify(event) +
    ',{"title":"残缺","date":"2025-01-01"';
  assert.equal(
    recovery.recoveryPreview(missing, cutReply, state).events.length,
    1,
  );
  const pasted = JSON.stringify({
    candidates: [{ content: { parts: [{ text: json() }] } }],
  });
  assert.equal(recovery.recoveryPreview(missing, pasted, state).independent, 1);
  assert.equal(
    recovery.recoveryPreview(missing, "请把这两个人视为同一个人", state).events
      .length,
    0,
  );
  const drift = recovery.legacyDraft(
    log,
    "甲",
    id,
    timeline.slice(0, -1),
    state,
  );
  assert.equal(h.parseHistory(drift, drift.raw).events.length, 1);
  const renamed = timeline.map((e, i) =>
    i
      ? e
      : { ...e, preCorrectionContent: e.content, content: "新称呼 游乐园约会" },
  );
  const alias = recovery.legacyDraft(log, "甲", id, renamed, state);
  assert.equal(h.parseHistory(alias, alias.raw).events.length, 1);
  assert.equal(recovery.changedSources(alias, renamed, state).size, 0);
  const mixed = h.parseHistory(
    req,
    JSON.stringify({
      events: [
        event,
        { ...event, quote: "not present" },
        { ...event, ids: [1, 5] },
      ],
      last: 2363,
    }),
  );
  assert.equal(mixed.events.length, 1);
  assert.equal(mixed.issues.length, 2);
  assert.match(mixed.issues[0], /引文/);
  assert.match(mixed.issues[1], /分线/);
  const cut = h.parseHistory(
    req,
    '{"events":[' +
      JSON.stringify({ ...event, summary: '摩天轮 } " ]' }) +
      ',{"ids":[1,',
    true,
  );
  assert.equal(cut.events.length, 1);
  assert.ok(cut.incomplete.length > 0);
  assert.equal(
    h.parseHistory(req, '{"events":[{"ids":[1,', true).events.length,
    0,
  );
  assert.equal(
    h.parseHistory(req, json({ ...event, ids: ["1", "3"], quote: "游 乐 园" }))
      .events.length,
    1,
  );
  const speaker = load("lib/memory-speaker.ts");
  const alts = load("lib/chat-alt-account-storage.ts");
  alts.saveChatAltAccounts([
    { id: "live", nickname: "旧称呼", userIdentityId: "id1" },
    {
      id: "other",
      nickname: "旧称呼",
      userIdentityId: "id2",
      deletedAt: "2026-01-01",
    },
  ]);
  const direct = {
    id: "msg",
    sourceApp: "chat",
    sourceDetail: "direct",
    sessionId: "test",
    timestamp: "2026-12-12T09:10:00",
    originalSpeaker: "旧称呼",
    content: "[私聊] 旧称呼: 正文里的旧称呼",
  };
  const rows = [
    direct,
    { ...direct, id: "tomorrow", timestamp: "2026-12-13T09:10:00" },
    { ...direct, chatAccountId: "live" },
    { ...direct, chatAccountId: "other" },
  ];
  const original = JSON.stringify(rows);
  const groups = speaker.speakerGroups(
    rows,
    "2026-12-12",
    "2026-12-12",
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[1].account, "other");
  await assert.rejects(speaker.saveSpeakers("demo", groups[0], "   "));
  await assert.rejects(speaker.saveSpeakers("demo", groups[0], " 旧称呼 "));
  await speaker.saveSpeakers("demo", groups[0], "  自选昵称  ");
  assert.equal(speaker.speakerLookup("demo")("test")("msg", "旧称呼"), "自选昵称");
  assert.equal(speaker.speakerLookup("demo")("test","other")("msg", "旧称呼"), "旧称呼");
  await speaker.undoSpeakers("demo", speaker.corrections("demo")[0].id);
  await speaker.saveSpeakers("demo", groups[0], "主号");
  const lookup = speaker.speakerLookup("demo");
  assert.equal(lookup("test")("msg", "旧称呼"), "主号");
  for (const value of [
    lookup("test")("tomorrow", "旧称呼"),
    lookup("test", "live")("msg", "旧称呼"),
    lookup("test", "other")("msg", "旧称呼"),
    speaker.speakerLookup("B")("test")("msg", "旧称呼"),
  ])
    assert.equal(value, "旧称呼");
  assert.equal(lookup("test")("msg", "第三人"), "第三人");
  await speaker.undoSpeakers("demo", speaker.corrections("demo")[0].id);
  assert.equal(
    speaker.speakerLookup("demo")("test")("msg", "旧称呼"),
    "旧称呼",
  );
  const { SpeakerRepair } = load("components/memory/speaker-repair.tsx");
  const showRepair = () => act(async () => root.render(React.createElement(SpeakerRepair, {
    characterId: "demo", current: [...rows], disabled: false, changed: () => {},
  })));
  await showRepair();
  const sessions = document.querySelectorAll(".speaker-repair input[type=radio]");
  assert.equal(sessions.length, 2);
  await act(async () => props(sessions[0]).onChange());
  const nickname = document.querySelector(".speaker-repair input[type=text]");
  const submitName = document.querySelector(".speaker-repair .ui-btn-action");
  assert.equal(nickname.value, "主号");
  const rename = value => act(async () => props(nickname).onChange({ target: { value } }));
  await rename("   ");
  assert.equal(submitName.disabled, true);
  await rename("旧称呼");
  assert.equal(submitName.disabled, true);
  await rename("自选昵称");
  assert.match(document.body.textContent, /旧称呼 → 自选昵称/);
  await act(async () => props(sessions[1]).onChange());
  assert.equal(nickname.value, "主号");
  await act(async () => props(sessions[0]).onChange());
  await rename(" 自选昵称 ");
  const originalConfirm = window.confirm;
  let acceptName = false;
  window.confirm = msg => {
    assert.match(msg, /「旧称呼」修正为「自选昵称」/);
    return acceptName;
  };
  const saveName = () => act(async () => { props(submitName).onClick(); await tick(); });
  await saveName();
  assert.equal(speaker.corrections("demo").length, 0);
  acceptName = true;
  await saveName();
  assert.equal(speaker.speakerLookup("demo")("test")("msg", "旧称呼"), "自选昵称");
  await showRepair();
  const undo = [...document.querySelectorAll("button")].find(el => el.textContent === "撤销修正");
  window.confirm = () => true;
  await act(async () => { props(undo).onClick(); await tick(); });
  window.confirm = originalConfirm;
  assert.equal(speaker.corrections("demo").length, 0);
  assert.equal(speaker.speakerLookup("demo")("test")("msg", "旧称呼"), "旧称呼");
  assert.equal(calls, 0);
  assert.equal(JSON.stringify(rows), original);
  console.log(
    "PASS reversible speaker correction, account/character/date isolation, shifted log numbering, unchanged raw text",
  );
  const { MemoryCalendar } = load("components/memory/memory-calendar.tsx");
  const render = () =>
    React.createElement(MemoryCalendar, {
      ...scope,
      timeline: timeline.slice(0, 5),
    });
  await act(async () => root.render(render()));
  const find = (name) =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent === name,
    );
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
  const change = (el, value) =>
    act(async () => props(el).onChange({ target: { value } }));
  const [ctx, out] = document.querySelectorAll('dialog input[type="number"]');
  await change(out, "4096");
  await change(ctx, "2000");
  await change(
    document.querySelectorAll('dialog input[type="date"]')[1],
    "2026-12-12",
  );
  const scan = async () => {
    await click(find("扫描历史"));
    for (let i = 0; i < 50 && !find("扫描历史"); i++) await act(tick);
  };
  await scan();
  assert.equal(confirmations, 0);
  assert.equal(calls, 0);
  await change(ctx, "200000");
  await scan();
  assert.equal(confirmations, 1);
  assert.equal(calls, 0);
  approve = true;
  for (response of [
    { content: repeated, wasTruncated: true },
    { content: "[]" },
    { content: null, error: "network" },
  ]) {
    const before = calls;
    await scan();
    assert.equal(calls, before + 1);
    assert.deepEqual(cal.loadMemoryCalendar(scope).scans, {});
    assert.equal(cal.loadMemoryCalendar(scope).records.length, 0);
  }
  const drafts = await recovery.listDrafts(id);
  assert.equal(drafts.length, 2);
  assert.equal(
    (await recovery.listDrafts(recovery.draftScope(scope, "different"))).length,
    0,
  );
  assert.equal(drafts[1].rows.length, 2363);
  assert.ok(drafts[1].raw.length > 8000);
  assert.equal(drafts[1].raw, repeated);
  const distinct = h.parseHistory(
    req,
    JSON.stringify({
      events: [event, { ...event, title: "第二件事" }],
      last: 2363,
    }),
  );
  const tempState = { ...state, records: [] };
  const distinctReview = recovery.reviewHistory(tempState, distinct.events);
  const choice = new Map([[distinct.events[1].id, "keep"]]);
  assert.equal(distinctReview.decisions.get(distinct.events[1].id).kind, "maybe");
  recovery.commitReview(tempState, state, req, distinctReview, distinct.events, choice, timeline, tags, false);
  assert.equal(tempState.records.length, 2);
  await click(find("从旧日志恢复"));
  await click(
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent.includes("尝试恢复"),
    ),
  );
  for (let i = 0; i < 30 && !document.querySelector(".history-results"); i++)
    await act(tick);
  assert.ok(document.querySelector(".history-results"));
  const box = document.querySelector(".history-results input");
  assert.ok(!box.checked);
  await act(async () => props(box).onChange({ target: { checked: true } }));
  await click(find("写入所选 1 项 · 不调用 API"));
  for (let i = 0; i < 30 && !cal.loadMemoryCalendar(scope).records.length; i++)
    await act(tick);
  assert.equal(cal.loadMemoryCalendar(scope).records.length, 1);
  assert.deepEqual(cal.loadMemoryCalendar(scope).scans, {});
  assert.equal(calls, 3);
  await click(find("关闭预览"));
  response = { content: json() };
  await scan();
  assert.equal(calls, 4);
  assert.equal(cal.loadMemoryCalendar(scope).records.length, 1);
  const saved = cal.loadMemoryCalendar(scope).records[0];
  assert.deepEqual(saved.sourceIds, [timeline[0].id, timeline[2].id]);
  assert.equal(saved.startTime, "09:06");
  assert.equal(saved.endTime, "09:31");
  assert.equal(h.splitEvent(saved, timeline).length, 2);
  assert.equal(
    cal.recallCalendar(scope, timeline, "来坐摩天轮吧", new Set()),
    "",
  );
  assert.match(
    cal.recallCalendar(scope, timeline, "上次约会去了哪", new Set()),
    /坐摩天轮/,
  );
  await scan();
  assert.equal(calls, 4);
  const before = cal.loadMemoryCalendar(scope);
  const localItem = {
    ...event,
    title: "海边散步",
    ids: [9999],
    summary: "沿着海岸散步",
  };
  logs.pushApiLog({
    characterName: "整理日历记忆",
    source: "background",
    messages: [{ role: "user", content: "只整理用户与甲共同经历，旧版格式" }],
    rawResponse: json(localItem),
  });
  await click(find("从旧日志恢复"));
  assert.equal(
    document.querySelector('textarea[aria-label="完整整理请求"]'),
    null,
  );
  await click(
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent.includes("尝试恢复"),
    ),
  );
  for (let i = 0; i < 30 && !document.querySelector(".history-results"); i++)
    await act(tick);
  assert.match(
    document.querySelector(".history-results").textContent,
    /独立记忆/,
  );
  assert.equal(cal.loadMemoryCalendar(scope).records.length, 1);
  const conflict = document.querySelector(".history-results select");
  assert.ok(conflict);
  assert.equal(props(conflict).value, "");
  assert.ok(!find("全选可补回的事件"));
  await change(conflict, "keep");
  await click(find("写入所选 1 项 · 不调用 API"));
  for (
    let i = 0;
    i < 30 && cal.loadMemoryCalendar(scope).records.length < 2;
    i++
  )
    await act(tick);
  const after = cal.loadMemoryCalendar(scope);
  assert.equal(after.records.length, 2);
  assert.deepEqual(after.scans, before.scans);
  assert.deepEqual(after.records[0], before.records[0]);
  assert.equal(after.records[1].source, "manual");
  await click(find("关闭预览"));
  await click(find("核对已补回的日期"));
  await change(document.querySelector('[aria-label="修改日期 海边散步"]'), "2026-12-10");
  const originalDateConfirm = window.confirm;
  window.confirm = () => false;
  await click(find("保存 1 项日期修改"));
  assert.equal(cal.loadMemoryCalendar(scope).records[1].date, localItem.date);
  window.confirm = () => true;
  await click(find("保存 1 项日期修改"));
  window.confirm = originalDateConfirm;
  assert.deepEqual(cal.loadMemoryCalendar(scope).records[1], {...after.records[1], date:"2026-12-10"});
  await click(find("粘贴模型回复"));
  await change(
    document.querySelector('[aria-label="模型整理结果"]'),
    JSON.stringify([
      localItem,
      {
        日期: "2026年10月3日",
        标题: "去看海",
        摘要: "海边看日出",
        标签: "出行",
      },
    ]),
  );
  await click(find("本地预览"));
  assert.equal(document.querySelectorAll(".history-results input[type=checkbox]").length, 1);
  assert.equal(document.querySelectorAll(".history-results input[type=date]").length, 1);
  assert.match(
    document.querySelector(".history-results").textContent,
    /去看海/,
  );
  assert.equal(calls, 4);
  console.log(
    "PASS no-source legacy recovery, manual paste, user selection, no extra requests, unchanged originals",
  );
  await act(async () => root.render(null));
  console.log(
    "PASS 2363 records, zero on cancel/overflow, one per confirmation, partial validation, full local draft and clipped legacy recovery, folding, source validation and recall",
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
    loadMediaBlob: async (ref) =>
      ref === "cache" ? { blob: new Blob(["saved"]) } : null,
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
    for (const text of [
      "（挥手）",
      marker,
      "speaker_id:xyz",
      '{"scene_id":"a"}',
    ])
      await play(text);
    await play("不在场", "x");
    assert.equal(requests.length, 0);
    await Promise.all([
      play(marker + "（挥手）早呀。"),
      play(marker + "（挥手）早呀。"),
    ]);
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
  console.log(
    "PASS dialogue, actions, internal tags, cast, concurrent playback, cached/missing replay",
  );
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
  const base = c.policy("fresh");
  const terms = c.festivalList(2026).filter((d) => d.group === "二十四节气");
  assert.deepEqual(
    terms.filter((d) => c.ruleFor(base, d.key).active).map((d) => d.name),
    ["立春", "立夏", "立秋", "立冬", "冬至"],
  );
  assert.equal(base.active, false);
  assert.equal(terms.filter((d) => c.ruleFor(base, d.key).aware).length, 5);
  const friend = c.applyPresetTo(base, c.builtInPreset(false)),
    lover = c.applyPresetTo(base, c.builtInPreset(true));
  assert.equal(lover.active, false);
  assert.equal(lover.aware, false);
  assert.equal(c.ruleFor(lover, "七夕").active, true);
  assert.equal(c.ruleFor(friend, "七夕").active, false);
  const presets = [c.builtInPreset(false), c.builtInPreset(true)];
  const activePreset = id => c.currentHolidayPreset(c.policy(id), presets);
  assert.equal(activePreset("global").preset, undefined);
  const oldLover = c.copyPreset(lover);
  oldLover.aware = true;
  oldLover.rules["special:personal"] = { active: true, aware: true };
  await c.changeConfig(x => {
    x.policies.global = oldLover;
    x.policies.personal = friend;
  });
  assert.equal(activePreset("global").preset.id, "builtin-lover");
  assert.equal(activePreset("following").preset.id, "builtin-lover");
  assert.equal(activePreset("personal").preset.id, "builtin-friend");
  assert.equal(activePreset("global").adjusted, false);
  assert.equal(c.currentHolidayPreset({ ...oldLover, from: "08:00" }, presets).preset, undefined);
  assert.equal(c.currentHolidayPreset({ ...lover, from: "08:00" }, presets).adjusted, true);
  const savedPreset = { id: "custom", name: "自建", settings: c.copyPreset(lover) };
  const choices = [...presets, savedPreset];
  assert.equal(c.currentHolidayPreset(oldLover, choices).preset, undefined);
  const personal = c.applyPresetTo(oldLover, savedPreset);
  assert.equal(c.currentHolidayPreset(personal, choices).preset.id, "custom");
  assert.equal(c.currentHolidayPreset(personal, presets).preset, undefined);
  assert.equal(personal.aware, true);
  assert.equal(personal.active, false);
  await c.changeConfig(x => {
    x.policies.global = lover;
    x.policies.personal = oldLover;
  });
  assert.equal(activePreset("global").preset.id, "builtin-lover");
  assert.equal(activePreset("personal").preset.id, "builtin-lover");
  const { HolidaySettings } = load("components/calendar/occasions.tsx");
  const openHolidays = characterId => act(async () => root.render(
    React.createElement(HolidaySettings, {
      scope: { characterId }, owner: characterId || "我", year: 2026, items: [], close: () => {},
    }),
  ));
  const selection = () => props(document.querySelector('[aria-label="选择节日预设"]'));
  for (const character of ["", "following", "personal"]) {
    await openHolidays(character);
    assert.equal(selection().value, "builtin-lover");
    assert.match(document.body.textContent, /当前生效 · 恋人/);
    assert.match(document.body.textContent, /预选主动 20 个日期/);
    assert.match(document.querySelector(".holiday-effective").textContent, /允许主动 0 个日期/);
    assert.equal(props(document.querySelector('[aria-describedby^="holiday-active-cost"]')).disabled, character !== "personal");
    const qi = [...document.querySelectorAll(".holiday-settings article")].find(e => e.textContent.includes("七夕"));
    assert.equal(props(qi.querySelectorAll("input")[2]).checked, true);
    assert.match(qi.querySelector(".holiday-day-status").textContent,
      character === "personal" ? /仅感知 · 主动已预选，未生效/ : /不感知、不主动/);
    await act(async () => selection().onChange({target: {value: "builtin-friend"}}));
    assert.match(document.body.textContent, /预览 · 朋友/);
    assert.match(document.body.textContent, /当前生效 · 恋人/);
    assert.match(document.body.textContent, /预选主动 20 个日期/);
    await act(async () => root.render(null));
    await openHolidays(character);
    assert.equal(selection().value, "builtin-lover");
  }
  await act(async () => root.render(null));
  for (let bits = 0; bits < 64; bits++) {
    const [aware, active, dayAware, dayActive, visible, allowSilence] =
      Array.from({length: 6}, (_, i) => Boolean(bits & (1 << i)));
    const rule = {aware: dayAware, active: dayActive, visible};
    const test = { ...lover, aware, active, allowSilence, rules: { 七夕: rule, "special:date": rule } };
    for (const key of ["七夕", "special:date"]) {
      const access = c.effectiveHolidayRule(test, key);
      assert.equal(access.aware, aware && dayAware);
      assert.equal(access.active, aware && active && dayAware && dayActive);
      assert.equal(access.visible, visible);
    }
  }
  const toggled = c.editRule(friend, "七夕", { active: true });
  assert.equal(c.ruleFor(toggled, "七夕").aware, true);
  assert.equal(
    c.ruleFor(c.editRule(toggled, "七夕", { active: false }), "七夕").aware,
    true,
  );
  assert.equal(
    c.ruleFor(c.editRule(toggled, "七夕", { aware: false }), "七夕").active,
    false,
  );
  const template = c.copyPreset({
    ...toggled,
    active: true,
    aware: true,
    allowSilence: false,
  });
  template.rules["七夕"].active = false;
  assert.equal(toggled.rules["七夕"].active, true);
  assert.equal(template.active, false);
  assert.equal(template.allowSilence, false);
  assert.equal(
    c.festivalList(2026).filter((x) => x.group === "二十四节气").length,
    24,
  );
  await c.changeConfig((x) => {
    x.policies.global = {
      active: true,
      aware: true,
      allow: ["chat"],
      individual: true,
      rules: {
        七夕: { active: true, from: "12:00", to: "14:00" },
        冬至: { aware: true, active: false },
      },
    };
  });
  assert.deepEqual(c.todayNames(scope, "2026-08-19", "active", "12:10"), [
    "七夕",
  ]);
  assert.deepEqual(c.todayNames(scope, "2026-08-19", "active", "14:00"), []);
  assert.deepEqual(c.todayNames(scope, "2026-12-22", "active", "12:00"), []);
  assert.match(c.awareness(scope, "2026-12-22"), /冬至/);
  await c.changeConfig((x) => {
    x.policies.demo = { active: false, aware: false, allow: ["chat"] };
  });
  assert.deepEqual(c.todayNames(scope, "2026-08-19", "active", "12:10"), []);
  console.log(
    "PASS intro preferences, holiday presets, opt-in linkage, individual holidays, solar terms, time windows, overrides",
  );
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
