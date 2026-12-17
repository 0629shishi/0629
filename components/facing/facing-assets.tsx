"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import type { Character } from "@/lib/character-types";
import { ConfirmDialog } from "@/components/ui/modal";
import { downloadFile } from "@/lib/download-utils";
import { loadDwellingLayout } from "@/lib/dwelling-storage";
import { loadMediaBlob } from "@/lib/media-cache-storage";
import { getThemeAssetDataUrl } from "@/lib/theme-storage";
import { getChatImageFromIndexedDB } from "@/lib/chat-asset-storage";
import { loadVnScenes, loadVnSprites, type VnAssetLayout } from "@/lib/vn-asset-storage";
import { analyzeSceneImage } from "@/lib/scene-image-analysis";
import { generateImageFromConfiguredApi, resolveConfiguredImageGenerationSettings } from "@/lib/image-generation-service";
import { FACING_IMAGE_LOCATIONS, FACING_MEDIA_ACCEPT, FACING_REACTIONS, facingId, facingMediaType, facingPortraitAllowedInScene,
  groupFacingScenes, loadFacingSettings, saveFacingSettings, replaceFacingAssetMedia, FACING_SHARED_CHARACTER_ID, saveFacingAsset, setFacingAssetMotion, setFacingScenePortraits, updateFacingAsset,
  type FacingAsset, type FacingSceneGroup } from "@/lib/facing-storage";
import { FacingMedia, FacingStage, useFacingMediaUrl } from "./facing-stage";
import { FacingLegacyAssets } from "./facing-legacy-assets";

