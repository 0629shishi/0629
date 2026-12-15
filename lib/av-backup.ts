import JSZip from "jszip";
import { iterateImageRecords, openImageRecordDb, updateImageRecord } from "./image-backup-records";
import { loadMediaBlob } from "./media-cache-storage";
import { getAudioBlob } from "./music-storage";
import { sha256BlobHex } from "./sha256-stream";
import type { DataModuleId } from "./data-management/types";

export const AV_SOURCES = {chat:"聊天音视频",voice:"聊天生成语音",music:"本地音乐",review:"年鉴背景音乐",favorites:"收藏音视频",other:"面对面语音及其他本地音视频"};
type Source = keyof typeof AV_SOURCES;
export type AvSelection = {sources:Source[];days?:number};
export const allAv:AvSelection={sources:Object.keys(AV_SOURCES) as Source[]};
const music="ai_phone_music_db_v1", cache="AiPhoneMediaCacheDB", pending="AiPhoneAvRestoreDB";
const targets = {review:["AiPhoneYearReviewsDB","reports"],chat:["AiPhoneChatDB","messages"],favorites:["AiPhoneFavoritesDB","items"],other:[cache,"entries"],music:[music,"tracks"]};
type Binding={source:Source;key:string;scope:string;entry?:string;at:string;remote?:string};
type Entry={hash:string;size:number;mime:string;bindings:Binding[]};
const av=(m:any)=>["audio","video"].includes(m?.mediaType)||["audio","video"].includes(m?.mediaData?.fileType);
const chosen=(b:Binding,s:AvSelection)=>s.sources.includes(b.source) &&
  (!s.days || !["chat","voice"].includes(b.source) || Date.parse(b.at)>=Date.now()-s.days*86400000);

