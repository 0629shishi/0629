import { StoryImageReferenceChoice } from "./story-image-reference-choice";
import { ImageFavoriteButton } from "@/components/favorites/image-favorite-button";
import { loadCharacters } from "@/lib/character-storage";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { GeneratedImagePromptDialog } from "@/components/chat/generated-image-prompt-dialog";
import { MediaPreviewOverlay } from "@/components/chat/media-preview-overlay";
import { ShownImage } from "@/components/ui/shown-image";
import { generatedImageFilename } from "@/lib/image-generation-service";
import { loadMediaBlob } from "@/lib/media-cache-storage";
import { resolveStoryIllustrationReferences } from "@/lib/story-illustration";
import { loadStoryGlobalSettings, type StoryIllustration, type StoryIllustrationDetails } from "@/lib/story-storage";

export function StoryIllustrationView({ leadId, illustration, pending, onRegenerate, selecting, isGroup, participantIds = [], sourceId, identityId }: {
  isGroup: boolean;
  participantIds?: string[];
  sourceId?: string;
  identityId?: string | null;
  leadId: string;
  illustration?: StoryIllustration;
  pending: boolean;
  onRegenerate: (details: StoryIllustrationDetails) => Promise<void>;
  selecting: boolean;
}) {
  const [showPreview, setShowPreview] = useState(false);
  const [preview, setPreview] = useState<{ ref: string; url: string; name: string } | { ref: string; missing: true }>();
  const [draft, setDraft] = useState<StoryIllustrationDetails>();
  const [error, setError] = useState("");
  const mediaRef = illustration?.state === "ready" ? illustration.mediaRef : undefined;
  const previewRef = showPreview ? mediaRef : undefined;

  useEffect(() => {
    if (!previewRef) return;
    let active = true;
    let url: string | undefined;
    void loadMediaBlob(previewRef).then(media => {
      if (!active) return;
      if (!media) { setPreview({ ref: previewRef, missing: true }); return; }
      url = URL.createObjectURL(media.blob);
      setPreview({ ref: previewRef, url, name: generatedImageFilename("剧情插图", media.mimeType) });
    }).catch(() => { if (active) setPreview({ ref: previewRef, missing: true }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [previewRef]);

  const original = illustration?.details;
  const focusId = original?.characterId ?? leadId;
  const references = draft ? resolveStoryIllustrationReferences(leadId, draft.characterId) : undefined;

  function closePreview() {
    setShowPreview(false);
    setPreview(undefined);
  }

  function openEditor() {
    const { hasCharacterReference, hasUserReference } = resolveStoryIllustrationReferences(leadId, focusId);
    closePreview();
    setError("");
    const settings = loadStoryGlobalSettings().illustration;
    const referenceMode = isGroup ? original?.referenceMode ?? settings?.referenceMode ?? "text" : undefined;
    const characterInFrame = !original?.depictedCharacterIds || original.depictedCharacterIds.includes(focusId);
    setDraft({
      characterId: focusId,
      referenceMode,
      participantIds: [leadId,...participantIds], depictedCharacterIds: original?.depictedCharacterIds, userVisible: original?.userVisible,
      description: original?.description ?? "",
      useCharacterReference: isGroup ? referenceMode === "depicted" : hasCharacterReference && characterInFrame,
      useUserReference: (!isGroup || referenceMode === "depicted") && hasUserReference
        && (original?.useUserReference ?? (settings?.includeUserReference === true && original?.userVisible === true)),
    });
  }

  async function regenerate() {
    if (!draft?.description.trim() || pending) return;
    setError("");
    try {
      await onRegenerate({ ...draft, description: draft.description.trim(),
        useCharacterReference: isGroup ? draft.referenceMode === "depicted" : draft.useCharacterReference,
        useUserReference: draft.referenceMode !== "text" && draft.useUserReference && references?.hasUserReference === true,
      });
      setDraft(undefined);
      setShowPreview(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "图片生成失败，请重试。");
    }
  }

  const displayedPreview = preview?.ref === mediaRef ? preview : undefined;
  const loadedPreview = displayedPreview && "url" in displayedPreview ? displayedPreview : undefined;
  return <>
    {mediaRef ? <button className="story-illustration story-illustration-preview" type="button" aria-label="查看剧情图片原图"
      disabled={selecting} onPointerDown={event => event.stopPropagation()} onClick={() => setShowPreview(true)}>
      <ShownImage mediaRef={mediaRef} alt="本轮剧情插图" />
    </button> : pending ? <div className="story-illustration-pending" role="status">画面生成中…</div> : illustration?.state === "failed" ?
      <div className="story-illustration-failure">
        <span>剧情图未生成</span>
        {!selecting && <button type="button" onPointerDown={event => event.stopPropagation()} onClick={openEditor}>重试图片</button>}
      </div> : null}
    {mediaRef && !selecting && <ImageFavoriteButton category="story" sourceId={`${sourceId ?? mediaRef}:${mediaRef}`} mediaUrl={mediaRef} title="剧情插图" description={original?.description} participantIds={[...new Set([leadId,...participantIds])]} chatAccountId={null} userIdentityId={identityId} />}
    {showPreview && <div onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
      <MediaPreviewOverlay imageUrl={loadedPreview?.url}
        description={displayedPreview && "missing" in displayedPreview ? "图片文件无法读取，可以重新生成。" : undefined}
        saveFilename={loadedPreview?.name} onClose={closePreview}
        onRegenerate={openEditor} regenerating={pending} />
    </div>}
    {draft && typeof document !== "undefined" && createPortal(<GeneratedImagePromptDialog
      value={draft.description}
      descriptionLabel="画面描述"
      textOnly={draft.referenceMode === "text"}
      hideReferenceControls
      userReferenceLabel="使用用户参考图（用户出镜）"
      onChange={description => setDraft({ ...draft, description })}
      useReferenceImage={draft.useCharacterReference}
      onUseReferenceImageChange={useCharacterReference => setDraft({ ...draft, useCharacterReference })}
      hasReferenceImage={references?.hasCharacterReference === true}
      useUserReferenceImage={draft.useUserReference}
      onUseUserReferenceImageChange={useUserReference => setDraft({ ...draft, useUserReference })}
      hasUserReference={references?.hasUserReference === true}
      busy={pending}
      error={error}
      onConfirm={() => void regenerate()}
      onCancel={() => { if (!pending) setDraft(undefined); }}
    >
      {isGroup ? <>
        <StoryImageReferenceChoice value={draft.referenceMode} disabled={pending}
          onChange={referenceMode => setDraft({ ...draft, referenceMode })}/>
        {draft.referenceMode === "depicted" && <fieldset disabled={pending}>
          <legend>这张图的出镜人物</legend>
          {[...new Set([leadId, ...participantIds])].map(id => <label key={id} className="chat-generated-image-prompt-check">
            <input type="checkbox" checked={draft.depictedCharacterIds?.includes(id) === true} onChange={event =>
              setDraft({ ...draft, depictedCharacterIds: event.target.checked
                ? [...(draft.depictedCharacterIds ?? []), id]
                : (draft.depictedCharacterIds ?? []).filter(value => value !== id) })
            }/>{loadCharacters().find(item => item.id === id)?.name ?? id}
          </label>)}
          <button type="button" onClick={() => setDraft({ ...draft, depictedCharacterIds: [] })}>环境空镜（不附人物图）</button>
          <label className="chat-generated-image-prompt-check">
            <input type="checkbox" checked={draft.userVisible === true}
              onChange={event => setDraft({ ...draft, userVisible: event.target.checked })}/>用户本人出镜
          </label>
          {draft.userVisible && references?.hasUserReference && <label className="chat-generated-image-prompt-check">
            <input type="checkbox" checked={draft.useUserReference}
              onChange={event => setDraft({ ...draft, useUserReference: event.target.checked })}/>使用用户参考图
          </label>}
        </fieldset>}
      </> : <p className="chat-generated-image-prompt-empty-hint">
        {draft.useCharacterReference ? "自动使用角色参考图。" : "纯文字生图。"}
      </p>}
    </GeneratedImagePromptDialog>, document.body)}
  </>;
}
