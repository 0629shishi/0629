const { assert, React, act, createRoot, load, mock, tick } = require("./helpers/component-test-env.cjs");

async function main() {
    await load("lib/kv-db.ts").hydrateKvDb();
    await load("lib/settings-db.ts").hydrateSettingsDb();
    const settings = load("lib/settings-storage.ts");
    const bindings = {
        globalDefaults: { worldBookIds: ["global", "global"], apiConfigId: "global-api" },
        appDefaults: { story: { worldBookIds: ["story", "global"] } },
        characterBindings: [
            {
                characterId: "first",
                defaults: { worldBookIds: ["first", "global"], apiConfigId: "first-api" },
                appOverrides: { story: { worldBookIds: ["specific", "specific", "global"] } },
            },
            { characterId: "second", defaults: { worldBookIds: ["second"] }, appOverrides: {} },
        ],
    };
    settings.saveBindingConfig(bindings);
    const resolve = (characterId, appId = "chat") => settings.resolveBinding(settings.loadBindingConfig(), characterId, appId);
    assert.deepEqual(resolve("first").worldBookIds, ["global", "first"]);
    assert.deepEqual(resolve("second").worldBookIds, ["global", "second"]);
    assert.deepEqual(resolve("unbound").worldBookIds, ["global"]);
    assert.deepEqual(resolve("first", "story").worldBookIds, ["global", "specific"]);
    assert.deepEqual(resolve("second", "story").worldBookIds, ["global", "second"]);
    assert.deepEqual(resolve(undefined, "story").worldBookIds, ["global", "story"]);
    assert.equal(resolve("first", "story").apiConfigId, "first-api");
    assert.deepEqual(settings.loadBindingConfig().characterBindings, bindings.characterBindings);

    const books = new Map(["global", "first", "second"].map(id => [id, {
        id, name: id, createdAt: 0, updatedAt: 0,
        entries: [{
            uid: id, key: "", content: `WORLD_BOOK_${id}`, comment: "", constant: true, disable: false,
            use_regex: false, position: "before_char", insertion_order: 0,
        }],
    }]));
    const makeMember = id => ({
        character: { id, name: id, avatar: "", createdAt: "", updatedAt: "" },
        worldBooks: resolve(id, "group_chat").worldBookIds.map(bookId => books.get(bookId)),
    });
    const { assembleGroupPromptPayload } = load("lib/llm-prompt-assembler.ts");
    const groupPrompt = assembleGroupPromptPayload({
        members: ["first", "second"].map(makeMember), history: [], preset: null, regexes: [],
    }).map(message => message.content).join("\n");
    assert.equal(groupPrompt.match(/WORLD_BOOK_global/g)?.length, 1, "the shared book appears once in the group prompt");

    const SettingsContext = React.createContext({ setSubpageTitle() {}, setOverrideBack() {}, setSubpageRightAction() {} });
    mock("components/phone-settings-app.tsx", { SettingsContext });
    const { WorldBookManager } = load("components/settings/worldbook-manager.tsx");
    const root = createRoot(document.getElementById("root"));
    await act(async () => { root.render(React.createElement(WorldBookManager)); await tick(); });
    const toggle = () => document.querySelector('button[role="switch"]');
    assert.equal(toggle().getAttribute("aria-checked"), "true");
    await act(async () => toggle().dispatchEvent(new window.Event("click", { bubbles: true })));
    assert.equal(toggle().getAttribute("aria-checked"), "false");
    assert.equal(settings.loadBindingConfig().stackGlobalWorldBooks, false);
    assert.deepEqual(resolve("second").worldBookIds, ["second"]);
    assert.deepEqual(resolve("unbound").worldBookIds, ["global"]);
    assert.deepEqual(resolve(undefined, "story").worldBookIds, ["story", "global"]);
    await act(async () => toggle().dispatchEvent(new window.Event("click", { bubbles: true })));
    assert.equal(settings.loadBindingConfig().stackGlobalWorldBooks, true);
    assert.deepEqual(resolve("second").worldBookIds, ["global", "second"]);
    assert.deepEqual(settings.loadBindingConfig().characterBindings, bindings.characterBindings);
    await act(async () => root.unmount());
    console.log("PASS world-book switch, global/app/character resolution, per-ID deduplication and shared group prompt.");
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