type Draft = { asset?: FacingAsset; category: "scene" | "portrait"; name: string; folder: string; layout: VnAssetLayout; portraitIds: string[]; motion?: File; npcGender?: "male" | "female"; candidate?: { blob: Blob; url: string; mediaType: string } };
function Tile({ asset, onOpen, selected, onSelect }: { asset: FacingAsset; onOpen: () => void; selected?: boolean; onSelect?: () => void }) {
  const url = useFacingMediaUrl(asset);
  return <div className="facing-library-tile"><button className="facing-asset-tile" onClick={onOpen}><span className="facing-thumb">{url ? <FacingMedia url={url} mediaType={asset.mediaType} name={asset.name} /> : <ImagePlus size={24} />}</span><span>{asset.npcGender?`${asset.npcGender==="female"?"女NPC":"男NPC"} · `:""}{asset.name}</span></button>
    {onSelect && <label className="facing-library-select"><input type="checkbox" aria-label={`选择素材${asset.npcGender??""}${asset.name}`} checked={selected} onChange={onSelect} />选择</label>}</div>;
}
function PortraitFolders({ assets, open, selection, select, prefix = "" }: { assets: FacingAsset[]; open: (asset: FacingAsset) => void; selection: Set<string>; select: (id: string) => void; prefix?: string }) {
  const own = assets.filter(asset => (asset.folder?.trim() || "未分类") === (prefix || "未分类"));
  const folders = [...new Set(assets.map(asset => asset.folder?.trim() || "未分类").filter(path => prefix ? path.startsWith(prefix + "/") : path !== "未分类").map(path => prefix ? path.slice(prefix.length + 1).split("/")[0] : path.split("/")[0]))];
  return <>{!!own.length && <div className="facing-grid facing-asset-rail" aria-label={`${prefix || "未分类"}立绘，左右滑动`}>{own.map(asset => <Tile key={asset.id} asset={asset} onOpen={() => open(asset)} selected={selection.has(asset.id)} onSelect={() => select(asset.id)} />)}</div>}
    {folders.map(folder => { const path = prefix ? prefix + "/" + folder : folder; return <details className="facing-portrait-folder" key={path} open><summary>{folder}</summary><PortraitFolders assets={assets} open={open} selection={selection} select={select} prefix={path} /></details>; })}</>;
}
export function FacingAssets({ character, assets, groups, onBack, onChange, onDelete, initialAssetId }: { initialAssetId?:string; character: Character; assets: FacingAsset[]; groups: FacingSceneGroup[]; onBack: () => void; onChange: () => void; onDelete: (ids: readonly string[]) => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>();
  const [binding, setBinding] = useState<{ locations: string[]; ids: string[]; batch: boolean }>();
  const [legacy, setLegacy] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [selected, setSelected] = useState(new Set<string>()), [deleting, setDeleting] = useState<string[]>();
  const [referenceMode, setReferenceMode] = useState<"none" | "character" | "avatar">("avatar");
  const [moveFolder, setMoveFolder] = useState(""), [description, setDescription] = useState("");
  const [importing, setImporting] = useState<"vn" | "dwelling">(), [dwelling, setDwelling] = useState<{ name: string; blob: Blob }[]>([]);
  const control = useRef<AbortController | null>(null);
  const sprites = assets.filter(item => item.category === "portrait" && item.composition !== "full" && !item.generated);
  const sceneGroups = groups.filter(group => group.backdrop);
  const selectedScenes = sceneGroups.filter(group => group.assets.some(asset => asset.category === "scene" && selected.has(asset.id)));
  const old = assets.filter(item => item.composition === "full" && !item.generated);
  const generated = assets.filter(item => item.generated);
  const editedUrl = useFacingMediaUrl(draft?.asset, true);
  const scene = groups.find(group => group.name === draft?.name)?.backdrop;
  useEffect(() => () => control.current?.abort(), []);
  useEffect(() => () => { if (draft?.candidate?.url.startsWith("blob:")) URL.revokeObjectURL(draft.candidate.url); }, [draft?.candidate?.url]);
  function open(asset?: FacingAsset, category: Draft["category"] = "portrait") {
    setError(""); setDescription(asset?.description ?? ""); setReferenceMode(asset?.referenceMode ?? "avatar");
    setDraft({ asset, category: asset?.category ?? category, name: asset?.name ?? (category === "scene" ? "客厅" : "默认"), folder: asset?.folder ?? "", layout: { ...asset?.layout, ...(asset ? loadFacingSettings().characters[character.id]?.portraitLayouts?.[asset.id] : {}) }, portraitIds: asset?.portraitIds ?? [], npcGender: asset?.npcGender ?? "male" });
  }
  useEffect(()=>{if(initialAssetId)open(assets.find(asset=>asset.id===initialAssetId));},[initialAssetId]);
  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (control.current) return;
    const c = new AbortController(); control.current = c; setBusy(true); setError("");
    try { await action(c.signal); } catch (cause) { if (!c.signal.aborted) setError(cause instanceof Error ? cause.message : "操作失败，请重试。"); }
    finally { control.current = null; setBusy(false); }
  }
  function loadCandidate(blob: Blob, name = "") {
    const type = facingMediaType(blob, name);
    if (!draft || !type) { setError("请选择图片、GIF、动图或视频。"); return; }
    if (draft.category === "scene" && (type.startsWith("video/") || /gif|apng/.test(type))) { setError("背景请选择静态图片；GIF、动图和视频请放到立绘素材。"); return; }
    setDraft({ ...draft, candidate: { blob, url: URL.createObjectURL(blob), mediaType: type } }); setImporting(undefined);
  }
  async function save() {
    if (!draft?.name.trim()) { setError("请填写素材名称。"); return; }
    await run(async () => {
      if (!draft.asset && !draft.candidate) throw new Error("请先上传或生成素材。");
      const changes = { description, referenceMode, npcGender: character.id === FACING_SHARED_CHARACTER_ID ? draft.npcGender : undefined, characterId: character.id, category: draft.category, name: draft.name.trim(), folder: draft.category === "portrait" ? draft.folder.split("/").map(p => p.trim()).filter(Boolean).join("/") : undefined,
        use: draft.category === "scene" ? "scene" as const : draft.name.trim() === "默认" ? "idle" as const : "reaction" as const,
        durationMs: draft.asset?.durationMs ?? 3500, layout: draft.layout, location: draft.category === "scene" ? draft.name.trim() : undefined, portraitIds: draft.category === "scene" ? draft.portraitIds : undefined };
      let saved: FacingAsset;
      if (draft.asset) { saved = { ...draft.asset, ...changes }; if (draft.candidate) saved = await replaceFacingAssetMedia(saved,draft.candidate.blob,draft.candidate.mediaType); else await updateFacingAsset(saved); }
      else saved = await saveFacingAsset({ ...changes, id: facingId() }, draft.candidate!.blob, draft.candidate!.mediaType);
      const previous = loadFacingSettings().characters[character.id];
      if (previous?.portraitLayouts?.[saved.id]) {
        const portraitLayouts = { ...previous.portraitLayouts };delete portraitLayouts[saved.id];
        await saveFacingSettings(character.id, { portraitLayouts });
      }
      onChange(); setDraft({ ...draft, asset: saved, candidate: undefined });
      if (draft.motion) { saved = await setFacingAssetMotion(saved, draft.motion); onChange(); }
      setDraft(undefined);
    });
  }
  async function generate(polish = false) {
    if (!draft) return;
    await run(async signal => {
      const instruction = draft.category === "scene" ? `场所「${draft.name}」的纯环境背景，不出现人物、立绘、文字或UI。` : `角色「${character.name}」的独立立绘，${character.id===FACING_SHARED_CHARACTER_ID?(draft.npcGender==="female"?"通用女性NPC，不复用已有角色面容。":"通用男性NPC，不复用已有角色面容。"):""}情绪「${draft.name}」。完整人物、自然姿态，透明背景，不包含场景、文字或UI。`;
      if (polish) {
        const result = await analyzeSceneImage<{ description?: string }>({ characterId: character.id, characterName: character.name, appId: "facing", task: "plan", signal,
          instructions: '按用户要求润色素材画面描述，人物立绘与场景背景分别描述，不混成整图。只返回JSON {"description":"画面描述"}。', context: JSON.stringify({ 任务: instruction, 人设: character.persona, 原描述: description }) });
        if (!result?.description?.trim()) throw new Error("没有生成有效描述。"); setDescription(result.description); return;
      }
      const config = resolveConfiguredImageGenerationSettings(character.id, "facing");
      const reference = config.characterReferences?.[character.id];
      const role = draft.category === "portrait" && config.provider !== "novelai" && referenceMode !== "none" ? referenceMode === "character" && reference?.enabled !== false && reference?.assetId ? await getChatImageFromIndexedDB(reference.assetId) : character.avatar : undefined;
      const result = await generateImageFromConfiguredApi({ persistResult: false, characterId: character.id, appId: "facing", description: [instruction, description].join("\n"), explicitReferenceImage: role || undefined, referenceSelection: { character: false, user: false }, portraitOutput: true, signal });
      if (!result) throw new Error("请先为面对面启用并绑定生图配置。");
      if (!signal.aborted) setDraft(current => current ? { ...current, candidate: { blob: result.blob, url: result.dataUrl, mediaType: facingMediaType(result.blob) || "image/png" } } : current);
    });
  }
  async function importMedia(mediaId: string, name: string) {
    await run(async () => { const url = await getThemeAssetDataUrl(mediaId); if (!url) throw new Error("原素材不存在。"); loadCandidate(await (await fetch(url)).blob(), name); });
  }
  function openBinding(scenes: FacingSceneGroup[], batch = false) {
    setError("");
    const common = sprites.filter(asset => scenes.every(group =>
      facingPortraitAllowedInScene(asset, group.name, group.backdrop?.portraitIds)));
    setBinding({ locations: scenes.map(group => group.name), ids: common.map(asset => asset.id), batch });
  }

  async function saveBinding() {
    if (!binding || (binding.batch && !binding.ids.length)) return;
    await run(async () => {
      await setFacingScenePortraits(character.id, binding.locations, binding.ids);
      if (binding.batch) {
        const applied = new Set(sceneGroups.filter(group => binding.locations.includes(group.name))
          .flatMap(group => group.assets.filter(asset => asset.category === "scene").map(asset => asset.id)));
        setSelected(current => new Set([...current].filter(id => !applied.has(id))));
      }
      setBinding(undefined);
      onChange();
    });
  }

  function select(id: string) { setSelected(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  if (legacy) return <FacingLegacyAssets character={character} assets={old} groups={groupFacingScenes(old)} onBack={() => setLegacy(false)} onChange={onChange} onDelete={onDelete} />;
  const url = draft?.candidate?.url ?? editedUrl, type = draft?.candidate?.mediaType ?? draft?.asset?.motionMediaType ?? draft?.asset?.mediaType ?? "image/png";
  return <>
    <header className="facing-header" inert={!!binding}><button className="facing-back" aria-label="返回" disabled={busy} onClick={() => draft ? (setDraft(undefined), setImporting(undefined), setError("")) : onBack()}>‹</button><h1>{draft ? draft.category === "scene" ? "场景背景" : "立绘素材" : "素材库"}</h1></header>
    <main className="facing-scroll facing-assets-scroll" inert={!!binding}>
      {!draft ? <>
        <section className="facing-material-group"><div className="facing-row"><h2>场景素材</h2><button className="facing-small" onClick={() => open(undefined, "scene")}><Plus size={15} />添加场景背景</button></div>
          <p className="facing-auto-help">勾选多个场景，可以统一设置可用立绘。</p>
          {sceneGroups.length > 0 && <div className="facing-row facing-scene-bulk">
            <span role="status">已选 {selectedScenes.length} 个场景</span>
            <button type="button" className="facing-small" disabled={busy || !selectedScenes.length}
              onClick={() => openBinding(selectedScenes, true)}>批量设置可用立绘</button>
          </div>}
          <div className="facing-scene-rail" aria-label="场景素材，左右滑动">
            {sceneGroups.map(group => <section key={group.name} className="facing-material-group facing-scene-card">
              <div className="facing-row">
                <h3>{group.name}</h3>
                <button type="button" className="facing-small" disabled={busy} onClick={() => openBinding([group])}>
                  可用立绘 · {sprites.filter(asset => facingPortraitAllowedInScene(asset, group.name, group.backdrop?.portraitIds)).length}
                </button>
              </div>
              <div className="facing-grid facing-asset-rail">
                {group.assets.filter(asset => asset.category === "scene").map(asset =>
                  <Tile key={asset.id} asset={asset} onOpen={() => open(asset)} selected={selected.has(asset.id)} onSelect={() => select(asset.id)}/>)}
              </div>
            </section>)}
          </div>
          {!assets.some(item => item.category === "scene") && <p className="facing-empty">上传一张背景，再选择这个场所可使用的立绘。</p>}
        </section>
        <section className="facing-material-group"><div className="facing-row"><h2>立绘素材</h2><button className="facing-small" onClick={() => open()}><Plus size={15} />上传立绘／GIF／动图</button></div>
          <p className="facing-auto-help">默认和自定义情绪统一在这里命名。分类可用「日常/居家」这样的多级路径。</p>
          <PortraitFolders assets={sprites} open={open} selection={selected} select={select} />{!sprites.length && <p className="facing-empty">还没有立绘，推荐上传透明背景的PNG或GIF，才能与场景分层叠加。</p>}
        </section>
        {!!old.length && <button className="facing-soft" onClick={() => setLegacy(true)}>旧版整图素材 · {old.length}</button>}
        {!!selected.size && <div className="facing-form"><span>已选择 {selected.size} 项</span><label>移动立绘到分类<input value={moveFolder} onChange={event => setMoveFolder(event.target.value)} placeholder="例如 日常/居家" /></label><div className="facing-choices"><button className="facing-small" disabled={busy} onClick={() => void run(async () => { for (const asset of sprites.filter(item => selected.has(item.id))) await updateFacingAsset({ ...asset, folder: moveFolder.split("/").map(part => part.trim()).filter(Boolean).join("/") }); setSelected(new Set()); onChange(); })}>移动所选立绘</button><button className="facing-small facing-delete" onClick={() => setDeleting([...selected])}><Trash2 size={14} />删除所选</button><button className="facing-small" onClick={() => setSelected(new Set())}>取消选择</button></div></div>}
      </> : <div className="facing-form">
        {url && <div className="facing-layout-preview"><FacingStage draft={{ category: draft.category, name: draft.name, url, mediaType: type, layout: draft.layout }} scene={draft.category === "portrait" ? groups.find(group => group.backdrop)?.backdrop : undefined} portrait={draft.category === "scene" ? sprites[0] : undefined} name={character.name} onLayout={draft.category === "portrait" && !busy ? layout => setDraft(current => current ? { ...current, layout } : current) : undefined} /></div>}
        <div className="facing-layout-controls" aria-label="素材位置与缩放">
          {draft.category === "portrait" && <p className="facing-layout-help">在预览中单指自由拖动，双指放大缩小。</p>}
          {(["x", "y", "scale"] as const).map(key => {
            const value = draft.layout[key] ?? (key === "scale" || key === "y" && draft.category === "portrait" ? 100 : 50);
            const center = key === "scale" || key === "y" && draft.category === "portrait" ? 100 : 50;
            const min = draft.category === "portrait" ? key === "scale" ? 10 : Math.min(center - 100, value) : key === "scale" ? 100 : 0;
            const max = draft.category === "portrait" ? Math.max(key === "scale" ? 190 : center + 100, value) : key === "scale" ? 180 : 100;
            return <label key={key}>{{ x: "横向位置", y: "纵向位置", scale: "缩放" }[key]} · {Math.round(value)}{key === "scale" ? "%" : ""}
              <input aria-label={{ x: "横向位置", y: "纵向位置", scale: "缩放" }[key]} type="range" min={min} max={max} step="0.1" value={value} disabled={busy}
                onChange={event => setDraft({ ...draft, layout: { ...draft.layout, [key]: +event.target.value } })} />
            </label>;
          })}
          <button type="button" className="facing-small" disabled={busy} onClick={() => setDraft({ ...draft, layout: { x: 50, y: draft.category === "portrait" ? 100 : 50, scale: 100 } })}>重置位置</button>
        </div>
        <label>{draft.category === "scene" ? "场所名称" : "立绘名称／情绪"}<input aria-label="素材名称" value={draft.name} list={draft.category === "scene" ? "facing-place-names" : "facing-mood-names"} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <datalist id="facing-place-names">{[...new Set([...FACING_IMAGE_LOCATIONS, ...groups.map(group => group.name)])].map(name => <option key={name} value={name} />)}</datalist>
        <datalist id="facing-mood-names">{["默认", ...FACING_REACTIONS].map(name => <option key={name} value={name} />)}</datalist>
        {draft.category === "portrait" && <label>立绘分类<input aria-label="立绘分类" value={draft.folder} onChange={event => setDraft({ ...draft, folder: event.target.value })} placeholder="例如 日常/居家" /></label>}
        {<><label>{draft.category === "portrait" ? "上传立绘（支持GIF、动图和视频）" : "上传背景图片"}<input type="file" accept={draft.category === "portrait" ? FACING_MEDIA_ACCEPT : "image/png,image/jpeg,image/webp,image/avif"} onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) loadCandidate(file, file.name); }} /></label>
          <div className="facing-choices"><button className="facing-small" onClick={() => setImporting("vn")}>从漫卷资源选</button>{draft.category === "scene" && <button className="facing-small" onClick={() => { setImporting("dwelling"); void run(async () => { const layout = await loadDwellingLayout(character.id); const items = await Promise.all((layout?.layout.rooms ?? []).map(async room => { const media = room.imageAssetId ? await loadMediaBlob(room.imageAssetId) : null; return media?.mimeType.startsWith("image/") ? { name: room.name, blob: media.blob } : null; })); setDwelling(items.filter((item): item is NonNullable<typeof item> => !!item)); }); }}>从角色栖所选</button>}</div>
          {importing === "vn" && <div className="facing-list">{(draft.category === "scene" ? loadVnScenes(character.id).map(item => ({ name: item.name, id: item.assetId })) : loadVnSprites(character.id).map(item => ({ name: item.key, id: item.assetId }))).map(item => <button key={item.id} onClick={() => void importMedia(item.id, item.name)}>{item.name}</button>)}</div>}
          {importing === "dwelling" && <div className="facing-list">{dwelling.map(item => <button key={item.name} onClick={() => { setDraft({ ...draft, name: item.name, candidate: { blob: item.blob, url: URL.createObjectURL(item.blob), mediaType: item.blob.type || "image/png" } }); setImporting(undefined); }}>{item.name}</button>)}{!dwelling.length && <p>暂无可用房间图。</p>}</div>}
          <label>AI画面描述<textarea aria-label="素材画面描述" value={description} onChange={event => setDescription(event.target.value)} /></label><div className="facing-choices"><button className="facing-small" disabled={busy} onClick={() => void generate(true)}>AI润色描述</button><button className="facing-small" disabled={busy} onClick={() => void generate()}>AI生成预览</button></div>
          {draft.category === "portrait" && <fieldset><legend>生图参考（可不选）</legend>
            <label><input type="checkbox" checked={referenceMode === "character"} disabled={!resolveConfiguredImageGenerationSettings(character.id,"facing").characterReferences?.[character.id]?.assetId} onChange={event=>setReferenceMode(event.target.checked ? "character" : "none")} />开启参考图</label>
            <label><input type="checkbox" checked={referenceMode === "avatar"} disabled={!character.avatar} onChange={event=>setReferenceMode(event.target.checked ? "avatar" : "none")} />开启参考头像</label>
            <p className="facing-auto-help">两项互斥；未设置参考图时可用头像，也可全部关闭。</p>
          </fieldset>}

        </>}
        {character.id === FACING_SHARED_CHARACTER_ID && draft.category === "portrait" && <label>通用NPC立绘<select value={draft.npcGender} onChange={event=>setDraft({...draft,npcGender:event.target.value as "male"|"female"})}><option value="male">男性NPC</option><option value="female">女性NPC</option></select></label>}
        {draft.category === "portrait" && <label>配套GIF／动图（可选）<input type="file" accept="image/gif,image/apng,image/webp,image/png,video/mp4,video/webm,video/quicktime,.apng" onChange={event => { const motion = event.currentTarget.files?.[0]; event.currentTarget.value = ""; setDraft({ ...draft, motion }); }} />{draft.motion?.name}</label>}
        {draft.asset?.motionMediaId && <button className="facing-small" onClick={() => void run(async () => { const updated = await setFacingAssetMotion(draft.asset!, null); setDraft({ ...draft, asset: updated }); onChange(); })}>移除配套动图</button>}

        {draft.category === "scene" && <fieldset><legend>这个场所可用的立绘（多选）</legend>{sprites.map(asset => <label key={asset.id} className="fmap-check"><input type="checkbox" checked={draft.portraitIds.includes(asset.id)} onChange={event => setDraft({ ...draft, portraitIds: event.target.checked ? [...draft.portraitIds, asset.id] : draft.portraitIds.filter(id => id !== asset.id) })} />{asset.folder && `${asset.folder} / `}{asset.npcGender?`${asset.npcGender==="female"?"女NPC":"男NPC"} · `:""}{asset.name}</label>)}</fieldset>}
        <button className="facing-primary" disabled={busy} onClick={() => void save()}>保存素材</button>
        {draft.asset && <div className="facing-choices"><button className="facing-small" onClick={() => void run(async () => { const source = await getThemeAssetDataUrl(draft.asset!.mediaId); if (!source) throw new Error("原图不存在。"); const blob = await (await fetch(source)).blob(); await downloadFile(blob, `${draft.name}.${blob.type.split("/")[1] || "png"}`); })}>下载原素材</button><button className="facing-small facing-delete" onClick={() => setDeleting([draft.asset!.id])}>删除素材</button></div>}
      </div>}
      {busy && <p role="status">处理中…<button className="facing-small" onClick={() => control.current?.abort()}>停止</button></p>}{error && !binding && <p className="facing-error" role="alert">{error}</p>}
    </main>
    {binding && <div className="facing-overlay">
      <section className="facing-sheet facing-scene-binding" role="dialog" aria-modal="true" aria-label="场所可用立绘">
        <header>
          <h2>{binding.batch ? "批量设置可用立绘" : `${binding.locations[0]} · 可用立绘`}</h2>
          <button type="button" className="facing-small" disabled={busy}
            onClick={() => { setBinding(undefined); setError(""); }}>取消</button>
        </header>
        {binding.batch && <>
          <p className="facing-scene-binding-targets">{binding.locations.join("、")}</p>
          <p className="facing-auto-help">应用后，所选场景的可用立绘都会替换为这次勾选的立绘。打开时默认勾选这些场景原本共同可用的立绘。</p>
        </>}
        <fieldset className="facing-scene-binding-list" disabled={busy} aria-label="选择立绘">
          {sprites.map(asset => <label key={asset.id} className="fmap-check">
            <input type="checkbox" checked={binding.ids.includes(asset.id)} onChange={event =>
              setBinding({ ...binding, ids: event.target.checked ? [...binding.ids, asset.id] : binding.ids.filter(id => id !== asset.id) })}/>
            <span>{asset.folder && `${asset.folder} / `}{asset.npcGender && `${asset.npcGender === "female" ? "女NPC" : "男NPC"} · `}{asset.name}</span>
          </label>)}
        </fieldset>
        {!sprites.length && <p className="facing-empty">请先在素材库添加立绘。</p>}
        {error && <p className="facing-error" role="alert">{error}</p>}
        <button type="button" className="facing-primary" disabled={busy || (binding.batch && !binding.ids.length)}
          onClick={() => void saveBinding()}>
          {busy ? "保存中…" : binding.batch ? `应用到 ${binding.locations.length} 个场景` : "保存场所立绘"}
        </button>
      </section>
    </div>}
    {deleting && <ConfirmDialog title="删除素材？" message={`删除选中的${deleting.length}项素材？`} confirmLabel="确认删除" onCancel={() => setDeleting(undefined)} onConfirm={() => void run(async () => { await onDelete(deleting); setDeleting(undefined); setSelected(new Set()); setDraft(undefined); onChange(); })} />}
  </>;
}
