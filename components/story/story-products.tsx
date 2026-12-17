"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, X, Download } from "lucide-react";
import { ShownImage } from "@/components/ui/shown-image";
import { useImageRestoreRevision } from "@/components/ui/use-image-restore-revision";
import type { Character } from "@/lib/character-types";
import { collectStoryImageProducts, IMAGE_PRODUCTS_CHANGED, loadImageProducts, storyProductSource, type ImageProduct } from "@/lib/generated-image-products";
import { loadStorySessions, type StoryGroup } from "@/lib/story-storage";
import { loadMediaBlob } from "@/lib/media-cache-storage";
import { downloadFile } from "@/lib/download-utils";
import "@/styles/story-image-tools.css";

const PAGE_SIZE = 24;
const FILTERS = [
  { id: "all", label: "全部" },
  { id: "main", label: "主线" },
  { id: "branch", label: "分线" },
  { id: "group", label: "多人组" },
] as const;
type Filter = typeof FILTERS[number]["id"];

function ProductImage({ product }: { product: ImageProduct }) {
  const element = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!element.current || near || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [near]);
  return <div className="story-product-thumbnail" ref={element}>
    {near ? <ShownImage mediaRef={product.mediaRef} alt={product.title}/> : <span>图片预览</span>}
  </div>;
}

export function StoryProducts({ initialCharacterId, characters, groups, onBack }: {
  initialCharacterId: string;
  characters: Character[];
  groups: StoryGroup[];
  onBack: () => void;
}) {
  const [characterId, setCharacterId] = useState(initialCharacterId);
  const [filter, setFilter] = useState<Filter>("all");
  const [products, setProducts] = useState<ImageProduct[]>(loadImageProducts);
  const [preview, setPreview] = useState<ImageProduct>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const revision = useImageRestoreRevision();

  useEffect(() => {
    let alive = true;
    const reload = () => { if (alive) setProducts(loadImageProducts()); };
    reload();
    void collectStoryImageProducts().then(reload).catch(() => {
      if (alive) setError("历史图片归集失败，请返回后重试。");
    }).finally(() => { if (alive) setLoading(false); });
    window.addEventListener(IMAGE_PRODUCTS_CHANGED, reload);
    return () => { alive = false; window.removeEventListener(IMAGE_PRODUCTS_CHANGED, reload); };
  }, [revision]);

  const sections = useMemo(() => {
    const groupById = new Map(groups.map(group => [group.id, group]));
    const sessionById = new Map(loadStorySessions().map(session => [session.id, session]));
    const sectionsById = new Map<string, { heading: string; products: ImageProduct[] }>();
    const matching = products.filter(product => {
      if (product.source !== "story") return false;
      const group = product.ownerKey.startsWith("group:") ? groupById.get(product.ownerKey.slice(6)) : undefined;
      return product.ownerKey === `single:${characterId}` || product.participantIds?.includes(characterId)
        || group?.characterIds.includes(characterId);
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    let count = 0;
    for (const product of matching) {
      const isGroup = product.ownerKey.startsWith("group:");
      const group = isGroup ? groupById.get(product.ownerKey.slice(6)) : undefined;
      const session = product.sessionId ? sessionById.get(product.sessionId) : undefined;
      const source = session ? storyProductSource(session, group?.name) : product.storySource;
      const category = isGroup ? "group" : source?.kind === "main" ? "main" : "branch";
      if (filter !== "all" && filter !== category) continue;
      count++;
      if (count > limit) continue;

      const owner = isGroup ? group?.name || source?.groupName || "旧多人组" : "单人";
      const name = source?.name || product.title;
      const line = source?.kind === "main" ? "主线剧情" : source?.kind === "branch"
        ? `分线「${name}」` : source?.kind === "independent" ? `独立剧情「${name}」` : `旧成品「${name}」`;
      const key = JSON.stringify([product.ownerKey, product.sessionId ?? name]);
      const existing = sectionsById.get(key);
      if (existing) existing.products.push(product);
      else sectionsById.set(key, { heading: `${owner} · ${line}`, products: [product] });
    }
    return { items: [...sectionsById], count };
  }, [characterId, filter, groups, limit, products]);

  async function save(product: ImageProduct) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const media = await loadMediaBlob(product.mediaRef);
      if (!media?.blob.size) throw new Error("原图暂时无法读取，可以导入图片专项备份后重试。");
      const ext = media.mimeType === "image/jpeg" ? "jpg" : media.mimeType.split("/")[1]?.split(";")[0] || "png";
      await downloadFile(media.blob, `${product.title.replace(/[\\/:*?"<>|]/g, "_")}.${ext}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return <section className="story-settings-page story-products">
    <header className="story-settings-header story-products-header" inert={!!preview}>
      <button type="button" aria-label="返回剧情设置" onClick={onBack}><ChevronLeft size={20}/></button>
      <strong>生图成品</strong>
      <select aria-label="查看角色的生图成品" value={characterId} onChange={event => {
        setCharacterId(event.target.value);
        setFilter("all");
        setLimit(PAGE_SIZE);
        setError("");
      }}>
        {!characters.some(character => character.id === characterId) && <option value={characterId}>当前角色</option>}
        {characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
      </select>
    </header>
    <main className="story-settings-scroll" inert={!!preview}>
      <div className="story-products-filters" role="group" aria-label="成品分类">
        {FILTERS.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => {
          setFilter(item.id);
          setLimit(PAGE_SIZE);
        }}>{item.label}</button>)}
      </div>
      {sections.items.map(([key, section]) => <section className="story-products-section" key={key}>
        <h2>{section.heading}</h2>
        <div className="story-products-grid">{section.products.map(product => <article key={product.id}>
          <button type="button" className="story-product-open" aria-label={`查看${product.title}原图`}
            onClick={() => { setError(""); setPreview(product); }}>
            <ProductImage product={product}/>
            <small>{new Date(product.createdAt).toLocaleString("zh-CN")}</small>
          </button>
          <button type="button" disabled={busy} onClick={() => void save(product)}><Download size={14}/>保存原图</button>
        </article>)}</div>
      </section>)}
      {sections.count > limit && <button type="button" className="story-settings-primary" onClick={() => setLimit(value => value + PAGE_SIZE)}>加载更多成品</button>}
      {!sections.count && <p className="story-settings-note" role="status">{loading ? "正在归集已保存的图片…" : "这个角色在当前分类还没有成品。"}</p>}
      {!preview && error && <p role="alert">{error}</p>}
    </main>
    {preview && <div className="story-dialog-backdrop" onClick={() => { if (!busy) setPreview(undefined); }}>
      <section className="story-dialog story-product-dialog" role="dialog" aria-modal="true" aria-label="剧情成品原图"
        onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === "Escape" && !busy) setPreview(undefined); }}>
        <header><strong>{preview.title}</strong><button type="button" aria-label="关闭原图" disabled={busy} autoFocus onClick={() => setPreview(undefined)}><X size={18}/></button></header>
        <ShownImage mediaRef={preview.mediaRef} alt={preview.title}/>
        <p>{preview.description}</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" className="story-settings-primary" disabled={busy} onClick={() => void save(preview)}>{busy ? "保存中…" : "保存原图"}</button>
      </section>
    </div>}
  </section>;
}
