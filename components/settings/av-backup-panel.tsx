"use client";
import {useState} from "react";
import {AV_SOURCES,exportAv,scanAv,type AvSelection} from "@/lib/av-backup";
import {formatBytes} from "@/lib/data-management/backup";
import {downloadFile} from "@/lib/download-utils";

export function AvBackupPanel({value,change,attached,attach,busy,onBusy,onImport}:{
  onImport:()=>void;value:AvSelection;change:(v:AvSelection)=>void;attached:boolean;attach:(v:boolean)=>void;busy:boolean;onBusy:(v:boolean)=>void
}){
  const [report,setReport]=useState(""),[file,setFile]=useState<Blob>();
  function reset(next:AvSelection){change(next);setReport("");setFile(undefined);if(!next.sources.length)attach(false);}
  async function run(pack=false){
    onBusy(true);setFile(undefined);setReport("扫描中…");
    try{
      const result=pack?await exportAv(value):undefined;
      const scan=result?.scan??await scanAv(value);
      setFile(result?.blob);
      setReport(`${scan.count} 个不同文件 · ${formatBytes(scan.bytes)} · 缺失 ${scan.missing.length} 处 ${scan.missing.slice(0,3).join("、")}`);
    }catch(e){setReport(String(e));}finally{onBusy(false);}
  }
  return <div className="image-backup-panel"><div className="image-backup-body">
    <h3>音视频专项备份</h3>
    <fieldset disabled={busy}><legend>来源</legend><div className="image-backup-modules">
      {(Object.keys(AV_SOURCES) as AvSelection["sources"]).map(id=><label key={id}><input type="checkbox" checked={value.sources.includes(id)} onChange={e=>reset({...value,sources:e.target.checked?[...value.sources,id]:value.sources.filter(i=>i!==id)})}/>{AV_SOURCES[id]}</label>)}
    </div><legend>聊天及聊天生成语音范围</legend>
    <div className="image-backup-ranges">{[undefined,3,7,15,30].map(days=><button type="button" key={days||0} aria-pressed={days===value.days} onClick={()=>reset({...value,days})}>{days?days+" 天":"全部"}</button>)}</div>
    </fieldset>
    <div className="data-menu-actions">{["扫描容量","单独导出音视频"].map((title,i)=><button className="ui-btn ui-btn-outline" key={title} disabled={busy||!value.sources.length} onClick={()=>void run(!!i)}>{title}</button>)}
    <button type="button" className="ui-btn ui-btn-outline" disabled={busy} onClick={onImport}>导入音视频专项</button></div>
    <small>支持独立 ZIP 或带音视频专项的常规包。仅恢复音视频，不更改文字和图片。</small>
    <p role="status" className="menu-desc" style={{overflowWrap:"anywhere"}}>{report}</p>
    {file&&<button className="ui-btn ui-btn-primary" disabled={busy} onClick={()=>void downloadFile(file,"float-av-"+Date.now()+".zip").catch(e=>setReport(String(e)))}>保存音视频备份文件</button>}
    <label><input type="checkbox" disabled={busy||!value.sources.length} checked={attached} onChange={e=>attach(e.target.checked)}/> 随常规备份一起导出音视频</label>
  </div></div>;
}
