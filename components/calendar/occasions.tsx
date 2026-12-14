"use client";
import {useState} from "react";
import {changeConfig,config,countdown,dateKey,permissions,policy,type Action,type Occasion} from "@/lib/calendar-occasions";
import {updateMemoryCalendar,type Scope} from "@/lib/memory-calendar";

export function OccasionPanel({scope,owner,selected,today,items,close}:{scope:Scope;owner:string;selected:string;today:string;items:Occasion[];close:()=>void}){
  const id=scope.characterId||"global",k=dateKey(scope),p=policy(id);
  const inherit=id!=="global"&&!config().policies[id];
  const [kind,setKind]=useState<"生日"|"纪念日">("纪念日"),[date,setDate]=useState(selected),[title,setTitle]=useState("");
  const [error,setError]=useState(""),[remove,setRemove]=useState("");
  function save(update:Parameters<typeof changeConfig>[0]){
    setError("");void changeConfig(update).catch(()=>setError("保存失败，请检查设备空间后重试"));
  }
  return <div className="modal-overlay calendar-edit-modal-overlay" onClick={close}>
    <section role="dialog" aria-label="特别的日子" className="occasion-panel" onClick={e=>e.stopPropagation()}>
      <header><b>{owner} · 特别的日子</b><button onClick={close}>完成</button></header>
      {items.map(o=><div className="occasion-card" key={o.id}>
        <strong>{o.title}</strong> · {o.kind}
        <small>{o.date} · {countdown(o,today)}{o.memory?" · 记忆卡片":""}</small>
        {o.kind!=="约定"&&<button onClick={()=>{
          if(remove!==o.id)return setRemove(o.id);
          if(o.memory)void updateMemoryCalendar(scope,state=>{const card=state.records.find(r=>r.id===o.id);if(card)card.anniversary=false;}).catch(()=>setError("取消标记失败"));
          else save(c=>{c.dates[k]=c.dates[k].filter(x=>x.id!==o.id);});
        }}>{remove===o.id?"确认取消":o.memory?"取消纪念日标记":"删除"}</button>}
      </div>)}
      <form onSubmit={e=>{
        e.preventDefault();if(!title.trim()||!date)return;
        const item={id:crypto.randomUUID(),date,title:title.trim(),kind};
        if(scope.characterId&&kind==="纪念日"){
          void updateMemoryCalendar(scope,s=>{s.records.push({...item,anniversary:true,tags:["event"],source:"manual",status:"record"});}).then(()=>setTitle("")).catch(()=>setError("记忆卡片保存失败"));
        }else{save(c=>{(c.dates[k]??=[]).push(item);});setTitle("");}
      }}>
        <select aria-label="类型" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option>纪念日</option><option>生日</option></select>
        <input required type="date" aria-label="起始日期" value={date} onChange={e=>setDate(e.target.value)}/>
        <input required value={title} maxLength={60} placeholder={kind==="生日"?"谁的生日":"纪念日名称"} onChange={e=>setTitle(e.target.value)}/>
        <button>添加</button>
      </form>
      <small>{scope.characterId?"纪念日同步到当前身份与角色的记忆卡片。":"这里的生日和纪念日对当前身份的所有角色可见。"}</small>
      <hr/><b>{id==="global"?"全局节日设置":owner+" · 节日设置"}</b>
      {id!=="global"&&<label><input type="checkbox" checked={inherit} onChange={()=>save(c=>{if(inherit)c.policies[id]=p;else delete c.policies[id];})}/> 跟随全局</label>}
      <fieldset disabled={inherit}>
        <label><input type="checkbox" checked={p.aware} onChange={()=>save(c=>{c.policies[id]={...p,aware:!p.aware};})}/> 私聊感知节日</label>
        <label><input type="checkbox" checked={p.active} onChange={()=>save(c=>{c.policies[id]={...p,active:!p.active};})}/> 自主互动</label>
        <small>开启后会使用日历 API，每个角色每天最多决策一次，可选择沉默。静音、拉黑和夜间不触发。</small>
        <div>{(Object.keys(permissions) as Action[]).map(a=><label key={a}><input type="checkbox" checked={p.allow.includes(a)} onChange={()=>save(c=>{c.policies[id]={...p,allow:p.allow.includes(a)?p.allow.filter(x=>x!==a):[...p.allow,a]};})}/> {permissions[a]}</label>)}</div>
      </fieldset>
      {error&&<p role="alert">{error}</p>}
    </section>
  </div>;
}