export function stripAv(db:string,store:string,value:any) {
  if(db===targets.review[0] && value.music?.size)return {...value,music:undefined,musicOmitted:true};
  if(db===music && store==="audio_blobs") return undefined;
  if(db===cache && ["audio","video"].includes(value.mediaCategory)) return {...value,blob:new Blob([],{type:value.mimeType})};
  const clean=(m:any)=>av(m) && m.mediaUrl?.startsWith("data:") ? {...m,mediaUrl:"",avOmitted:true} : m;
  if(db==="AiPhoneChatDB" && store==="messages") return clean(value);
  if(db==="AiPhoneFavoritesDB")return {...value,entries:value.entries.map(clean)};
  return value;
}
async function read(ref:string) {
  if(ref.startsWith("media-store://")){
    const item=await loadMediaBlob(ref);
    return item?.blob?.slice(0,item.blob.size,item.mimeType||item.blob.type);
  }
  if(!/^(data:|blob:|https?:)/i.test(ref))return;
  const response=await fetch(ref,{credentials:"omit",signal:AbortSignal.timeout(20000)});
  if(response.ok)return response.blob();
}
export async function scanAv(selection:AvSelection,zip?:JSZip,written=new Set<string>()){
  const entries=new Map<string,Entry>(), referenced=new Set<string>(), missing:string[]=[];
  let bytes=0,addedBytes=0;
  async function add(b:Binding,load:()=>Promise<Blob|null|undefined>){
    if(!chosen(b,selection))return;
    const blob=await load().catch(()=>null);
    if(!blob?.size || !/^(audio|video)\//i.test(blob.type)){missing.push(AV_SOURCES[b.source]+" · "+b.key);return;}
    const hash=await sha256BlobHex(blob);
    let entry=entries.get(hash);
    if(!entry){
      entry={hash,mime:blob.type,size:blob.size,bindings:[]};entries.set(hash,entry);bytes+=blob.size;
      if(zip&&!written.has(hash)){zip.file("media/"+hash+".bin",blob,{compression:"STORE"});written.add(hash);addedBytes+=blob.size;}
    }
    entry.bindings.push(b);
  }
  for(const source of ["chat","favorites"] as const){
    for await(const {key,value} of iterateImageRecords(...(targets[source] as [string,string]))){
      for(const m of source==="chat"?[value]:value.entries??[]){
        if(!av(m))continue;
        const ref=m.mediaUrl||"";
        if(!ref&&!m.avOmitted)continue;
        referenced.add(ref);
        await add({key:String(key),source:source==="chat"&&m.mediaData?.synthesizedFromText?"voice":source,
          entry:source==="favorites"?m.id:undefined,remote:/^(https?:|blob:)/i.test(ref)?ref:undefined,scope:value.scopeKey??value.sessionId??"",at:m.createdAt||""},()=>read(ref));
      }
    }
  }
  if(selection.sources.includes("review"))for await(const {key,value} of iterateImageRecords(targets.review[0],"reports")){
    if(!value.music&&!value.musicOmitted)continue;
    await add({source:"review",key:String(key),scope:JSON.stringify([value.characterId,value.identityId,value.account]),at:value.createdAt},async()=>value.music);
  }
  if(selection.sources.includes("music"))for await(const {key,value} of iterateImageRecords(music,"tracks")){
    await add({source:"music",key:String(key),scope:value.addedAt||"",at:value.addedAt||""},async()=>{
      const blob=await getAudioBlob(String(key));
      return blob&&!blob.type?blob.slice(0,blob.size,"audio/mpeg"):blob;
    });
  }
  if(selection.sources.includes("other"))for await(const {key,value} of iterateImageRecords(cache,"entries")){
    if(!["audio","video"].includes(value.mediaCategory)||referenced.has("media-store://"+key))continue;
    await add({source:"other",key:String(key),scope:String(value.createdAt),at:String(value.createdAt)},async()=>value.blob?.slice(0,value.blob.size,value.mimeType||value.blob.type));
  }
  for await(const {value} of iterateImageRecords(pending,"pending")){
    for(const b of value.entry.bindings)await add(b,async()=>value.blob);
  }
  const manifest={format:"float-av",version:1,createdAt:new Date().toISOString(),entries:[...entries.values()],missing};
  if(zip) {
    const json=JSON.stringify(manifest);
    zip.file("av-manifest.json",json);addedBytes+=new TextEncoder().encode(json).length;
  }
  return {bytes,addedBytes,missing,count:entries.size};
}
export async function exportAv(selection:AvSelection){
  const zip=new JSZip(),scan=await scanAv(selection,zip);
  if(!scan.count)throw new Error("没有可读取的音视频，缺失 "+scan.missing.length+" 处");
  const {generateZipBlob}=await import("./data-management/backup");
  return {scan,blob:await generateZipBlob(zip)};
}
const target=(b:Binding)=>targets[b.source==="voice"?"chat":b.source];
async function lookup(dbName:string,store:string,key:string){
  const db=await openImageRecordDb(dbName);
  if(!db)return;
  try{
    if(!db.objectStoreNames.contains(store))return;
    return await new Promise<any>((resolve,reject)=>{
      const req=db.transaction(store).objectStore(store).get(key);
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
  }finally{db.close();}
}
function locate(b:Binding,row:any){
  if(!row)return;
  if(b.source==="review")return JSON.stringify([row.characterId,row.identityId,row.account])===b.scope && row.createdAt===b.at?row:undefined;
  if(b.source==="music")return (row.addedAt||"")===b.scope?row:undefined;
  if(b.source==="other")return String(row.createdAt)===b.scope && ["audio","video"].includes(row.mediaCategory)?row:undefined;
  if((row.scopeKey??row.sessionId??"")!==b.scope)return;
  const m=b.source==="favorites"?row.entries.find((x:any)=>x.id===b.entry):row;
  return av(m)&&(m.createdAt||"")===b.at?m:undefined;
}
async function apply(b:Binding,blob:Blob,hash:string,overwrite:boolean){
  const [db,store]=target(b);
  const current=locate(b,await lookup(db,store,b.key));
  if(!current)return "pending";
  const category=blob.type.split("/")[0];
  const expected=b.source==="other"?current.mediaCategory:["music","voice","review"].includes(b.source)?"audio":av(current)&&(["audio","video"].includes(current.mediaType)?current.mediaType:current.mediaData?.fileType);
  if(expected&&expected!==category)throw Error("音视频类型和目标不符，已跳过");
  if(b.source==="review"){
    if(!blob.type.startsWith("audio/"))throw Error("年鉴音乐格式错误");
    const saved=await updateImageRecord(db,store,b.key,row=>locate(b,row)&&(!row.music?.size||overwrite)?{...row,music:blob,musicOmitted:false}:undefined);
    return saved?"restored":"skipped";
  }
  if(b.source==="music"){
    const saved=await updateImageRecord(music,"audio_blobs",b.key,old=>old?.size&&!overwrite?undefined:blob);
    return saved?"restored":"skipped";
  }
  if(b.source==="other"){
    const saved=await updateImageRecord(cache,"entries",b.key,row=>locate(b,row)&&(!row.blob?.size||overwrite)?{...row,blob,mimeType:blob.type}:undefined);
    return saved?"restored":"skipped";
  }
  const previous=current.mediaUrl as string|undefined;
  if(!overwrite && previous && !(b.remote===previous && /^(https?:|blob:)/i.test(previous)) && (!previous.startsWith("media-store://") || (await loadMediaBlob(previous))?.blob?.size))return "skipped";
  const id=previous?.startsWith("media-store://")&&!(await loadMediaBlob(previous))?.blob?.size
    ? previous.slice(14) : "av_"+hash;
  await loadMediaBlob(id);
  await updateImageRecord(cache,"entries",id,row=>row?.blob?.size?row:{id,blob,mimeType:blob.type,mediaCategory:blob.type.split("/")[0],createdAt:Date.now()});
  const saved=await updateImageRecord(db,store,b.key,row=>{
    const m=locate(b,row);
    if(!m||m.mediaUrl!==previous)return;
    m.mediaUrl="media-store://"+id;delete m.avOmitted;
    return row;
  });
  return saved?"restored":"pending";
}
export async function restoreAv(zip:JSZip,selected:Set<DataModuleId>|null,overwrite=false,retryPending=true){
  const result={restored:0,pending:0,skipped:0,errors:[] as string[]};
  async function restore(entry:Entry,blob:Blob,retry=false){
    if(!/^[a-f0-9]{64}$/.test(entry.hash)||!/^((audio|video)\/[\w.+-]+)(;.*)?$/i.test(entry.mime)||!blob.size||blob.size!==entry.size||await sha256BlobHex(blob)!==entry.hash)throw Error("音视频校验失败");
    const unmatched:Binding[]=[];
    for(const b of entry.bindings){
      if(!Object.hasOwn(AV_SOURCES,b.source)||typeof b.key!=="string"||typeof b.scope!=="string"||typeof b.at!=="string")throw Error("音视频位置无效");
      const moduleId=b.source==="review"?"memory":b.source==="music"?"apps":b.source==="favorites"?"favorites":"chat";
      if(selected&&!selected.has(moduleId)){if(retry)unmatched.push(b);continue;}
      const status=await apply(b,blob,entry.hash,!retry&&overwrite);
      result[status]++;
      if(status==="pending")unmatched.push(b);
    }
    if(retry||unmatched.length)await updateImageRecord(pending,"pending",entry.hash,old=>{
      const bindings=[...new Map([...(retry?[]:old?.entry.bindings??[]),...unmatched].map(b=>[JSON.stringify(b),b])).values()];
      return bindings.length?{hash:entry.hash,blob,entry:{...entry,bindings}}:null;
    },true);
  }
  if(retryPending&&zip.file("manifest.json"))for await(const {value} of iterateImageRecords(pending,"pending")){
    try{await restore(value.entry,value.blob,true);}catch(e){result.errors.push(String(e));}
  }
  const file=zip.file("av-manifest.json");
  if(file){
    const data=JSON.parse(await file.async("string"));
    if(data.format!=="float-av"||data.version!==1||!Array.isArray(data.entries))throw Error("音视频专项格式无效");
    for(const entry of data.entries)try{
      const bin=zip.file("media/"+entry.hash+".bin");
      if(!bin)throw Error("缺少音视频原文件");
      const blob=await bin.async("blob");
      await restore(entry,blob.slice(0,blob.size,entry.mime));
    }catch(e){result.errors.push(String(e));}
  }
  return result;
}
