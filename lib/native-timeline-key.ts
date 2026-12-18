import type { NativeTimelineEntry } from "./short-term-assembler";

// Stable identity for a native timeline source entry. Used by memory repair,
// deletion bookkeeping and calendar de-duplication across the merged code lines.
export function getNativeTimelineEntryKey(entry: NativeTimelineEntry): string {
  return [
    entry.sourceApp,
    entry.sourceDetail ?? "",
    entry.sessionId ?? "",
    entry.groupSessionId ?? "",
    entry.customAppId ?? "",
    entry.id,
  ].join(":");
}
