"use client";
import { useRef, useState } from "react";
import { ScanLine, Download, Upload } from "lucide-react";
import { createImageBackup, importImageBackup, scanImageBackup, IMAGE_BACKUP_MODULES, type ImageBackupSelection, type ImageScan } from "@/lib/image-backup";
import { formatBytes } from "@/lib/data-management/backup";
import { downloadFile } from "@/lib/download-utils";
import "@/styles/image-backup.css";

export function ImageBackupPanel({ selection, onChange, attached, onAttach, disabled, onBusy }: {
  selection:ImageBackupSelection; onChange:(selection:ImageBackupSelection)=>void;
  attached:boolean; onAttach:(value:boolean)=>void; disabled:boolean; onBusy:(busy:boolean)=>void;
}) {
  const [scan,setScan]=useState<ImageScan>(),[ready,setReady]=useState<{blob:Blob;name:string}>(),[status,setStatus]=useState("");
  const [error,setError]=useState(""),[working,setWorking]=useState(false),[progress,setProgress]=useState("");
  const file=useRef<HTMLInputElement>(null),lock=useRef(false);
  const change=(next:ImageBackupSelection)=>{onChange(next);setScan(undefined);setReady(undefined);setStatus("");setError("");};
  async function run(action:()=>Promise<void>) {
    if(lock.current||disabled)return;lock.current=true;setWorking(true);onBusy(true);setError("");setStatus("");
    try{await action();}catch(cause){setError(cause instanceof Error?cause.message:"图片处理失败，请重试。");}
    finally{lock.current=false;setWorking(false);setProgress("");onBusy(false);}
  }
  const updateProgress=(done:number,total:number)=>setProgress(`${done} / ${total}`);
  const blocked=disabled||working,hasSelection=selection.modules.length>0;
  async function importFile(selected?:File) {
    if(!selected)return;
    await run(async()=>{
      setReady(undefined);const result=await importImageBackup(selected);
      setStatus(`已补回 ${result.restored} 张图片；已有 ${result.skipped} 张已跳过${result.pending?`；${result.pending} 张暂未匹配，已保留`:""}。`);
      if(result.errors.length)setError(`${result.errors.length} 张导入失败：${result.errors.slice(0,3).join("；")}`);
    });
  }
  return <div className="image-backup-panel">
    <button type="button" className="menu-item" disabled={blocked} onClick={()=>file.current?.click()}><Upload size={18}/><span className="menu-label-group"><span className="menu-label">图片专项数据导入</span><span className="menu-desc">选择文件，自动匹配并补回原位置；换设备时先导入常规备份</span></span></button>
    <input ref={file} type="file" accept=".zip,application/zip" hidden aria-label="选择图片专项备份文件" onChange={event=>{const selected=event.currentTarget.files?.[0];event.currentTarget.value="";void importFile(selected);}}/>
    <div className="image-backup-body">
      <h3>图片专项备份</h3>
      <fieldset disabled={blocked}><legend>图片模块</legend><div className="image-backup-modules">{Object.entries(IMAGE_BACKUP_MODULES).map(([id,label])=><label key={id}><input type="checkbox" checked={selection.modules.includes(id as keyof typeof IMAGE_BACKUP_MODULES)} onChange={event=>change({...selection,modules:event.target.checked?[...selection.modules,id as keyof typeof IMAGE_BACKUP_MODULES]:selection.modules.filter(value=>value!==id)})}/>{label}</label>)}</div></fieldset>
      <fieldset disabled={blocked||!selection.modules.includes("chat")}><legend>聊天模块图片范围</legend>
        <div className="image-backup-modules"><label><input type="checkbox" checked={selection.chat} onChange={event=>change({...selection,chat:event.target.checked})}/>聊天图片</label><label><input type="checkbox" checked={selection.moments} onChange={event=>change({...selection,moments:event.target.checked})}/>朋友圈图片</label></div>
        <div className="image-backup-ranges" role="group" aria-label="聊天图片时间范围">{([undefined,3,7,15] as const).map(days=><button key={days??0} type="button" aria-pressed={selection.days===days} onClick={()=>change({...selection,days})}>{days?`最近${days}天`:"全部"}</button>)}</div>
      </fieldset>
      <p className="menu-desc">其他模块包含全部已保存成品。只处理图片；语音和视频请勾选音视频专项。头像、主题、图标、壁纸等常驻资源随对应常规模块完整保留。</p>
      <div className="data-menu-actions"><button type="button" className="ui-btn ui-btn-outline" disabled={blocked||!hasSelection} onClick={()=>void run(async()=>{setReady(undefined);setScan(await scanImageBackup(selection,undefined,updateProgress));})}><ScanLine size={16}/>扫描图片</button>
        <button type="button" className="ui-btn ui-btn-outline" disabled={blocked||!hasSelection} onClick={()=>void run(async()=>{
          const result=await createImageBackup(selection,updateProgress);setScan(result.scan);
          if(!result.scan.count)throw new Error("没有找到可读取的图片原图，未生成空备份。");
          setReady({blob:result.blob,name:`momo-images-${new Date().toISOString().slice(0,10)}.zip`});setStatus("图片备份已生成，请点下方按钮保存文件。");
        })}><Download size={16}/>单独导出图片</button></div>
      {working&&<p role="status">图片处理中… {progress}</p>}
      {scan&&<section className="image-backup-scan" aria-label="图片扫描结果">{selection.modules.map(id=><div key={id}><span>{IMAGE_BACKUP_MODULES[id]}</span><span>{scan.modules[id]} 张</span></div>)}<p>共 {scan.count} 张不同图片 · {formatBytes(scan.bytes)}{scan.missing?` · ${scan.missing} 个引用缺少原图`:""}</p>{scan.missingDetails?.length>0&&<small style={{overflowWrap:"anywhere"}}>{scan.missingDetails.slice(0,3).join("、")}</small>}<small>跨模块相同图片只打包一份。导出时自动重新扫描。</small></section>}
      <label className="image-backup-attach"><input type="checkbox" disabled={blocked} checked={attached} onChange={event=>onAttach(event.target.checked)}/>随常规备份一起导出图片</label>
      <p className="menu-desc">勾选后，下方“导出备份”会加入这里选择的图片，文件会增大。</p>
      {status&&<p role="status">{status}</p>}{error&&<p className="image-backup-error" role="alert">{error}</p>}
      {ready&&<button type="button" className="ui-btn ui-btn-primary" disabled={blocked} onClick={()=>void downloadFile(ready.blob,ready.name).catch(cause=>setError(cause instanceof Error?cause.message:"保存失败，请重试。"))}>保存图片备份文件（{formatBytes(ready.blob.size)}）</button>}
    </div>
  </div>;
}
