import { kvEntries, kvGet } from "./kv-db";
import { IMAGE_PRODUCTS_KEY } from "./generated-image-products";
import { FACING_ASSETS_KEY, FACING_MEETING_PREFIX } from "./facing-storage";
import { iterateImageRecords } from "./image-backup-records";

export const IMAGE_BACKUP_MODULES = { facing: "面对面成品", story: "剧情成品", dwelling: "栖所生成图", favorites: "收藏图片", chat: "聊天与朋友圈" } as const;
export type ImageBackupModule = keyof typeof IMAGE_BACKUP_MODULES;
export type ImageBackupSelection = { modules: ImageBackupModule[]; chat: boolean; moments: boolean; days?: 3 | 7 | 15 };
export const DEFAULT_IMAGE_SELECTION: ImageBackupSelection = { modules: ["facing","story","dwelling","chat","favorites"], chat:true, moments:true };
export type ImagePath = Array<string | { id: string }>;
export type ImageTarget = { type: "idb"; db: string; store: string; key: string } | { type: "kv"; key: string };
export type ImageBinding = { module: ImageBackupModule; target: ImageTarget; path: ImagePath; ref: string;
  storage: "media" | "theme" | "inline"; at: string; guard?: Record<string,string>; inline?: boolean };
export type ImageCandidate = ImageBinding & { originalRef: string; lookupRef?: string };
export const imageToken = (binding: Pick<ImageBinding,"target"|"path">) => "image-backup://" + encodeURIComponent(JSON.stringify([binding.target,binding.path]));
const parse = (raw: string | null) => { try { return JSON.parse(raw || "null"); } catch { return null; } };
export function imagePathParent(value: any, path: ImagePath): { parent: any; key: string } | null {
  if (!path.length || typeof path.at(-1) !== "string") return null;
  let parent = value;
  for (const part of path.slice(0,-1)) {
    if (parent == null) return null;
    parent = typeof part === "string" ? parent[part] : Array.isArray(parent) ? parent.find(item => item?.id === part.id) : undefined;
  }
  return parent && typeof parent === "object" ? { parent, key:path.at(-1) as string } : null;
}
function imageRefAt(value:any,path:ImagePath):unknown {
  const location=imagePathParent(value,path);return location?(location.parent[location.key]||location.parent.imageBackupRefs?.[location.key]):undefined;
}
export async function imageBackupCandidates(selection: ImageBackupSelection = DEFAULT_IMAGE_SELECTION): Promise<ImageCandidate[]> {
  const found: ImageCandidate[] = [], selected = new Set(selection.modules), cutoff = selection.days ? Date.now()-selection.days*86400000 : 0;
  const add = (module: ImageBackupModule, target: ImageTarget, path: ImagePath, originalRef: unknown, at: string, storage: ImageBinding["storage"] = "media", guard?: Record<string,string>) => {
    if (typeof originalRef !== "string" || !originalRef) return;
    const inline = originalRef.startsWith("data:");
    if (inline && !originalRef.startsWith("data:image/")) return;
    const binding: ImageCandidate = { module,target,path,originalRef,ref:originalRef,at,storage:inline?"inline":storage,guard,inline };
    if (inline) binding.ref = imageToken(binding);
    found.push(binding);
  };
  if (selected.has("facing")) {
    for (const asset of parse(kvGet(FACING_ASSETS_KEY)) ?? []) if (asset.generated && asset.mediaType?.startsWith("image/")) add("facing",{type:"kv",key:FACING_ASSETS_KEY},[{id:asset.id},"mediaId"],imageRefAt(asset,["mediaId"]),asset.createdAt || "", "theme");
    // Meeting references use assets above; uploaded photos are not generated products.
  }
  if (selected.has("story")) for await (const row of iterateImageRecords("AiPhoneStoryDB","messages")) {
    const message = row.value, target: ImageTarget = {type:"idb",db:"AiPhoneStoryDB",store:"messages",key:String(row.key)};
    const guard = {sessionId:message.sessionId};
    if (message.illustration?.state === "ready") add("story",target,["illustration","mediaRef"],imageRefAt(message,["illustration","mediaRef"]),message.createdAt,"media",guard);
    for (const version of message.replyVersions ?? []) if (version.illustration?.state === "ready") add("story",target,["replyVersions",{id:version.id},"illustration","mediaRef"],imageRefAt(version,["illustration","mediaRef"]),message.createdAt,"media",guard);
  }
  const products = parse(kvGet(IMAGE_PRODUCTS_KEY));
  for (const product of Array.isArray(products) ? products : []) if (selected.has(product.source)) add(product.source,{type:"kv",key:IMAGE_PRODUCTS_KEY},[{id:product.id},"mediaRef"],imageRefAt(product,["mediaRef"]),product.createdAt);
  if (selected.has("dwelling")) for await (const row of iterateImageRecords("AiPhoneDwellingDB","layouts")) {
    for (const room of row.value.data?.rooms ?? []) add("dwelling",{type:"idb",db:"AiPhoneDwellingDB",store:"layouts",key:String(row.key)},["data","rooms",{id:room.id},"imageAssetId"],imageRefAt(room,["imageAssetId"]),row.value.updatedAt,"media",{characterId:row.value.characterId});
  }
  if (selected.has("chat") && selection.chat) for await (const row of iterateImageRecords("AiPhoneChatDB","messages")) {
    const message = row.value;
    if (cutoff && Date.parse(message.createdAt) < cutoff) continue;
    const target: ImageTarget = {type:"idb",db:"AiPhoneChatDB",store:"messages",key:String(row.key)}, guard = {sessionId:message.sessionId};
    if (message.mediaType === "image" || message.mediaType === "moment_share" || message.mediaData?.fileType === "image") {
      const before=found.length;
      add("chat",target,["mediaUrl"],imageRefAt(message,["mediaUrl"]),message.createdAt,"media",guard);
      if(found.length>before&&typeof message.mediaData?.imageGenerationMediaRef==="string") found.at(-1)!.lookupRef=message.mediaData.imageGenerationMediaRef;
    }
    add("chat",target,["mediaData","imageGenerationMediaRef"],imageRefAt(message,["mediaData","imageGenerationMediaRef"]),message.createdAt,"media",guard);
  }
  if (selected.has("chat") && selection.moments) for await (const row of iterateImageRecords("AiPhoneMomentsDB","posts")) {
    const post = row.value, at = post.createdAt;
    if (cutoff && Date.parse(at) < cutoff) continue;
    const guard=Object.fromEntries(["authorId","userIdentityId","chatAccountId"].filter(key=>typeof post[key]==="string").map(key=>[key,post[key]]));
    add("chat",{type:"idb",db:"AiPhoneMomentsDB",store:"posts",key:String(row.key)},["photoUrl"],imageRefAt(post,["photoUrl"]),at, post.photoUrl?.startsWith("asset://")?"theme":"media",guard);
  }
  if (selected.has("favorites")) for await (const {key,value} of iterateImageRecords("AiPhoneFavoritesDB","items")) {
    const target: ImageTarget = {type:"idb",db:"AiPhoneFavoritesDB",store:"items",key:String(key)};
    for (const entry of value.entries ?? []) {
      if (!entry.id || !(entry.mediaType==="image" || entry.mediaData?.fileType==="image" || entry.mediaType==="moment_share")) continue;
      const path:ImagePath=["entries",{id:entry.id}], guard={scopeKey:value.scopeKey};
      const original=imageRefAt(entry,["mediaData","imageGenerationMediaRef"]);
      const before=found.length;
      add("favorites",target,[...path,"mediaUrl"],imageRefAt(entry,["mediaUrl"]) || original,entry.createdAt,"media",guard);
      if(found.length>before&&typeof original==="string"&&original.startsWith("media-store://"))found.at(-1)!.lookupRef=original;
      add("favorites",target,[...path,"mediaData","imageGenerationMediaRef"],original,entry.createdAt,"media",guard);
    }
  }
  // Pending images are still user data, even before their parent messages are restored.
  for await (const row of iterateImageRecords("AiPhoneImageRestoreDB","pending")) {
    const entry=row.value.entry;if(!Array.isArray(entry?.bindings)||!row.value.blob?.size)continue;
    for(const binding of entry.bindings)if(validImageBinding(binding)&&selected.has(binding.module)) {
      if(binding.module==="chat"&&(cutoff&&Date.parse(binding.at)<cutoff
        || binding.target.type==="idb"&&(binding.target.db==="AiPhoneMomentsDB"?!selection.moments:!selection.chat)))continue;
      found.push({...binding,originalRef:binding.ref,lookupRef:`pending-image://${row.key}`});
    }
  }
  // Role backgrounds/avatars or settings can reuse a content picture; keep those resident copies.
  return found;
}
export function contentImageStorageKeys(candidates: ImageCandidate[]) {
  const refs = new Set(candidates.map(item => item.originalRef.replace(/^(?:asset|theme-asset):\/\//,"")));
  const residentText = kvEntries().filter(({key}) => key !== FACING_ASSETS_KEY && key !== IMAGE_PRODUCTS_KEY && !key.startsWith(FACING_MEETING_PREFIX)).map(({value}) => value);
  const protectedRef = (ref: string) => residentText.some(raw => raw.includes(ref));
  const protectedMedia = new Set(residentText.flatMap(raw => [...raw.matchAll(/media-store:\/\/([a-zA-Z0-9_-]+)/g)].map(match=>match[1])));
  return { protectedMedia,media:new Set([...refs].filter(ref => ref.startsWith("media-store://") && !protectedRef(ref)).map(ref => ref.slice(14))),
    theme:new Set([...refs].filter(ref => !ref.includes(":") && !protectedRef(ref))) };
}
export function validImageBinding(value: any): value is ImageBinding {
  if (!value || !Object.hasOwn(IMAGE_BACKUP_MODULES,value.module) || !["media","theme","inline"].includes(value.storage) || typeof value.ref !== "string" || typeof value.at !== "string") return false;
  if (!Array.isArray(value.path) || value.path.length > 12 || !value.path.length || value.path.some((part: any) => typeof part === "string" ? ["__proto__","prototype","constructor"].includes(part) : !part || typeof part.id !== "string")) return false;
  const last = value.path.at(-1);
  if (!["mediaId","mediaRef","imageAssetId","mediaUrl","photoUrl","imageGenerationMediaRef"].includes(last)) return false;
  const target = value.target;
  const path=value.path;
  if (target?.type === "kv") return path.length===2 && typeof path[0]==="object"
    && (target.key===FACING_ASSETS_KEY&&value.module==="facing"&&last==="mediaId"
      || target.key===IMAGE_PRODUCTS_KEY&&["story","dwelling"].includes(value.module)&&last==="mediaRef");
  if(target?.type!=="idb"||typeof target.key!=="string")return false;
  const source=target.db+"/"+target.store;
  if(source==="AiPhoneFavoritesDB/items")return value.module==="favorites" && path[0]==="entries" && typeof path[1]==="object" &&
    (path.length===3 && last==="mediaUrl" || path.length===4 && path[2]==="mediaData" && last==="imageGenerationMediaRef");
  if(source==="AiPhoneStoryDB/messages")return value.module==="story"&&(path.length===2&&path[0]==="illustration"&&last==="mediaRef"||path.length===4&&path[0]==="replyVersions"&&typeof path[1]==="object"&&path[2]==="illustration"&&last==="mediaRef");
  if(source==="AiPhoneChatDB/messages")return value.module==="chat"&&(path.length===1&&last==="mediaUrl"||path.length===2&&path[0]==="mediaData"&&last==="imageGenerationMediaRef");
  if(source==="AiPhoneMomentsDB/posts")return value.module==="chat"&&path.length===1&&last==="photoUrl";
  return source==="AiPhoneDwellingDB/layouts"&&value.module==="dwelling"&&path.length===4&&path[0]==="data"&&path[1]==="rooms"&&typeof path[2]==="object"&&last==="imageAssetId";
}
