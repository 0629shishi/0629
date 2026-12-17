import { kvGet, kvSet, registerKvMigration } from "./kv-db";

const SCALE_KEY = "ai_phone_story_floating_phone_scale_v1";
registerKvMigration(SCALE_KEY);

export function normalizeFloatingPhoneScale(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.round(Math.max(0.8, Math.min(1, value)) * 100) / 100 : 1;
}

export function loadFloatingPhoneScale(): number {
    const saved = kvGet(SCALE_KEY);
    return saved === null || !saved.trim() ? 1 : normalizeFloatingPhoneScale(Number(saved));
}

export function saveFloatingPhoneScale(value: number): number {
    const scale = normalizeFloatingPhoneScale(value);
    kvSet(SCALE_KEY, String(scale));
    return scale;
}

const LAUNCHER_POSITION_KEY = "ai_phone_story_floating_phone_position_v1";
registerKvMigration(LAUNCHER_POSITION_KEY);

type LauncherPosition = { x: number; y: number };

export function loadFloatingPhonePosition(): LauncherPosition | null {
    try {
        const position = JSON.parse(kvGet(LAUNCHER_POSITION_KEY) || "null");
        if (Number.isFinite(position?.x) && Number.isFinite(position?.y)) {
            return { x: Math.min(1, Math.max(0, position.x)), y: Math.min(1, Math.max(0, position.y)) };
        }
    } catch { /* Fall back to the default corner for older or invalid settings. */ }
    return null;
}

export function saveFloatingPhonePosition(position: LauncherPosition) {
    kvSet(LAUNCHER_POSITION_KEY, JSON.stringify(position));
}
