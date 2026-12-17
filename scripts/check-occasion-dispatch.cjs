// In-memory stand-ins for every delivery channel and the calendar API.
const { load, mock, assert } = require("./helpers/component-test-env.cjs");
async function main() {
  const kv = load("lib/kv-db.ts");
  await kv.hydrateKvDb();
  const oldDate = Date;
  let now = +new oldDate(2026, 4, 20, 12);
  global.Date = class extends oldDate {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  };
  Object.defineProperty(document, "visibilityState", { value: "visible" });
  let session,
    action,
    requests = 0,
    instruction = "";
  const delivered = [];
  mock("lib/character-storage.ts", {
    loadCharacters: () => [
      { id: session.contactId, name: "甲", persona: "测试" },
    ],
  });
  mock("lib/chat-storage.ts", {
    loadChatSessions: () => [session],
    pushChatMessage: (m) => delivered.push(m.mediaType || "chat"),
  });
  mock("lib/chat-scope-storage.ts", {
    sessionMatchesChatScope: () => true,
    characterMatchesChatScope: () => true,
    resolveChatAccountUserIdentity: () => ({ id: "me" }),
  });
  mock("lib/settings-storage.ts", {
    loadBindingConfig: () => ({}),
    resolveBinding: () => ({ apiConfigId: "test" }),
    loadApiConfigs: () => [{ id: "test" }],
  });
  mock("lib/chat-engine.ts", {
    sendLLMRequest: async (api, preset, messages) => {
      instruction = messages[0].content;
      requests++;
      if (action === "revoke") session.isMuted = true;
      return JSON.stringify({
        action: action === "revoke" ? "chat" : action,
        text: "节日",
      });
    },
  });
  mock("lib/moments-storage.ts", {
    hydrateMomentsStorage: async () => {},
    addMomentPost: () => delivered.push("moment"),
  });
  mock("lib/facing-storage.ts", {
    loadFacingMeetings: () => [{}],
    facingDefaultMeeting: () => ({}),
    changeFacingTurns: async (m, fn) => {
      assert.equal(fn([])[0].role, "assistant");
      delivered.push("offline");
    },
  });
  mock("lib/memory-calendar.ts", {
    loadMemoryCalendar: () => ({ records: [], hidden: [] }),
  });
  const c = load("lib/calendar-occasions.ts"),
    a = load("lib/occasion-interaction.ts");
  const testScope = { characterId: "gated", identityId: "me" };
  session = { id: "gated", contactId: "gated" };
  action = "chat";
  for (const [aware, active, dayAware, dayActive] of [
    [false, false, true, true],
    [true, false, true, true],
    [false, true, true, true],
    [true, true, false, false],
    [true, true, true, false],
    [true, true, false, true],
  ]) {
    await c.changeConfig(x => {
      x.policies.global = { ...c.builtInPreset(true).settings, aware, active,
        rules: { "520": { aware: dayAware, active: dayActive } } };
    });
    assert.equal(!!c.awareness(testScope, "2026-05-20"), aware && dayAware);
    await a.tickOccasions();
    assert.equal(requests, 0);
    assert.equal(delivered.length, 0);
  }
  assert.equal(kv.kvGet("ai_phone_occasion_runs_v1"), null);
  await c.changeConfig((x) => {
    x.policies.global = {
      active: true,
      aware: true,
      individual: true,
      rules: { 520: { active: true, aware: true } },
      allow: Object.keys(c.permissions),
    };
  });
  for (action of [
    "chat",
    "moment",
    "gift",
    "invite",
    "offline",
    "silent",
    "revoke",
  ]) {
    session = { id: action, contactId: action };
    await Promise.all([a.tickOccasions(), a.tickOccasions()]);
    now += 120000;
    await a.tickOccasions();
  }
  assert.deepEqual(delivered, [
    "chat",
    "moment",
    "gift",
    "meeting_invite",
    "offline",
  ]);
  assert.equal(requests, 7);
  // An existing session with no conversation today. Awareness alone never invokes the calendar model.
  session = { id: "quiet", contactId: "quiet" };
  action = "silent";
  const scope = { characterId: "quiet", identityId: "me" };
  now = +new oldDate(2026, 7, 19, 12, 5);
  await c.changeConfig((x) => {
    x.policies.quiet = {
      active: false,
      aware: true,
      individual: true,
      allow: ["chat"],
      rules: {
        七夕: { active: true, from: "12:00", to: "14:00" },
        冬至: { aware: true, active: false },
      },
    };
  });
  assert.match(c.awareness(scope, "2026-08-19"), /七夕/);
  await a.tickOccasions();
  assert.equal(requests, 7);
  now = +new oldDate(2026, 7, 19, 12, 10);
  await c.changeConfig((x) => {
    x.policies.quiet.active = true;
    x.policies.quiet.aware = true;
    x.policies.quiet.rules["七夕"].from = "12:15";
  });
  assert.match(c.awareness(scope, "2026-08-19"), /七夕/);
  await a.tickOccasions();
  assert.equal(requests, 7);
  now = +new oldDate(2026, 7, 19, 12, 15);
  await a.tickOccasions();
  assert.equal(requests, 8);
  assert.equal(delivered.length, 5);
  now += 120000;
  await a.tickOccasions();
  assert.equal(requests, 8);
  for (const date of [
    new oldDate(2026, 7, 20, 12, 15),
    new oldDate(2026, 11, 22, 12, 15),
  ]) {
    now = +date;
    await a.tickOccasions();
    assert.equal(requests, 8);
  }
  assert.match(instruction, /或沉默/);
  now = +new oldDate(2026, 11, 25, 13);
  await c.changeConfig((x) => {
    x.policies.quiet.allowSilence = false;
    x.policies.quiet.rules["圣诞节"] = { active: true, aware: true };
  });
  action = "chat";
  await a.tickOccasions();
  assert.match(instruction, /不得沉默/);
  assert.equal(requests, 9);
  assert.equal(delivered.length, 6);
  console.log(
    "PASS no private chat, opted-in date and time, silent decision once, no daily call",
  );
  console.log(
    "PASS simulated dispatch, silence, mid-request mute and concurrency",
  );
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
