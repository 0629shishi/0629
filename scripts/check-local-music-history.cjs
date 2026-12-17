const { assert, React, act, createRoot, load, tick, mock } = require("./helpers/component-test-env.cjs");

async function main() {
    await load("lib/kv-db.ts").hydrateKvDb();
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    mock("lib/music-context.tsx", { useMusicControls: () => ({ currentTrack: null, queue: [], volume: 1 }) });
    mock("components/music/listening-library.tsx", { default: () => null, __esModule: true });
    global.fetch = () => { throw new Error("Local music history must not require a cloud API"); };

    const service = load("lib/music-service.ts");
    assert.equal(service.isNeteaseConfigured(), false);
    assert.ok(!service.loadNeteaseUser());
    const music = load("lib/music-storage.ts");
    const base = { artist: "本地歌手", duration: 120, liked: false, addedAt: "2026-12-05T12:00:00.000Z" };
    for (const [id, title] of [["first", "第一首本地歌"], ["second", "第二首本地歌"], ["never", "未播过的本地歌"]]) {
        await music.saveTrack({ ...base, id, title }, new Blob(["audio"], { type: "audio/mpeg" }));
    }
    await music.markTrackPlayed("first", "2026-12-05T13:00:00.000Z");
    const MusicApp = load("components/music/music-app.tsx").default;
    const root = createRoot(document.getElementById("root"));
    const titles = () => [...document.querySelectorAll(".music-song-title")].map(row => row.textContent);
    const click = label => act(async () => {
        const button = [...document.querySelectorAll("button")].find(candidate =>
            candidate.textContent.trim() === label || candidate.getAttribute("aria-label") === label);
        assert.ok(button, `Missing button ${label}`);
        button.dispatchEvent(new window.Event("click", { bubbles: true }));
        await tick();
    });

    await act(async () => { root.render(React.createElement(MusicApp, { onClose() {} })); await tick(); });
    await click("我的");
    await click("本地播放记录");
    assert.deepEqual(titles(), ["第一首本地歌"]);
    await act(async () => { await music.markTrackPlayed("second", "2026-12-05T14:00:00.000Z"); await tick(); });
    assert.deepEqual(titles(), ["第二首本地歌", "第一首本地歌"]);
    await click("本地音乐");
    assert.deepEqual(titles().sort(), ["第一首本地歌", "第二首本地歌", "未播过的本地歌"].sort());
    await click("返回");
    assert.ok([...document.querySelectorAll("button")].some(button => button.textContent.trim() === "本地播放记录"));
    await act(async () => { root.unmount(); });
    console.log("PASS local music history opens without a cloud API or account and refreshes from device storage.");
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
