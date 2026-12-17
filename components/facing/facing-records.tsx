"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Combine, Ellipsis, Images, Pencil, Pin, Plus, Search, Trash2, X } from "lucide-react";
import type { Character } from "@/lib/character-types";
import { facingCatalog, facingCatalogKey, facingDefaultMeeting, facingMeetingPosition, manageFacingMeetings, mergeFacingIntoDefault,
  saveFacingCatalog, setFacingDefaultMeeting, type FacingCatalogScope, type FacingMeeting } from "@/lib/facing-storage";
import { fileToUserAvatarDataUrl } from "@/lib/user-avatar-image";
import { Avatar } from "@/components/ui/primitives";
import "@/styles/facing-records.css";

type Dialog = { kind: "more" | "rename"; id: string } | { kind: "merge" | "delete"; ids: string[] };

export function FacingRecords({ records, scope, characters, name, userName, onBack, onOpen, onNew, onChanged }: {
  records: FacingMeeting[]; scope: FacingCatalogScope; characters: Character[]; name: string; userName: string;
  onBack: () => void; onOpen: (record: FacingMeeting) => void; onNew: () => void;
  onChanged: (saved?: FacingMeeting, removedIds?: string[]) => void;
}) {
  const [query,setQuery]=useState("");
  const [menu,setMenu]=useState(false),[mode,setMode]=useState<"merge"|"delete"|null>(null);
  const [selection,setSelection]=useState<string[]>([]),[dialog,setDialog]=useState<Dialog>();
  const [recordName,setRecordName]=useState("");
  const [removeSources,setRemoveSources]=useState(true),[keepMemory,setKeepMemory]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const locked=useRef(false),coverInput=useRef<HTMLInputElement>(null),closeButton=useRef<HTMLButtonElement>(null);
  const defaultRecord=facingDefaultMeeting(records),catalog=facingCatalog(scope),scopeKey=facingCatalogKey(scope);
  const sorted=records.slice().sort((a,b)=>a.id===defaultRecord?.id?-1:b.id===defaultRecord?.id?1:b.updatedAt.localeCompare(a.updatedAt));
  const shown=sorted.filter(record=>`${record.title} ${facingMeetingPosition(record).sceneName}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const eligible=(record:FacingMeeting)=>mode!=="merge"||record.type!=="independent"&&record.id!==defaultRecord?.id;
  const selectable=shown.filter(eligible);
  const selected=records.filter(record=>selection.includes(record.id));
  const subject=dialog&&"id" in dialog?records.find(record=>record.id===dialog.id):undefined;
  const deleting=dialog?.kind==="delete"?records.filter(record=>dialog.ids.includes(record.id)):[];
  const deletingOrdinary=deleting.some(record=>record.type!=="independent");
  const replacingDefault=deleting.some(record=>record.id===defaultRecord?.id)
    ? records.filter(record=>record.type!=="independent"&&!deleting.some(item=>item.id===record.id)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt))[0] : undefined;
  useEffect(()=>{setSelection([]);setMode(null);setDialog(undefined);setQuery("");setError("");},[scopeKey]);
  useEffect(()=>{setSelection(old=>old.filter(id=>records.some(record=>record.id===id)));},[records]);
  useEffect(()=>{if(dialog)closeButton.current?.focus();},[dialog?.kind,subject?.id]);
  function close(){if(!busy){setDialog(undefined);setError("");}}
  function reset(){setMode(null);setSelection([]);setMenu(false);setError("");}
  async function run(action:()=>Promise<void>){
    if(locked.current)return;
    locked.current=true;setBusy(true);setError("");
    try{await action();}catch(cause){setError(cause instanceof Error?cause.message:"保存失败，请重试。");}
    finally{locked.current=false;setBusy(false);}
  }
  function begin(next:"merge"|"delete"){setMode(next);setSelection([]);setMenu(false);setError("");}
  function toggle(id:string){setSelection(old=>old.includes(id)?old.filter(item=>item!==id):[...old,id]);}
  function openDelete(ids:string[]){setKeepMemory(false);setDialog({kind:"delete",ids});setError("");}
  function confirm(){
    if(!dialog)return;
    void run(async()=>{
      if(dialog.kind==="rename"&&subject){await manageFacingMeetings([subject.id],"rename",recordName);onChanged();}
      if(dialog.kind==="delete"){
        await manageFacingMeetings(dialog.ids,"delete","",{keepMemory:deletingOrdinary&&keepMemory});onChanged(undefined,dialog.ids);
      }
      if(dialog.kind==="merge"){
        const saved=await mergeFacingIntoDefault(scope,dialog.ids,removeSources);onChanged(saved,removeSources?dialog.ids:[]);
      }
      setDialog(undefined);reset();
    });
  }
  return <>
    <header className="facing-header"><button type="button" className="facing-back" aria-label="返回" disabled={busy} onClick={onBack}><ChevronLeft size={22}/></button><h1>见面记录</h1></header>
    <main className="facing-scroll facing-catalog">
      <section className="facing-catalog-hero" aria-label="见面对象和头像封面">
        <button type="button" className="facing-catalog-cover" aria-label="更换头像封面" disabled={busy} onClick={()=>coverInput.current?.click()}>
          {catalog.coverRef?<img src={catalog.coverRef} alt="见面封面"/>:<span className="facing-catalog-avatar-grid" data-count={Math.min(characters.length,4)}>{characters.slice(0,4).map(character=><span key={character.id}><Avatar src={character.avatar??undefined} name={character.name} cssSized/></span>)}</span>}
          <small><Images size={11}/>更换封面</small>
        </button>
        <input ref={coverInput} type="file" accept="image/*" hidden onChange={event=>{
          const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(!file)return;
          void run(async()=>{const coverRef=await fileToUserAvatarDataUrl(file,640);await saveFacingCatalog(scope,{coverRef});onChanged();});
        }}/>
        <div className="facing-catalog-meta"><h2>{name}</h2><p>{name} × {userName}</p><p>共 {records.length} 条见面记录</p><small>{defaultRecord?"默认对话已置顶":"首个普通对话将自动设为默认"}</small></div>
      </section>
      <section className="facing-catalog-directory" aria-label="见面目录">
        <header className="facing-catalog-directory-head"><h2>目录</h2><div><button type="button" className="facing-small facing-catalog-new" disabled={busy} onClick={onNew}><Plus size={14}/>新建对话</button><button type="button" className="facing-small" disabled={busy} aria-expanded={menu} onClick={()=>setMenu(value=>!value)}>批量操作</button></div></header>
        {menu&&<div className="facing-catalog-batch-menu"><button type="button" className="facing-small" disabled={!defaultRecord||busy} onClick={()=>begin("merge")}><Combine size={14}/>合并到默认对话</button><button type="button" className="facing-small facing-delete" disabled={!records.length||busy} onClick={()=>begin("delete")}><Trash2 size={14}/>批量删除</button></div>}
        {mode&&<div className="facing-catalog-batch-bar"><span>{mode==="merge"?"选择普通对话，合并到当前默认对话":"选择要删除的对话"}</span>
          <button type="button" className="facing-small" disabled={busy||!selectable.length} onClick={()=>setSelection(old=>selectable.every(record=>old.includes(record.id))?old.filter(id=>!selectable.some(record=>record.id===id)):[...new Set([...old,...selectable.map(record=>record.id)])])}>{selectable.length&&selectable.every(record=>selection.includes(record.id))?"取消全选":"全选"}</button>
          <button type="button" className="facing-small" disabled={busy} onClick={reset}>取消</button>
          <button type="button" className="facing-small facing-catalog-new" disabled={busy||!selected.length} onClick={()=>{
            if(mode==="delete")openDelete(selection);else{setRemoveSources(true);setDialog({kind:"merge",ids:selection});setError("");}
          }}>{mode==="merge"?"合并":"删除"}（{selected.length}）</button>
        </div>}
        <label className="facing-catalog-search"><Search size={16}/><input type="search" aria-label="搜索对话标题或地点" placeholder="搜索对话标题或地点" value={query} onChange={event=>setQuery(event.target.value)}/></label>
        <div className="facing-catalog-records">
          {shown.map(record=><article className="facing-catalog-row" data-default={record.id===defaultRecord?.id||undefined} key={record.id}>
            {mode&&<label className="facing-catalog-check"><input type="checkbox" aria-label={`选择记录${record.title||facingMeetingPosition(record).sceneName}`} disabled={busy||!eligible(record)} checked={selection.includes(record.id)} onChange={()=>toggle(record.id)}/></label>}
            <button type="button" className="facing-catalog-open" disabled={busy||!!mode&&!eligible(record)} onClick={()=>mode?toggle(record.id):onOpen(record)}>
              <span><strong>{record.title||facingMeetingPosition(record).sceneName}</strong>{record.id===defaultRecord?.id?<em><Pin size={10}/>默认</em>:record.type==="independent"?<em className="facing-catalog-independent">独立见面</em>:null}</span>
              <small>{facingMeetingPosition(record).sceneName}</small><small>最近见面：{new Date(record.updatedAt).toLocaleString("zh-CN",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false})}</small>
            </button>
            {!mode&&<button type="button" className="facing-icon" aria-label={`${record.title||facingMeetingPosition(record).sceneName}的操作`} disabled={busy} onClick={()=>{setDialog({kind:"more",id:record.id});setError("");}}><Ellipsis size={19}/></button>}
          </article>)}
          {!shown.length&&<p className="facing-empty">{records.length?"没有匹配的见面记录":"还没有见面记录，点击“新建对话”开始"}</p>}
        </div>
      </section>
      {error&&!dialog&&<p className="facing-error" role="alert">{error}</p>}
    </main>
    {dialog&&<div className="facing-overlay facing-overlay-center" onClick={close} onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();close();}}}>
      <section className="facing-sheet facing-catalog-dialog" role="dialog" aria-modal="true" aria-label={dialog.kind==="more"?"对话操作":dialog.kind==="rename"?"修改对话名称":dialog.kind==="merge"?"合并到默认对话":"删除见面记录"} onClick={event=>event.stopPropagation()}>
        <header><h2>{dialog.kind==="more"?"对话操作":dialog.kind==="rename"?"修改对话名称":dialog.kind==="merge"?"合并到默认对话":"删除见面记录"}</h2><button ref={closeButton} type="button" className="facing-icon" aria-label="关闭弹窗" disabled={busy} onClick={close}><X size={18}/></button></header>
        {dialog.kind==="more"&&subject&&<><p className="facing-catalog-target">{subject.title||facingMeetingPosition(subject).sceneName}</p><div className="facing-catalog-actions">
          {subject.type!=="independent"&&subject.id!==defaultRecord?.id&&<button type="button" disabled={busy} onClick={()=>void run(async()=>{await setFacingDefaultMeeting(subject.id);onChanged();setDialog(undefined);})}><Pin size={16}/>设为默认对话</button>}
          <button type="button" disabled={busy} onClick={()=>{setRecordName(subject.title||facingMeetingPosition(subject).sceneName);setDialog({kind:"rename",id:subject.id});}}><Pencil size={16}/>修改名称</button>
          <button type="button" className="facing-delete" disabled={busy} onClick={()=>openDelete([subject.id])}><Trash2 size={16}/>删除对话</button>
        </div></>}
        {dialog.kind==="rename"&&<label className="facing-catalog-field">对话名称<input aria-label="对话名称" value={recordName} maxLength={100} disabled={busy} onChange={event=>setRecordName(event.target.value)}/></label>}
        {dialog.kind==="merge"&&<><div className="facing-catalog-target"><small>合并目标 · 默认对话</small>{defaultRecord?.title||defaultRecord&&facingMeetingPosition(defaultRecord).sceneName}</div><p>将所选 {dialog.ids.length} 段对话合并到默认对话，保留消息内容与原有时间。</p>
          <label className="facing-catalog-option"><span>合并成功后删除原对话<small>取消勾选则同时保留原对话。</small></span><input type="checkbox" checked={removeSources} disabled={busy} onChange={event=>setRemoveSources(event.target.checked)}/></label><p className="facing-hint">合并过去的消息和对应记忆继续保留。</p></>}
        {dialog.kind==="delete"&&<><p>删除选中的 {deleting.length} 条记录？</p>{deletingOrdinary?<>
          <label className="facing-catalog-option facing-catalog-radio"><input type="radio" name="facing-delete-memory" checked={keepMemory} disabled={busy} onChange={()=>setKeepMemory(true)}/><span>仅删除记录，保留角色记忆</span></label>
          <label className="facing-catalog-option facing-catalog-radio"><input type="radio" name="facing-delete-memory" checked={!keepMemory} disabled={busy} onChange={()=>setKeepMemory(false)}/><span>删除记录及相关角色记忆</span></label>
          {!keepMemory&&<p className="facing-hint">相关出行记录和含这些消息的长期、核心摘要也会移除。没有来源标记的旧摘要需在记忆库手动删除。</p>}
        </>:<p className="facing-hint">独立见面不自动写入角色记忆，开场引用的原有记忆会保留。</p>}
          {deleting.some(record=>record.id===defaultRecord?.id)&&<p className="facing-hint">{replacingDefault?`删除后，「${replacingDefault.title||facingMeetingPosition(replacingDefault).sceneName}」将成为默认对话。`:"下次新建普通对话时，将自动设为默认。"}</p>}
        </>}
        {error&&<p className="facing-error" role="alert">{error}</p>}
        {dialog.kind!=="more"&&<footer><button type="button" className="facing-soft" disabled={busy} onClick={close}>取消</button><button type="button" className="facing-primary" disabled={busy||dialog.kind==="rename"&&!recordName.trim()} onClick={confirm}>{busy?"正在保存…":dialog.kind==="rename"?"保存":dialog.kind==="merge"?"确认合并":"确认删除"}</button></footer>}
      </section>
    </div>}
  </>;
}
