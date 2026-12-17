import { kvGet, kvUpdatePersisted, registerKvMigration } from "./kv-db";
import type { StorySession } from "./story-storage";

export const IMAGE_PRODUCTS_KEY = "ai_phone_generated_image_products_v1";
export const IMAGE_PRODUCTS_CHANGED = "generated-image-products-changed";
registerKvMigration(IMAGE_PRODUCTS_KEY);
export type ImageProduct = {
  id: string; source: "story" | "dwelling"; ownerKey: string; participantIds: string[];
  mediaRef: string; title: string; description: string; createdAt: string;
  sessionId?: string; messageId?: string; versionId?: string; roomId?: string;
  storySource?: ReturnType<typeof storyProductSource>;
};

export function storyProductSource(session: StorySession, groupName?: string) {
  const kind = session.independentStory ? "independent" : !session.branchId || session.branchId === "main" ? "main" : "branch";
  return { kind, name: session.branchName || session.title || undefined, groupName };
};
export function loadImageProducts(): ImageProduct[] {
  try { const value = JSON.parse(kvGet(IMAGE_PRODUCTS_KEY) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
export async function retainImageProducts(products: ImageProduct[]) {
  if (!products.length) return;
  await kvUpdatePersisted(IMAGE_PRODUCTS_KEY, raw => {
    let current: ImageProduct[] = []; try { current = JSON.parse(raw || "[]"); } catch { /* keep new products */ }
    const map = new Map((Array.isArray(current) ? current : []).map(item => [item.id, item]));
    const imageKey=(item:ImageProduct)=>JSON.stringify([item.source,item.ownerKey,item.mediaRef]);
    const byImage = new Map([...map.values()].map(item => [imageKey(item), item]));
    for (const product of products) {
      const existing = map.get(product.id) ?? byImage.get(imageKey(product));
      if (!existing) {
        map.set(product.id, product);
        byImage.set(imageKey(product), product);
      } else if (!existing.storySource && product.storySource && existing.sessionId === product.sessionId) {
        map.set(existing.id, { ...existing, storySource: product.storySource });
      }
    }
    return JSON.stringify([...map.values()]);
  });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(IMAGE_PRODUCTS_CHANGED));
}
export const imageProductUsesMedia = (ref: string) => loadImageProducts().some(item => item.mediaRef === ref);

/** Index existing, still-saved versions without copying the original media. */
export async function collectStoryImageProducts() {
  const storage = await import("./story-storage");
  await storage.hydrateStoryStorage();
  const products: ImageProduct[] = [];
  const groups = new Map(storage.loadStoryGroups().map(group => [group.id, group.name]));
  for (const session of storage.loadStorySessions()) for (const message of storage.loadStoryMessages(session.id)) {
    const versions = [storage.storyReplyVersion(message), ...(message.replyVersions ?? [])];
    for (const version of versions) if (version.illustration?.state === "ready" && version.illustration.mediaRef) {
      const mediaRef = version.illustration.mediaRef;
      products.push({ id: JSON.stringify([message.id, version.id, mediaRef]), source: "story", mediaRef,
        ownerKey: storage.getStorySessionOwnerKey(session), participantIds: session.participantIds ?? [session.characterId],
        title: session.branchName || session.title || "剧情图片", description: version.illustration.details?.description || "",
        createdAt: message.createdAt, sessionId: session.id, messageId: message.id, versionId: version.id,
        storySource: storyProductSource(session, session.ownerType === "group" ? groups.get(session.ownerId ?? "") : undefined) });
    }
  }
  await retainImageProducts(products);
}
