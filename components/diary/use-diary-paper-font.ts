import { useEffect, type CSSProperties } from "react";

const FAMILY = "AIPhoneDiaryEntryUserFont";

export function useDiaryPaperFont(dataUrl: string | null, scale: number, family = FAMILY): CSSProperties {
  useEffect(() => {
    if (!dataUrl) return;
    const node = document.createElement("style");
    node.textContent = `@font-face{font-family:"${family}";src:url("${dataUrl}");font-display:swap;}`;
    document.head.append(node);
    return () => { node.remove(); };
  }, [dataUrl, family]);

  return {
    ...(dataUrl ? { "--diary-entry-font-family": `"${family}", "NoteWall Ximai", var(--app-font-family)` } : {}),
    "--diary-entry-font-scale": String(scale),
  } as CSSProperties;
}
