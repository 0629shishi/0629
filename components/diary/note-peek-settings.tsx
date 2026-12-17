"use client";

import { useEffect, useState } from "react";
import { loadDiaryEntryFontAssetId, loadDiaryEntryFontScale } from "@/lib/diary-entry-storage";
import { loadPersonalNotePeekPreferences, NOTE_PEEK_PREFS_EVENT, savePersonalNotePeekPreferences } from "@/lib/personal-note-peek-preferences";
import { getThemeAssetDataUrl, saveThemeAssetFromBlob } from "@/lib/theme-storage";
import { useDiaryPaperFont } from "./use-diary-paper-font";

export function useNoteReactionPaperFont() {
  const [preferences, setPreferences] = useState(loadPersonalNotePeekPreferences);
  const [data, setData] = useState<{ id: string; url: string }>();
  const assetId = preferences.font === "diary" ? loadDiaryEntryFontAssetId()
    : preferences.font === "custom" ? preferences.fontAssetId : null;
  useEffect(() => {
    const refresh = () => setPreferences(loadPersonalNotePeekPreferences());
    window.addEventListener(NOTE_PEEK_PREFS_EVENT, refresh);
    return () => window.removeEventListener(NOTE_PEEK_PREFS_EVENT, refresh);
  }, []);
  useEffect(() => {
    if (!assetId) return;
    let active = true;
    void getThemeAssetDataUrl(assetId).then(url => {
      if (active && url) setData({ id: assetId, url });
    }).catch(() => {});
    return () => { active = false; };
  }, [assetId]);
  return useDiaryPaperFont(data && data.id === assetId ? data.url : null,
    preferences.font === "diary" ? loadDiaryEntryFontScale() : 1, "AIPhoneNoteReactionFont");
}

export function NotePeekSettings({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState(loadPersonalNotePeekPreferences);
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const fontAssetId = draft.font !== "custom" ? draft.fontAssetId
        : file ? await saveThemeAssetFromBlob(file, "font") : draft.fontAssetId;
      if (draft.font === "custom" && !fontAssetId) throw new Error("请选择字体文件。");
      await savePersonalNotePeekPreferences({ ...draft, fontAssetId });
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "设置保存失败。"); }
    finally { setBusy(false); }
  }
  return <div className="nw-modal-backdrop note-action-overlay">
    <section className="note-action-dialog" role="dialog" aria-modal="true" aria-label="观后感设置">
      <header className="note-action-header"><h2>观后感设置</h2></header>
      <div className="note-action-body">
        <label className="note-action-field">默认偷看方式
          <select value={draft.mode} disabled={busy} onChange={event => setDraft({ ...draft, mode: event.target.value === "online" ? "online" : "offline" })}>
            <option value="online">线上查看</option><option value="offline">线下翻看</option>
          </select>
        </label>
        <label className="note-action-field">观后感提示词
          <textarea value={draft.prompt} onChange={event => setDraft({ ...draft, prompt: event.target.value })}
            rows={3} maxLength={2400} disabled={busy} placeholder="例如，先想起双方经历过的事，再写看完手记后的心声。" />
        </label>
        <label className="note-action-field">观后感字体
          <select value={draft.font} disabled={busy} onChange={event => {
            const font = event.target.value;
            setDraft({ ...draft, font: font === "custom" || font === "diary" ? font : "default" });
          }}>
            <option value="default">默认字体</option><option value="diary">跟随日记字体</option><option value="custom">自定义字体</option>
          </select>
        </label>
        {draft.font === "custom" && <label className="note-action-field">
          {file?.name || (draft.fontAssetId ? "更换自定义字体" : "上传字体")}
          <input type="file" accept=".ttf,.otf,.woff,.woff2" disabled={busy} onChange={event => setFile(event.target.files?.[0])}/>
        </label>}
        <button type="button" className="note-action-back" disabled={busy}
          onClick={() => { setDraft({ ...draft, font: "default", fontAssetId: undefined }); setFile(undefined); }}>重置字体</button>
        {error && <p role="alert" className="note-action-error">{error}</p>}
      </div>
      <footer className="note-action-footer">
        <button type="button" className="note-action-back" disabled={busy} onClick={onClose}>取消</button>
        <button type="button" className="diary-entry-confirm-btn" disabled={busy} onClick={() => void save()}>{busy ? "保存中…" : "保存"}</button>
      </footer>
    </section>
  </div>;
}
