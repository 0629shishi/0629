const { assert, load, tick } = require("./helpers/component-test-env.cjs");

async function main() {
    await load("lib/kv-db.ts").hydrateKvDb();
    await load("lib/settings-db.ts").hydrateSettingsDb();
    const moments = load("lib/moments-storage.ts");
    await moments.hydrateMomentsStorage();
    const engine = load("lib/moments-engine.ts");
    const photo = load("lib/moment-photo-generation.ts");
    const retry = load("lib/generated-image-retry.ts").retryMomentGeneratedPhoto;
    const settings = load("lib/settings-storage.ts");
    settings.saveUserIdentities([{ id: "user", name: "日记作者", avatarUrl: "" }]);
    const theme = load("lib/theme-storage.ts");
    const asset = await theme.saveThemeAssetFromBlob(new Blob(["reference"], { type: "image/png" }), "facing_media");
    const reference = { assetId: asset, enabled: true, updatedAt: 1 };
    settings.saveImageGenerationSettings({
        ...settings.loadImageGenerationSettings(), enabled: true, provider: "openai", requestMode: "direct",
        baseUrl: "https://image.invalid/v1", apiKey: "fake", model: "test", openaiPresets: [], activeOpenAiPresetId: undefined,
        characterReferences: { a: { ...reference, featurePrompt: "FIXED_APPEARANCE",
            anchors: [{ id: "anchor", name: "ANCHOR_ID", description: "ANCHOR_PROMPT", assetId: asset, enabled: true }] } },
        userReferences: { user: reference },
    });
    const requests = [];
    global.fetch = async (url, options) => {
        if (String(url).startsWith("data:")) return new Response(Buffer.from(String(url).split(",")[1], "base64"), {
            headers: { "Content-Type": "image/png" },
        });
        assert.match(String(url), /^https:\/\/image\.invalid\//);
        requests.push({ url: String(url), body: options.body });
        return Response.json({ data: [{ b64_json: Buffer.from("image").toString("base64") }] });
    };

    const parse = text => engine.parseMomentPostResponse(text, "日记作者", "安然");
    assert.equal(parse("清晨[照片:使用参考图:一杯咖啡和窗台]").photoUseReferenceImage, false);
    assert.equal(parse("清晨[照片:使用参考图:安然站在窗边]").photoUseReferenceImage, true);
    assert.equal(parse("晚安[照片:两人同框:两人在并肩散步]").photoUseUserReferenceImage, true);
    const empty = parse("清晨[照片:无人空景:咖啡和窗台]");
    assert.equal(empty.photoNoPeople, true);
    assert.equal(empty.photoUseReferenceImage, false);
    assert.equal(photo.isMomentEmptyScene("无人机飞过村庄"), false);

    const post = moments.addMomentPost({ authorId: "a", authorType: "character", userIdentityId: "user", visibility: [],
        content: empty.content, photoDescription: empty.photoDescription, photoNoPeople: true, photoGenerationStatus: "pending" });
    engine.attachMomentPhotoInBackground(post.id, post.photoDescription, "a", true, true);
    const latest = () => moments.loadMomentPosts().find(item => item.id === post.id);
    for (let i = 0; i < 60 && latest().photoGenerationStatus === "pending"; i++) await tick();
    assert.equal(latest().photoGenerationStatus, "generated", latest().photoGenerationError);
    assert.equal(latest().photoGenerationUsedReference, false);
    assert.match(requests.at(-1).url, /generations$/);
    const emptyPrompt = JSON.parse(requests.at(-1).body).prompt;
    assert.match(emptyPrompt, /无人空景/);
    assert.doesNotMatch(emptyPrompt, /FIXED_APPEARANCE|ANCHOR_PROMPT|用户身份参考/);

    const withUser = await retry(latest(), "日记作者独自站在窗边", false, true, false);
    assert.equal(withUser.photoGenerationUsedReference, true);
    assert.match(requests.at(-1).url, /edits$/);
    const userPrompt = requests.at(-1).body.get("prompt");
    assert.match(userPrompt, /用户身份参考/);
    assert.doesNotMatch(userPrompt, /合照中必须|FIXED_APPEARANCE|ANCHOR_PROMPT/);
    const staleReference = await retry(latest(), "安然独自站在窗边", true, false, false);
    assert.equal(staleReference.photoGenerationUsedReference, true);
    assert.match(requests.at(-1).body.get("prompt"), /FIXED_APPEARANCE/);
    moments.saveMomentsConfig({ ...moments.loadMomentsConfig(), imageMode: "legacy" });
    const legacy = await retry({ ...latest(), photoNoPeople: true }, "无人空景", true, false);
    assert.equal(legacy.photoGenerationUsedReference, true);
    assert.doesNotMatch(requests.at(-1).body.get("prompt"), /这是无人空景/);
    moments.saveMomentsConfig({ ...moments.loadMomentsConfig(), imageMode: "scene" });
    await theme.deleteThemeAsset(asset);
    const afterDeletion = await retry(latest(), "安然独自坐在窗边", true, false, false);
    assert.equal(afterDeletion.photoGenerationUsedReference, false, "a missing image must not be marked as sent");
    assert.match(requests.at(-1).url, /generations$/);
    console.log("PASS Moments empty scenes, no hidden anchors, explicit references and recorded request status.");
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
