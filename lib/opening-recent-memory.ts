import { filterTimelineByAllowedSources, loadNativeTimelineAsync, type NativeTimelineEntry } from "./short-term-assembler";
import { loadMemoryConfig } from "./memory-storage";
import { hiddenMemoryKeys, isMemoryEntryDeleted } from "./short-term-memory-records";
import { isNativeMemorySourceDeleted } from "./memory-source-deletions";
import { estimateTokens } from "./token-counter";

export type OpeningRecentMemory = { capturedAt: string; characters: Record<string, NativeTimelineEntry[]> };

/** Capture once at creation. Only text/provenance is saved; never copy media or fetch long/core memories. */
export async function captureOpeningRecentMemory(ids: string[], appId: "story" | "facing"): Promise<OpeningRecentMemory> {
  const capturedAt = new Date().toISOString();
  const config = loadMemoryConfig();
  const characters: OpeningRecentMemory["characters"] = {};
  for (const id of new Set(ids)) {
    const timeline = await loadNativeTimelineAsync(id, { appId });
    const entries = filterTimelineByAllowedSources(timeline, config.shortTermAllowedSources)
      .filter(entry => entry.timestamp <= capturedAt).map(entry => ({
        id: entry.id, sourceApp: entry.sourceApp, sourceDetail: entry.sourceDetail, sessionId: entry.sessionId,
        groupSessionId: entry.groupSessionId, customAppId: entry.customAppId, timestamp: entry.timestamp, content: entry.content,
      })).sort((a,b) => a.timestamp.localeCompare(b.timestamp));
    let total = entries.reduce((sum, entry) => sum + estimateTokens(entry.content) + 4, 0), start = 0;
    while (config.shortTermTokenBudget > 0 && total > config.shortTermTokenBudget && start < entries.length) {
      total -= estimateTokens(entries[start++].content) + 4;
    }
    characters[id] = entries.slice(start);
  }
  return { capturedAt, characters };
}

/** Reading a snapshot never merges new manual/native memories. Explicit source deletions still apply. */
export function openingRecentMemoryText(snapshot: OpeningRecentMemory | undefined, characterId: string): string {
  if (!snapshot) return "";
  const hidden = hiddenMemoryKeys(characterId);
  return filterTimelineByAllowedSources(snapshot.characters[characterId] ?? [], loadMemoryConfig().shortTermAllowedSources)
    .filter(entry => !isMemoryEntryDeleted(entry, hidden) && !isNativeMemorySourceDeleted(characterId, entry))
    .map(entry => entry.content).join("\n\n");
}
