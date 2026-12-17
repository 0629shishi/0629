const vm = require("node:vm");
const ts = require("typescript");
const { assert, fs, path, load } = require("./helpers/component-test-env.cjs");

async function main() {
    await load("lib/kv-db.ts").hydrateKvDb();
    const chat = load("lib/chat-storage.ts");
    await chat.hydrateChatStorage();
    const story = load("lib/story-storage.ts");
    const chatScope = load("lib/chat-scope-storage.ts");
    const direct = chat.createOrGetSession("story-contact", null);
    const group = chat.createGroupSession("聊天群", ["story-contact", "another-contact"]);
    const desktopCode = fs.readFileSync(path.join(__dirname, "../components/desktop-shell.tsx"), "utf8");
    const roomCode = fs.readFileSync(path.join(__dirname, "../components/chat/chat-room.tsx"), "utf8");
    const listenerStart = desktopCode.indexOf("    const handler = (e: Event)", desktopCode.indexOf("// Allow other components to switch apps via custom event"));
    const listenerEnd = desktopCode.indexOf('    window.addEventListener("open-app", handler)', listenerStart);
    const closeStart = desktopCode.indexOf("  function closeStoryApp()");
    const closeEnd = desktopCode.indexOf("  function renderAppBody()", closeStart);
    const storyStart = roomCode.indexOf("    const openStoryEntry = async");
    const storyEnd = roomCode.indexOf("    const toggleOfflineMode", storyStart);
    const backStart = roomCode.indexOf("    const handleChatBack =");
    const backEnd = roomCode.indexOf("    const toggleTheaterMode", backStart);
    assert.match(desktopCode, /<StoryApp onClose=\{closeStoryApp\}/);
    assert.match(roomCode, /<ChatUnreadPill[^>]+onBack=\{handleChatBack\}/);
    assert.match(roomCode, /data-reverse-target="back" onClick=\{handleChatBack\}/);
    const context = {
        window, CustomEvent, ...story, ...chatScope, findChatSessionById: chat.findChatSessionById,
        customAppIdFromIconId: () => null,
        setCustomAppLaunchContext() {}, setAppMarketLaunchContext() {}, setStoryEntryMigrationOpen() {}, setOfflineTurns() {},
        loadChatOfflineTurns: () => [],
        showChatToast(message) { throw new Error(message); },
        activeAppRef: { current: "chat" },
        setActiveApp(app) { context.activeAppRef.current = app; },
        setChatInitSessionId(id) { context.chatInitSessionId = id; },
        setStoryReturnChatSessionId(id) { context.storyReturnChatSessionId = id; },
        toggleOfflineMode() { context.offlineMode = false; },
        onBack() { context.backCalls++; },
        offlineMode: false, inspection: undefined, backCalls: 0, session: direct,
    };
    const code = [
        desktopCode.slice(listenerStart, listenerEnd),
        desktopCode.slice(closeStart, closeEnd),
        roomCode.slice(storyStart, storyEnd),
        roomCode.slice(backStart, backEnd),
        'window.addEventListener("open-app", handler); Object.assign(globalThis, { openStoryEntry, closeStoryApp, handleChatBack });',
    ].join("\n");
    vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);

    for (const session of [direct, group]) {
        context.session = session;
        context.activeAppRef.current = "chat";
        await context.openStoryEntry("none");
        assert.equal(context.activeAppRef.current, "story");
        assert.equal(context.storyReturnChatSessionId, session.id);
        context.closeStoryApp();
        assert.equal(context.activeAppRef.current, "chat");
        assert.equal(context.chatInitSessionId, session.id);
        assert.equal(context.storyReturnChatSessionId, null);
    }
    assert.equal(story.loadStorySessionsForOwner("single", direct.contactId).length, 1);

    window.dispatchEvent(new CustomEvent("open-app", { detail: { appId: "story" } }));
    context.closeStoryApp();
    assert.equal(context.activeAppRef.current, null, "standalone Story should close to the desktop");

    context.session = direct;
    context.activeAppRef.current = "chat";
    await context.openStoryEntry("none");
    context.loadChatScope = () => ({ chatAccountId: "different-account" });
    context.closeStoryApp();
    assert.equal(context.activeAppRef.current, null, "the origin must still belong to the active account");

    context.offlineMode = true;
    context.handleChatBack();
    assert.equal(context.offlineMode, false);
    assert.equal(context.backCalls, 0);
    context.handleChatBack();
    assert.equal(context.backCalls, 1);
    context.offlineMode = true;
    context.inspection = {};
    context.handleChatBack();
    assert.equal(context.backCalls, 2, "the controlled chat keeps its inspection back action");
    console.log("PASS Story shortcut returns to the originating private or group chat, and local offline chat returns online.");
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
