export type IntroMode = "classic" | "off" | "bow";
const key = "momo.skipIntro";
export function readIntro(): IntroMode {
  try {
    const value = localStorage.getItem(key);
    return value === "1" ? "off" : value === "bow" ? "bow" : "classic";
  } catch { return "classic"; }
}
export function saveIntro(mode: IntroMode) {
  localStorage.setItem(key, mode === "off" ? "1" : mode === "bow" ? "bow" : "0");
}
