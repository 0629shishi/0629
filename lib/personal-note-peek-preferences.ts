import { kvGet, kvUpdatePersisted, registerKvMigration } from "./kv-db";
import type { NotePeekMode } from "./personal-note-reaction-storage";

export const NOTE_PEEK_PREFS_EVENT = "personal-note-peek-prefs-updated";
const KEY = "ai_phone_note_peek_preferences_v1";
registerKvMigration(KEY);

export type NotePeekPreferences = {
  mode: NotePeekMode;
  prompt: string;
  font: "default" | "diary" | "custom";
  fontAssetId?: string;
};

export function loadPersonalNotePeekPreferences(): NotePeekPreferences {
  try {
    const raw = JSON.parse(kvGet(KEY) || "{}");
    return {
      mode: raw.mode === "online" ? "online" : "offline",
      prompt: typeof raw.prompt === "string" ? raw.prompt : "",
      font: raw.font === "diary" || raw.font === "custom" ? raw.font : "default",
      fontAssetId: typeof raw.fontAssetId === "string" ? raw.fontAssetId : undefined,
    };
  } catch { return { mode: "offline", prompt: "", font: "default" }; }
}

export async function savePersonalNotePeekPreferences(preferences: NotePeekPreferences) {
  await kvUpdatePersisted(KEY, () => JSON.stringify({ ...preferences, prompt: preferences.prompt.trim().slice(0, 2400) }));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(NOTE_PEEK_PREFS_EVENT));
}
