"use client";

import { useEffect, useState } from "react";
import { loadMediaObjectUrl } from "@/lib/media-cache-storage";
import { useImageRestoreRevision } from "./use-image-restore-revision";

export function ShownImage({ mediaRef, file, className, alt = "参考图片" }: { mediaRef?: string; file?: File; className?: string; alt?: string }) {
  const [image, setImage] = useState<{ source: string | File; url: string }>();
  const source = file ?? mediaRef;
  const restoreRevision = useImageRestoreRevision();
  useEffect(() => {
    let current = true;
    let objectUrl: string | null = null;
    if (source) void (typeof source === "string" ? loadMediaObjectUrl(source) : Promise.resolve(URL.createObjectURL(source)))
      .then(url => {
        if (!url) return;
        if (!current) { URL.revokeObjectURL(url); return; }
        objectUrl = url;
        setImage({ source, url });
      }).catch(() => {});
    return () => { current = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source, restoreRevision]);
  if (!source) return null;
  return image?.source === source ? <img className={className} src={image.url} alt={alt} draggable={false} loading="lazy" decoding="async" /> : null;
}
