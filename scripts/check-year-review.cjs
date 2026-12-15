// Offline regression. Synthetic content lives only in fake-indexeddb.
const { assert, load, mock } = require("./helpers/component-test-env.cjs");
async function main() {
  global.fetch = () => {
    throw Error("Network must not be used");
  };
  await load("lib/kv-db.ts").hydrateKvDb();
  await load("lib/settings-db.ts").hydrateSettingsDb();
  const requests = [];
  let fail = "";
  mock("lib/api-helpers.ts", {
    simpleLLMCall: async (_api, messages, options) => {
      const data = JSON.parse(messages[1].content);
      requests.push({ label: options.label, data });
      if (fail) return { content: null, error: fail };
      return {
        content: JSON.stringify({
          pages: Object.fromEntries(data.页面.map((p) => [p.id, options.label + p.id])),
          letter: "来信 " + options.label,
        }),
      };
    },
  });
  const core = load("lib/year-review.ts");
  const html = load("lib/year-review-html.ts");
  const service = load("lib/year-review-service.ts");
  const settings = load("lib/settings-storage.ts");
  settings.saveApiConfigs([
    { id: "fake", name: "test", baseUrl: "https://test.invalid", apiKey: "never-in-export", defaultModel: "mock" },
  ]);
  const binding = settings.loadBindingConfig();
  binding.globalDefaults.apiConfigId = "fake";
  settings.saveBindingConfig(binding);
  const name = "阿沐</script><img src=x onerror=alert(1)>";
  load("lib/character-storage.ts").saveCharacters([
    { id: "a", name, persona: "老师，隐藏设定", createdAt: "", updatedAt: "", avatar: null },
  ]);
  const cal = load("lib/memory-calendar.ts");
  const scope = service.currentScope("a");
  const item = (id, date, tags, extra = {}) => ({
    id,
    date,
    tags,
    source: "manual",
    status: "record",
    title: "片段" + id,
    ...extra,
  });
  const list = [
    item("prior", "2023-06-01", ["meet"]),
    item("1", "2024-02-28", ["meet", "chat", "hike"]),
    item("2", "2024-02-28", ["meet", "chat", "hike"], { important: true }),
    item("3", "2024-02-29", ["about"]),
    item("4", "2024-03-01", ["trip"], { first: true }),
    item("cancel", "2024-02-15", ["meet"], { status: "cancelled" }),
    item("plan", "2024-02-14", ["meet"], { status: "planned" }),
    item("later", "2025-02-14", ["meet"]),
  ];
  const texts = ["去看樱花", "樱花好漂亮"].map((content) => ({
    content,
    sourceApp: "chat",
    sourceDetail: "direct",
    authorType: "user",
    timestamp: "2024-02-28",
  }));
  const tags = [{ id: "hike", name: "爬山" }];
  const facts = core.summarizeYear(2024, list, texts, tags, [], "2026-01-01");
  assert.deepEqual([facts.days, facts.streak, facts.chat, facts.meetDays, facts.meetings], [3, 3, 1, 1, 2]);
  assert.equal(facts.months[1], 2);
  assert.match(facts.words.join(), /樱花/);
  assert.deepEqual(facts.custom, ["爬山 · 1 天"]);
  assert.equal(facts.highlights.length, 1);
  assert.equal(facts.about.length, 1);
  assert(!facts.firsts.some((t) => t.includes("片段2")));
  await cal.updateMemoryCalendar(scope, (s) => {
    s.records = list;
    s.tags = tags;
    s.hidden = ["later"];
  });
  await load("lib/memory-storage.ts").saveMemoryEntry({
    id: "test",
    type: "core",
    characterId: "a",
    content: "少量核心",
    importance: 1,
    sourceApp: "chat",
    createdAt: "2024-02-05",
    updatedAt: "2024-02-05",
  });
  const o = { characterId: "a", year: 2024, theme: 0, companion: true, ai: false, style: "克制", reference: true };
  const signal = new AbortController().signal;
  const r = await service.buildLocal(o, signal);
  assert.equal(requests.length, 0);
  assert(r.chapters.every((p) => p.note));
  assert.equal(r.chapters.find((p) => p.id === "days").lead, "3 天");
  const empty = await service.buildLocal({ ...o, year: 2025, companion: false }, signal);
  assert.equal(empty.chapters.find((p) => p.id === "days").lead, "0 天");
  assert(!empty.chapters.some((p) => p.note || p.id === "meet" || p.id === "badges"));
  for (let theme = 0; theme < 6; theme++) {
    const body = html.reviewHtml(
      {
        ...r,
        theme,
        avatar: "https://invalid/",
        chapters: r.chapters.map((p) => ({ ...p, image: "data:image/png;base64,YQ==" })),
      },
      "data:audio/wav;base64,YQ==",
    );
    assert.match(body, /data:audio\/wav/);
    assert.match(body, /data:image\/png/);
    assert(body.includes('data-theme="' + theme + '"'));
    assert(!/never-in-export|隐藏设定|<img src=x|https:\/\/invalid/.test(body));
    assert.equal((body.match(/<script>/g) || []).length, 1);
    new Function(body.match(/<script>([\s\S]+)<\/script>/)[1]);
  }
  o.ai = true;
  fail = "文案失败";
  await assert.rejects(service.writeStage(r, o, "copy", signal), /文案失败/);
  fail = "";
  const copy = await service.writeStage(r, o, "copy", signal);
  assert.equal(requests[1].data.背景.核心[0], "少量核心");
  assert.equal(requests[1].data.背景.星标[0], "片段2");
  assert.equal(requests[1].data.风格, "克制");
  fail = "陪同失败";
  await assert.rejects(service.writeStage(copy, o, "companion", signal), /陪同失败/);
  fail = "";
  const final = await service.writeStage(copy, o, "companion", signal);
  assert.equal(requests.length, 4);
  assert.equal(final.author, "companion");
  assert.equal(final.chapters[0].copy, copy.chapters[0].copy);
  assert.equal(final.chapters[0].note, "年度陪同与来信cover");
  assert.equal(final.chapters.find((p) => p.id === "days").lead, "3 天");
  const saved = await service.saveReview(final, new Blob(["music"], { type: "audio/mpeg" }));
  assert.equal((await service.savedReviews("b")).length, 0);
  assert.equal(await (await service.savedReviews("a"))[0].music.text(), "music");
  await service.favoriteLetter(saved);
  await service.favoriteLetter(saved);
  const fav = await load("lib/favorites-storage.ts").listFavoriteItems();
  assert.equal(fav.length, 1);
  assert.match(fav[0].entries[0].content, /来信 年度陪同/);
  const backup = load("lib/data-management/backup.ts");
  const file = await backup.createBackupBlob(["memory"], { separateAv: true });
  const av = await load("lib/av-backup.ts").exportAv({ sources: ["review"] });
  assert.deepEqual(
    (await backup.readBackupManifest(av.blob)).modules.map((m) => m.id),
    ["memory"],
  );
  await service.removeReview(saved);
  assert.equal((await service.savedReviews("a")).length, 0);
  assert.equal((await backup.importBackupBlob(av.blob, ["memory"])).av.pending, 1);
  const imported = await backup.importBackupBlob(file.blob, ["memory"]);
  assert.deepEqual(imported.errors, []);
  assert.equal(imported.av.restored, 1);
  await backup.importBackupBlob(file.blob, ["memory"], { overwrite: true });
  assert.equal(await (await service.savedReviews("a"))[0].music.text(), "music");
  assert.equal((await service.savedReviews("a"))[0].id, saved.id);
  console.log(
    "PASS yearly review: days/meetings, leap day, firsts, filtered memories, local/AI stages, retry, six offline themes, archive, favorites and backup",
  );
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
