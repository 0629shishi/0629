const { assert, React, act, createRoot, load, tick, props, mock } = require("./helpers/component-test-env.cjs");

async function main() {
    await load("lib/kv-db.ts").hydrateKvDb();
    await load("lib/settings-db.ts").hydrateSettingsDb();
    const settings = load("lib/settings-storage.ts");
    settings.saveApiConfigs([{ id: "test", name: "test", provider: "Custom", defaultModel: "mock", apiKey: "fixture" }]);
    mock("lib/account-client.ts", { fetchCurrentAccount: async () => null });
    window.HTMLElement.prototype.scrollTo = function ({ top }) { this.scrollTop = top; };
    window.scrollTo = () => {};
    const chat = load("lib/chat-engine.ts");
    const engine = load("lib/mixology/engine.ts");
    const storage = load("lib/mixology/storage.ts");
    const desktop = load("lib/desktop-layout-storage.ts");
    const { toMixSessionIconId, mixSessionIdFromIconId } = load("lib/desktop-config.ts");
    storage.saveMixMaterial({ id: "character", name: "时雨", kind: "character", charName: "时雨", openings: ["开场白"], createdAt: 1, updatedAt: 1 });
    const recipe = { id: "recipe", name: "同一杯", slots: { character: [{ materialId: "character" }] }, createdAt: 1, updatedAt: 1 };
    const old = engine.startMixSession(recipe);
    const other = engine.startMixSession(recipe);
    const history = storage.getMixSession(old.id).turns;
    const turns = [...history];
    for (let i = 1; i <= 4; i++) {
        turns.push({ id: `u${i}`, role: "user", text: `原对话问${i}`, createdAt: i },
            { id: `a${i}`, role: "assistant", text: `原对话答${i}`, createdAt: i });
    }
    storage.saveMixSession({ ...old, turns });
    storage.saveMixSession({ ...other, turns: [...history, { id: "other-turn", role: "user", text: "另一场酒局", createdAt: 1 }] });
    const icon = toMixSessionIconId(old.id);
    const missingIcon = toMixSessionIconId("missing");
    assert.equal(mixSessionIdFromIconId(icon), old.id);
    assert.deepEqual(desktop.normalizeDock([icon, missingIcon, icon]), [icon]);
    const layout = desktop.createDefaultDesktopIconLayout();
    layout.page1.unshift({ id: icon, row: 1, col: 1 });
    assert.equal(desktop.writeDesktopIconLayout(layout).page1[0].id, icon);
    assert.deepEqual(desktop.normalizeDesktopFolders({ "folder:test": { name: "已有", icons: [icon, "music", missingIcon] } })["folder:test"].icons, [icon, "music"]);

    const { MixologyApp } = load("components/mixology/mixology-app.tsx");
    const root = createRoot(document.getElementById("root"));
    const button = label => [...document.querySelectorAll("button")].find(node =>
        node.getAttribute("aria-label") === label || node.textContent.trim() === label);
    const click = async label => act(async () => {
        const node = button(label);
        assert.ok(node, `Missing button ${label}`);
        node.dispatchEvent(new window.Event("click", { bubbles: true }));
        await tick();
    });
    let toggled;
    const render = async (key, initialSessionId, shortcutIds) => act(async () => {
        root.render(React.createElement(MixologyApp, {
            key, initialSessionId, shortcutIds, onClose() {},
            onToggleSessionShortcut(id) { toggled = id; },
        }));
        await tick();
    });
    await render("app", null, [old.id]);
    await click("对局");
    await click("从桌面移除");
    assert.equal(toggled, old.id);
    await click("添加到桌面");
    assert.equal(toggled, other.id);
    assert.ok(!document.querySelector(".mix-game"), "pinning must not open a new game");
    await render("shortcut", mixSessionIdFromIconId(icon), [old.id]);
    assert.ok(document.querySelector(".mix-game"));
    assert.match(document.body.textContent, /原对话答4/);
    assert.doesNotMatch(document.body.textContent, /另一场酒局/);
    await click("对话设置");
    const slider = document.querySelector("#mix-history-limit");
    assert.ok(slider);
    await act(async () => { props(slider).onChange({ target: { value: "2" } }); });
    assert.equal(storage.getMixSession(old.id).historyLimit, 2);
    assert.equal(storage.getMixSession(other.id).historyLimit, undefined);
    await click("关闭");

    let firstRequest, aborted = false, fallback = 0;
    chat.sendLLMRequest = async () => { fallback += 1; return "unexpected fallback"; };
    chat.sendLLMStreamRequest = async (_api, _preset, messages, _tools, _meta, options, handlers) => {
        firstRequest = messages.filter(item => item._debugMeta?.marker === "mixology_history").map(item => item.content);
        assert.match(JSON.stringify(messages), /再聊一会/);
        return new Promise(resolve => {
            options.signal.addEventListener("abort", () => {
                aborted = true;
                handlers.onDelta("不应接收迟到的片段");
                resolve({ content: "这段完整回复也已迟到" });
            }, { once: true });
        });
    };
    const input = document.querySelector("textarea");
    assert.ok(input);
    await act(async () => { props(input).onChange({ target: { value: "再聊一会" } }); });
    await click("发送");
    await click("停止生成");
    assert.equal(aborted, true);
    assert.equal(fallback, 0);
    assert.deepEqual(firstRequest, ["原对话问3", "原对话答3", "原对话问4", "原对话答4", "再聊一会"]);
    assert.deepEqual(storage.getMixSession(old.id).turns.map(turn => turn.text), [...turns.map(turn => turn.text), "再聊一会"]);
    assert.ok(button("发送"));

    const current = storage.getMixSession(old.id);
    storage.saveMixSession({ ...current, turns });
    const stoppedReroll = new AbortController();
    chat.sendLLMStreamRequest = async () => { stoppedReroll.abort(); throw "transport canceled"; };
    await assert.rejects(engine.rerollMixReply(old.id, stoppedReroll.signal, () => {}));
    assert.equal(fallback, 0);
    assert.deepEqual(storage.getMixSession(old.id).turns, turns);

    await click("对话设置");
    await click("全部");
    assert.equal(storage.getMixSession(old.id).historyLimit, undefined);
    await click("关闭");
    chat.sendLLMStreamRequest = async (_api, _preset, messages) => {
        assert.match(JSON.stringify(messages), /原对话问1/);
        return { content: "重新生成成功" };
    };
    await engine.rerollMixReply(old.id, new AbortController().signal, () => {});
    assert.equal(storage.getMixSession(old.id).turns.at(-1).text, "重新生成成功");

    await act(async () => { root.unmount(); });
    let removed;
    window.addEventListener(storage.MIX_SESSION_DELETED_EVENT, event => { removed = event.detail; });
    storage.deleteMixSession(old.id);
    assert.equal(removed, old.id);
    assert.deepEqual(desktop.normalizeDock([icon]), []);
    assert.equal(storage.getMixSession(other.id).turns.at(-1).text, "另一场酒局");
    console.log("PASS Mixology exact-session shortcuts, per-session window, stop, late results and canceled reroll.");
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
