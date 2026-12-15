"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal, ChevronDown, Plus, Settings2, SlidersHorizontal, Star } from "lucide-react";
import { buildMenstrualDayMap, loadMenstrualConfig, loadMenstrualRecords } from "@/lib/menstrual-storage";
import { formatIsoDate, formatMonthDay, getMonthMatrix, getWeekDates, getWeekStartIso, isSameMonth, parseIsoDate } from "@/lib/calendar-utils";
import { loadCharacters } from "@/lib/character-storage";
import { datedTitle, historyRequest, historyFits, parseHistory, historyFilter, rememberScan, canToggleOriginals, displayOriginals, isNativeSummary, type ScanMode, references, sourceOf, storyGroups, combine, splitEvent } from "@/lib/calendar-history";
import {HistoryRecovery} from "./history-recovery";
import {draftScope,recoveryPreview,storeDraft,protectedSources,inScope,type CalendarDraft} from "@/lib/calendar-recovery";
import { simpleLLMCall } from "@/lib/api-helpers";
import { resolveAuxiliaryApiConfig } from "@/lib/settings-storage";
import { loadChatScope } from "@/lib/chat-scope-storage";
import { loadNativeTimelineAsync, type NativeTimelineEntry } from "@/lib/short-term-assembler";
import {
  calendarTags, calendarCounts, calendarIndex, firstEvents, followsDefault, globalCalendar, setCalendarMode, setGlobalCalendarTag, type CalendarMode, CALENDAR_SOURCES, CALENDAR_TAGS, MEMORY_CALENDAR_CHANGED,
  addCalendarDays, calendarDate, getCalendarRecords, loadMemoryCalendar, updateMemoryCalendar,
  type CalendarMemory, type CalendarSource, type MemoryCalendarState, type MemoryCalendarTag,
} from "@/lib/memory-calendar";

const YearReview=lazy(()=>import("./year-review"));
const WEEK = ["一", "二", "三", "四", "五", "六", "日"];
const knownSources = Object.keys(CALENDAR_SOURCES) as CalendarSource[];

export function MemoryCalendar({ characterId, identityId, timeline }: { characterId: string; identityId?: string | null; timeline?:NativeTimelineEntry[] }) {
  const scope = useMemo(() => ({ characterId, identityId }), [characterId, identityId]);
  const [state, setState] = useState(() => loadMemoryCalendar(scope));
  const [yearOpen,setYearOpen]=useState(false);
  const closeYear=useCallback(()=>setYearOpen(false),[]);
  const [view, setView] = useState(state.view);
  const today = formatIsoDate(new Date());
  const [day, setDay] = useState(today);
  const [entries, setEntries] = useState<NativeTimelineEntry[]>(timeline??[]);
  const [active, setActive] = useState<CalendarMemory>();
  const [panel, setPanel] = useState<"filter" | "settings" | "tags" | "scan" | "index">();
  const [filters, setFilters] = useState<string[]>([]);
  const [expanded, expand] = useState("");
  const [limit, setLimit] = useState(40);
  const [sceneLimits,setSceneLimits]=useState<Record<string,number>>({});
  const [detailLimit, setDetailLimit] = useState(50);
  const [globalTag, setGlobalTag] = useState(false);
  const [scanMode, setScanMode] = useState<ScanMode>("incremental");
  const [indexLimit,setIndexLimit]=useState(40);
  const [search, setSearch] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const indexScroll = useRef(0);
  const [contextLimit,setContextLimit]=useState("200000");
  const [outputLimit,setOutputLimit]=useState("");
  const [mergeId,setMergeId]=useState("");
  const enabled = state.mode !== "off";
  useEffect(() => { setLimit(40); setSceneLimits({}); expand(""); }, [day, filters]);
  useEffect(() => { setDetailLimit(50); }, [expanded]);

  const [tag, setTag] = useState<MemoryCalendarTag>();
  const [scanTags, setScanTags] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState(today);
  const [scanSource, setScanSource] = useState("");
  const [latest,setLatest]=useState<CalendarDraft>();
  const account=loadChatScope().chatAccountId??null;
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const scanner = useRef<AbortController | null>(null);

  useEffect(() => {
    const node=dialog.current;
    if(!node)return;
    if(!node.open) {
      if(node.showModal) node.showModal();
      else node.setAttribute("open","");
    }
    node.scrollTop=panel==="index" && !active ? indexScroll.current : 0;
    setMergeId("");
  }, [panel, active?.id, tag?.id]);
  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => {
      if (!scanner.current) setState(loadMemoryCalendar(scope));
    };
    const account = loadChatScope().chatAccountId;
    if (timeline) setEntries(timeline);
    else if (enabled) void loadNativeTimelineAsync(characterId, { appId: "chat", chatAccountId: account, signal: abort.signal }).then(data => {
      if (!abort.signal.aborted) setEntries(data);
    }).catch(() => { if (!abort.signal.aborted) setNotice("读取记忆失败。"); });
    window.addEventListener(MEMORY_CALENDAR_CHANGED, refresh);
    return () => { abort.abort(); scanner.current?.abort(); window.removeEventListener(MEMORY_CALENDAR_CHANGED, refresh); };
  }, [scope, characterId, enabled,timeline]);

  const all = useMemo(() => getCalendarRecords(scope, state, entries), [scope, state, entries]);
  const tags = useMemo(() => calendarTags(state), [state]);
  const first = useMemo(() => state.showFirst ? firstEvents(all) : new Set<string>(), [state.showFirst,all]);
  const byDay = useMemo(() => {
    const map = new Map<string,CalendarMemory[]>();
    for (const item of all) {
      if (!state.sources.includes(item.source) || (filters.length && !filters.some(id => id === "important" ? item.important : id==="first" ? first.has(item.id)||item.first : item.tags.includes(id)))) continue;
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    }
    return map;
  },[all,filters,state.sources,first]);
  const week = useMemo(()=>getWeekDates(getWeekStartIso(parseIsoDate(day))),[day]);
  const matrix = useMemo(()=>view === "month" ? getMonthMatrix(day).flat() : week,[view,day,week]);
  const cycle = useMemo(()=>state.showCycle ? buildMenstrualDayMap(matrix[0], matrix.at(-1)!, loadMenstrualRecords(), loadMenstrualConfig()) : null,[state.showCycle,matrix]);
  const marks = (items: CalendarMemory[]) => tags.filter(t=> t.visible!==false && items.some(item=>item.status!=="cancelled" && item.tags.includes(t.id) && (t.id!=="event" || item.tags.length===1)));
  const selectedDay = byDay.get(day) ?? [];
  const mergeOptions = active ? all.filter(i => {
    if (i.id===active.id || i.date!==active.date || !i.sourceId || i.status!==active.status) return false;
    if (isNativeSummary(i) && references(active).includes(i.sourceId)) return false;
    if (active.source==="manual") return isNativeSummary(i);
    if (isNativeSummary(active) && references(i).includes(active.sourceId!)) return false;
    return active.sourceId && i.source===active.source && i.sessionId===active.sessionId && (i.source!=="story" || i.sessionId);
  }) : [];
  const groups=useMemo(()=>storyGroups(selectedDay),[selectedDay]);
  const dayDetails = useMemo(()=>{
    if (!expanded) return [];
    const item=byDay.get(day)?.find(i=>i.id===expanded);
    if (!item || item.separate) return [];
    return entries.filter(e => {
      if (item.sourceIds) return item.sourceIds.includes(e.id);
      if (item.sourceId===e.id) return true;
      if (item.sessionId && item.sessionId===e.sessionId && e.sourceApp==="facing") return calendarDate(e.timestamp)===day;
      if (!item.id.startsWith("chat:")&&!item.id.startsWith("group:")) return false;
      return e.sourceApp==="chat" && e.sourceDetail===(item.source==="group"?"group":"direct") && calendarDate(e.timestamp)===day;
    });
  },[expanded,byDay,day,entries]);
  const weekCounts=calendarCounts(week.flatMap(date=>byDay.get(date)??[]));
  const index=useMemo(()=>panel==="index"?calendarIndex(all,state.showFirst):[],[all,state.showFirst,panel]);
  const results=index.filter(i=>(i.title+i.date+(i.summary??"")).includes(search));
  const appearance=state.appearance;
  const modes = <><option value="off">关闭</option><option value="local">仅记录</option><option value="smart">智能记录</option></>;
  const eligible = tags.filter(t=>!["event","chat"].includes(t.id));
  const save = (change: (value: MemoryCalendarState) => void) =>
    updateMemoryCalendar(scope, change).catch(() => setNotice("保存失败，请重试。"));
  const noticeText = (text: string) => setNotice(text);
  const shift = (direction: number) => {
    if (view === "week") setDay(addCalendarDays(day, direction * 7));
    else {
      const current = parseIsoDate(day);
      setDay(formatIsoDate(new Date(current.getFullYear(), current.getMonth() + direction, 1)));
    }
  };
  const toggle = (values: string[], value: string) => values.includes(value) ? values.filter(item => item !== value) : [...values, value];

  const scan = async () => {
    const selected = eligible.filter(t=>scanTags.includes(t.id));
    if (scanner.current || !selected.length || working || state.mode!=="smart") return;
    const api = resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
    if (!api) { setNotice("请先在辅助 API 绑定中设置记忆总结 API。"); return; }
    const controller = new AbortController();
    scanner.current = controller;
    setWorking(true);
    const name=loadCharacters().find(c=>c.id===characterId)?.name || "";
    const protectedIds=protectedSources(state);
    setNotice("");
    const { keys, matches } = historyFilter(state,selected,scanMode);
    try {
      const history = await loadNativeTimelineAsync(characterId, {
        appId: "chat", chatAccountId: account, timeAware:false,
        signal: controller.signal,
      });
      const candidates = history.filter(entry => {
        if(!inScope(entry,scope,account))return false;
        if(protectedIds.has(entry.id)||protectedIds.has("story:"+entry.id)||!entry.content.trim())return false;
        const date = calendarDate(entry.timestamp);
        return date && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo)
          && (!scanSource || sourceOf(entry) === scanSource) && matches(entry).length>0;
      });
      if(controller.signal.aborted)return;
      if(!candidates.length){setNotice("该范围没有待整理的记录。");return;}
      const request=historyRequest(candidates,selected,matches,state,name);
      const output=Number(outputLimit);
      const estimate=candidates.length+" 条记录 · 预计输入约 "+request.estimate.toLocaleString()+" Token · 输出上限 "+output.toLocaleString()+" Token";
      if(!historyFits(request,Number(contextLimit),output)){
        setNotice(estimate+"。超出上下文或预算未设置，调用 0 次。请缩小范围或核对模型限额。");return;
      }
      if(!window.confirm(estimate+"。\n将调用记忆总结 API（"+api.defaultModel+"）最多 1 次，按服务商计费。估算可能有偏差，截断也可能计费。不会自动拆批、重试或续写。继续吗？")){
        setNotice("已取消，调用 0 次。"); return;
      }
      setLatest(undefined);
      setNotice("正在整理，1 次请求。停止不能撤销已产生的消耗。");
      const result=await simpleLLMCall(api,[{role:"user",content:request.content}],{signal:controller.signal,label:"整理日历记忆",max_tokens:output});
      if(controller.signal.aborted)return;
      if(!result.content)throw new Error(result.error||"未收到结果，未重试。");
      const draft:CalendarDraft={id:crypto.randomUUID(),scope:draftScope(scope,account),at:Date.now(),raw:result.content,
        truncated:!!result.wasTruncated,rows:request.rows,prior:request.prior};
      const report=parseHistory(draft,draft.raw,draft.truncated);
      const complete=!report.incomplete.length&&!report.issues.length;
      if(complete) draft.scanKeys=keys;
      let cached=true;
      try{await storeDraft(draft);}catch{cached=false;}
      if(controller.signal.aborted)return;
      const cacheMessage=cached?"已暂存，可在本机重新预览。":"暂存失败，请在关闭页面前复制完整回复。";
      const preview=recoveryPreview(draft,draft.raw,state);
      if (complete && !preview.events.length) {
        await updateMemoryCalendar(scope,value=>{
          if(controller.signal.aborted || (loadChatScope().chatAccountId??null)!==account)throw Error("账号已切换。");
          rememberScan(value,draft.rows,keys);
        });
        setNotice("已请求 1 次。没有需要写入的事件，跳过重复 "+preview.duplicates+" 项，保护 "+preview.protectedCount+" 项。"+cacheMessage);
      } else {
        setLatest(draft);
        setNotice("已请求 1 次，可能已计费。"+(complete?"":"部分结果未能核对。")+"请在下方预览并勾选，未确认不会写入。"+cacheMessage);
      }
    } catch (error) { if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : "整理失败。"); }
    finally { if(controller.signal.aborted)setNotice("已停止，不自动重试。"); setWorking(false); scanner.current = null; setState(loadMemoryCalendar(scope)); }
  };

  return <section className="memory-calendar" aria-label="日历记忆">
    <header className="memory-calendar-bar">
      <div className="memory-calendar-switch">
        <button type="button" aria-pressed={view === "month"} onClick={() => setView("month")}>月历</button>
        <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>周历</button>
      </div>
      <button type="button" onClick={() => setDay(today)}>今天</button>
      <div className="mc-tools"><button type="button" aria-label="筛选日历" onClick={() => setPanel("filter")}><SlidersHorizontal size={17}/></button>
      <button type="button" aria-label="日历记忆设置" onClick={() => setPanel("settings")}><Settings2 size={18}/></button></div>
    </header>
    <button type="button" className="yr-entry" onClick={()=>setYearOpen(true)}><strong>这一年，我们</strong><small>年度相处报告 →</small></button>
    {yearOpen&&<Suspense fallback={<p>正在打开年鉴…</p>}><YearReview initialId={characterId} close={closeYear}/></Suspense>}
    {!enabled ? <p>日历记忆已关闭，原有记录仍保留。可在右上角设置中开启。</p> : <>
    <div className="memory-calendar-bar">
      <button type="button" aria-label="上一页" onClick={() => shift(-1)}><ChevronLeft size={18}/></button>
      <strong>{view === "month" ? parseIsoDate(day).toLocaleDateString("zh-CN", { year: "numeric", month: "long" }) : formatMonthDay(week[0]) + " – " + formatMonthDay(week[6])}</strong>
      <button type="button" aria-label="下一页" onClick={() => shift(1)}><ChevronRight size={18}/></button>
    </div>
    <div className="memory-calendar-grid" data-view={view}>
      {WEEK.map(value => <span className="memory-calendar-weekday" key={value}>{value}</span>)}
      {matrix.map(date => {
        const items = byDay.get(date) ?? [];
        const period = cycle?.get(date)?.type;
        const indicators=marks(items);
        const count = appearance.columns*appearance.rows;
        const hasCycle=period==="period"||period==="predicted_period";
        const max=count-Number(hasCycle);
        const overflow=indicators.length>max;
        return <div className="memory-calendar-cell" key={date} onClick={()=>setDay(date)} data-selected={day === date} data-out={view === "month" && !isSameMonth(day, date)}>
          <button type="button" aria-label={date + "，" + items.length + "条记录"} style={view==="month"?{minHeight:appearance.height}:undefined} onClick={() => setDay(date)}>
            <span>{Number(date.slice(-2))}</span>
            {view === "month" && <span className="memory-calendar-dots" style={{gridTemplateColumns:"repeat("+appearance.columns+",minmax(0,1fr))"}}>
              {hasCycle && <i data-kind={period}/>}
              {indicators.slice(0,overflow?max-1:max).map(t=><i key={t.id} title={t.name} style={{background:t.color,width:appearance.size,height:appearance.size}}/>)}
              {overflow && <small>+{indicators.length-max+1}</small>}
            </span>}
          </button>
          {view === "week" && <>
            {hasCycle && <span aria-label="经期" style={{color:"#bf6471"}}>●</span>}
            {indicators.map(t => <button className="memory-calendar-icon" type="button" key={t.id} aria-label={t.name}
              data-planned={items.some(i=>i.tags.includes(t.id)&&i.status==="planned")} onClick={() => { setDay(date); }}>
              {t.icon}
            </button>)}
          </>}
        </div>;
      })}
    </div>
    {view==="week" && <p className="memory-calendar-summary">本周 · {tags.filter(t=>t.id!=="event"&&weekCounts.has(t.id)&&t.visible!==false).map(t=>t.name+" "+weekCounts.get(t.id)!.size+" 天").join(" · ")||"暂无记录"}</p>}
    {!!filters.length && <button type="button" onClick={()=>setFilters([])}>清除筛选 · {filters.length}</button>}
    <div className="memory-calendar-bar memory-calendar-day"><strong>{day}</strong><button type="button" onClick={()=>{indexScroll.current=0;setPanel("index");}}>重要经历</button><button type="button" aria-label="新建日历记忆"
      onClick={() => setActive({ id: crypto.randomUUID(), date: day, title: "", source: "manual", tags: ["event"], status: "record", edited: true })}><Plus size={18}/></button></div>
    {selectedDay.length ? <div className="memory-calendar-records">{groups.slice(0,limit).map(group => {
      const groupKey=group[0].id;
      const visible=group.length===1?1:(sceneLimits[groupKey]??0);
      const cards=group.slice(0,visible).map(item=>{
      const open=expanded===item.id;
      return <article className="g-card mem-tl-card" key={item.id} data-source={item.source}>
        <div className="mc-head">
          <button type="button" aria-expanded={open} onClick={()=>expand(open?"":item.id)}>
            <span className="mc-copy"><small><b>{CALENDAR_SOURCES[item.source]}</b>
              {item.startTime}{item.endTime&&item.endTime!==item.startTime&&"–"+(item.endDate?"次日 ":"")+item.endTime} {item.important && <Star size={12}/>} {(first.has(item.id)||item.first) && "首次 · "}
              {[item.status==="planned"?item.rescheduled?"已改期":"待赴约":item.status==="cancelled"?"已取消":item.status==="done"?"已完成":"",...tags.filter(t=>item.tags.includes(t.id)).map(t=>t.name)].filter(Boolean).join(" · ")}
            </small><span>{item.id.startsWith("history:") || item.id.startsWith("recovered:") ? datedTitle(item) : item.title}</span></span>
            <ChevronDown size={16} style={{transform:open?"rotate(180deg)":undefined}}/>
          </button>
          <button type="button" aria-label={"编辑"+item.title} onClick={()=>setActive(item)}><MoreHorizontal size={18}/></button>
        </div>
        {open && <div className="mem-tl-card-detail">
          {item.summary&&<p>{item.summary}</p>}
          {dayDetails.length ? <div className="mem-tl-chat-group">{dayDetails.slice(0,detailLimit).map((e,i)=>
            <div className={"mem-tl-bubble mem-tl-bubble-"+(e.authorType==="user"?"r":"l")} key={e.id+i}>
              <span className="mem-tl-bubble-name">{e.groupName || e.sourceLabel}</span>
              <div className="mem-tl-bubble-body"><p className="mem-tl-bubble-text">{e.content}</p></div>
            </div>)}
            {detailLimit<dayDetails.length&&<button type="button" onClick={()=>setDetailLimit(n=>n+50)}>查看更多</button>}
          </div>: !item.summary && <p>{item.title}</p>}
        </div>}
      </article>;
    });
      if(group.length===1)return cards[0];
      return <details className="mc-scenes" key={groupKey} onToggle={e=>{
        if(e.currentTarget.open&&!visible)setSceneLimits(s=>({...s,[groupKey]:40}));
      }}>
        <summary>剧情　{day===addCalendarDays(today,-1)?"昨天 ":day===addCalendarDays(today,-2)?"前天 ":""}{group[0].startTime}–{group.at(-1)?.startTime}　{group.length} 条摘要</summary>
        {cards}
        {visible<group.length&&<button type="button" onClick={()=>setSceneLimits(s=>({...s,[groupKey]:visible+40}))}>展开更多摘要</button>}
      </details>;
    })}{limit<groups.length&&<button type="button" onClick={()=>setLimit(n=>n+40)}>展开更多记录</button>}</div> : <p className="memory-calendar-summary">当天暂无记录</p>}
    </>}
    {notice && <p className="memory-calendar-summary" role="status">{notice}</p>}
    {(panel||active)&&<dialog ref={dialog} className="mc-modal" aria-label={active?"日历记录详情":"记忆日历选项"} onCancel={e=>{
      e.preventDefault();if(working)return;
      if(active)setActive(undefined);
      else if(tag)setTag(undefined);
      else setPanel(panel==="tags"||panel==="scan"?"settings":undefined);
    }}>
    {panel&&!active&&<div className="memory-calendar-panel">
      <header className="memory-calendar-bar">{(panel==="tags"||panel==="scan")&&<button type="button" disabled={working} onClick={()=>{setTag(undefined);setPanel("settings");}}>返回</button>}<strong>{{filter:"筛选", settings:"日历记忆设置", tags:"标签管理", scan:"整理历史",index:"重要经历"}[panel]}</strong>
      <button type="button" disabled={working} onClick={() => { setPanel(undefined); setTag(undefined); }}>完成</button></header>
      {panel === "filter" && <div className="memory-calendar-pills">
        <button type="button" aria-pressed={!filters.length} onClick={() => setFilters([])}>全部</button>
        {[...tags, { id:"important", name:"重要" },{id:"first",name:"首次"}].map(item => <button type="button" key={item.id} aria-pressed={filters.includes(item.id)}
          onClick={() => setFilters(toggle(filters, item.id))}>{item.name}</button>)}
      </div>}
      {panel==="index" && <>
        <input type="search" placeholder="搜索日期、关键词" value={search} onChange={e=>setSearch(e.target.value)}/>
        {results.slice(0,indexLimit).map(i=><button type="button" key={i.id} onClick={()=>{indexScroll.current=dialog.current?.scrollTop??0;setActive(i);}}>{datedTitle(i)}</button>)}
        {results.length>indexLimit&&<button type="button" onClick={()=>setIndexLimit(n=>n+40)}>查看更多</button>}
        {!index.length&&<p>这里会显示星标、首次经历和纪念日。</p>}
      </>}
      {panel === "settings" && <>
        <label>全局默认<select value={globalCalendar().mode} onChange={e=>void setCalendarMode(scope,e.target.value as CalendarMode,true)}>{modes}</select></label>
        <label>当前角色<select value={followsDefault(scope)?"inherit":state.mode} onChange={e=>void setCalendarMode(scope,e.target.value as CalendarMode|"inherit")}><option value="inherit">跟随全局</option>{modes}</select></label>
        <small>仅记录会根据已有内容标记日期，不调用模型，也不加入提示词。智能记录会在回复中识别事件，按需回忆往事。</small>
        {state.mode==="smart" && <>
          <strong>参与智能记录的来源</strong>
          <div className="memory-calendar-pills">{(["chat","story","facing","group"] as const).map(source=><button type="button" key={source} aria-pressed={state.smartSources.includes(source)} onClick={()=>void save(d=>{d.smartSources=toggle(d.smartSources,source) as CalendarSource[];})}>{CALENDAR_SOURCES[source]}</button>)}</div>
          <label><input type="checkbox" checked={state.autoPlans} onChange={event => { const checked = event.target.checked; void save(data => { data.autoPlans = checked; }); }} />允许角色更新约定</label>
          <label><input type="checkbox" checked={!!state.proactiveRecall} onChange={()=>void save(d=>{d.proactiveRecall=!d.proactiveRecall;})}/>允许角色主动回忆往事</label>
          <small>关闭后仍可记住偏好、回答追问。使用原聊天请求与日历预算，和节日主动联系分开设置。</small>
          <button type="button" onClick={() => setPanel("scan")}>整理历史</button>
        </>}
        <button type="button" onClick={() => setPanel("tags")}>标签与自动识别</button>
        <label>默认视图<select value={state.view} onChange={event => { const v = event.target.value as MemoryCalendarState["view"]; setView(v);void save(data => { data.view = v; }); }}>
          <option value="month">月历</option><option value="week">周历</option>
        </select></label>
        <label><input type="checkbox" checked={state.showCycle} onChange={()=>void save(d=>{d.showCycle=!d.showCycle;})}/>显示我的经期</label>
        <label><input type="checkbox" checked={state.showFirst} onChange={()=>void save(d=>{d.showFirst=!d.showFirst;})}/>标记首次经历</label>
        <details><summary>月历布局</summary>{([["height","日期高度",46,88],["size","圆点大小",3,7],["columns","每行圆点",2,4],["rows","圆点行数",1,4]] as const).map(([key,name,min,max])=>
          <label key={key}>{name}<select value={appearance[key]} onChange={e=>{const n=Number(e.target.value);void save(d=>{d.appearance[key]=n;});}}>{Array.from({length:max-min+1},(_,i)=><option key={i}>{min+i}</option>)}</select></label>)}</details>
        <strong>显示来源</strong>
        <div className="memory-calendar-pills">{knownSources.map(source => <button type="button" key={source}
          aria-pressed={state.sources.includes(source)} onClick={() => void save(data => { data.sources = toggle(data.sources, source) as CalendarSource[]; })}>{CALENDAR_SOURCES[source]}</button>)}</div>
        {state.hidden.length>0&&<button type="button" onClick={()=>void save(d=>{d.hidden=[];})}>恢复所有隐藏记录</button>}
      </>}
      {panel === "tags" && <>
        {!tag ? <><div className="memory-calendar-pills">{tags.map(item => <button type="button" key={item.id} onClick={() => {setGlobalTag(false);setTag(item);}}>{item.icon} {item.name}</button>)}</div>
        <button type="button" onClick={() => {setGlobalTag(false);setTag({ id:"custom:" + crypto.randomUUID(), name:"", icon:"📝", color:"#b48d60", automatic:false, rule:"", sources:["chat","story","facing"] });}}>新增标签</button></>: <>
          <label>名称<input maxLength={24} value={tag.name} onChange={event => setTag({ ...tag, name:event.target.value })}/></label>
          <label>周历图标<input value={tag.icon} maxLength={8} onChange={e=>setTag({...tag,icon:e.target.value})}/></label>
          <label>月历圆点<input type="color" value={tag.color||"#b48d60"} onChange={e=>setTag({...tag,color:e.target.value})}/></label>
          <label><input type="checkbox" checked={tag.visible!==false} onChange={e=>setTag({...tag,visible:e.target.checked})}/>在月历与周历标记</label>
          <label><input type="checkbox" checked={tag.automatic} onChange={event => setTag({ ...tag, automatic:event.target.checked })}/>自动记录</label>
          {eligible.some(t=>t.id===tag.id)&&<label>识别规则<textarea placeholder="例如，确实一起打过游戏，只有邀约时不记" maxLength={300} value={tag.rule} onChange={event => setTag({ ...tag, rule:event.target.value })}/></label>}
          <div className="memory-calendar-pills">{knownSources.filter(source => source !== "manual").map(source => <button key={source} type="button" aria-pressed={tag.sources.includes(source)}
            onClick={() => setTag({ ...tag, sources:toggle(tag.sources, source) as CalendarSource[] })}>{CALENDAR_SOURCES[source]}</button>)}</div>
          <label>应用范围<select value={globalTag?"all":"current"} onChange={e=>setGlobalTag(e.target.value==="all")}><option value="current">仅当前角色</option><option value="all">全局默认（保留角色自定义）</option></select></label>
          <button type="button" disabled={!tag.name.trim()||!tag.icon.trim()} onClick={async () => {
            const next={...tag,name:tag.name.trim()};
            if(globalTag) await setGlobalCalendarTag(next);
            await save(value=>{value.tags=value.tags.filter(t=>t.id!==tag.id);if(!globalTag)value.tags.push(next);});setTag(undefined);
          }}>保存标签</button>
          {state.tags.some(item => item.id === tag.id) && <button type="button" onClick={async () => {
            if(globalTag) await setGlobalCalendarTag(tag,true);
            await save(value=>{value.tags=value.tags.filter(t=>t.id!==tag.id);});setTag(undefined);
          }}>{CALENDAR_TAGS.some(t=>t.id===tag.id)?"恢复默认":"移除自定义设置"}</button>}
          <button type="button" onClick={()=>setTag(undefined)}>返回标签列表</button>
        </>}
      </>}
      {panel === "scan" && <>
        {notice&&<p role="status">{notice}</p>}
        <strong>新请求 · 可能计费</strong>
        <small>本地扫描，确认后最多调用一次记忆总结 API。剧情只读已有摘要。只发规则、相关事件简讯和所选记录，不附完整人设。请按当前模型填写限额。</small>
        <div className="memory-calendar-pills">{eligible.map(t=><button key={t.id} type="button" disabled={working} aria-pressed={scanTags.includes(t.id)} onClick={()=>setScanTags(toggle(scanTags,t.id))}>{t.icon} {t.name}</button>)}</div>
        <div className="memory-calendar-pills">{[7,30,90,0].map(n=><button key={n} type="button" disabled={working} onClick={()=>{setDateTo(today);setDateFrom(n?addCalendarDays(today,1-n):"");}}>{n?"近 "+n+" 天":"全部"}</button>)}</div>
        <label>整理方式<select value={scanMode} disabled={working} onChange={e=>setScanMode(e.target.value as ScanMode)}>
          <option value="incremental">增量整理</option>
          <option value="gaps">查漏补缺</option>
          <option value="all">重新核对全部</option>
        </select></label>
        <small>{scanMode==="incremental"?"跳过已用相同标签规则扫描的原文。":scanMode==="gaps"?"只查尚未匹配所选标签的原文，包括以前扫过却漏标的内容。":"重新检查所选范围，可能消耗更多 Token。"} 写入前先预览，只新增事件或补标签，保留原有标题和概述。默认与原文分开显示。</small>
        <label>来源<select value={scanSource} disabled={working} onChange={event => setScanSource(event.target.value)}>
          <option value="">全部来源</option>{knownSources.filter(source => source !== "manual").map(source => <option value={source} key={source}>{CALENDAR_SOURCES[source]}</option>)}
        </select></label>
        <label>起始日期<input type="date" disabled={working} value={dateFrom} onChange={event => setDateFrom(event.target.value)} /></label>
        <label>截止日期<input type="date" disabled={working} value={dateTo} onChange={event => setDateTo(event.target.value)} /></label>
        <label>上下文总量（Token）<input type="number" min="1" disabled={working} value={contextLimit} onChange={e=>setContextLimit(e.target.value)}/></label>
        <label>输出上限（Token）<input type="number" min="1" disabled={working} placeholder="按模型和预算填写" value={outputLimit} onChange={e=>setOutputLimit(e.target.value)}/></label>
        {working ? <button type="button" onClick={() => scanner.current?.abort()}>停止整理</button>
          : <button type="button" disabled={!scanTags.length || (!!dateFrom && !!dateTo && dateFrom > dateTo)} onClick={() => void scan()}>扫描历史</button>}
        <HistoryRecovery key={draftScope(scope,account)} account={account} scope={scope} busy={working} latest={latest} clear={()=>setLatest(undefined)} refresh={setEntries}/>
      </>}
    </div>}
    {active && <form className="memory-calendar-panel" aria-label="日历记录详情" onSubmit={event => {
      event.preventDefault();
      const other=mergeOptions.find(item=>item.id===mergeId);
      const original=all.find(item=>item.id===active.id);
      const displayOnly=original && JSON.stringify({...original,separate:active.separate})===JSON.stringify(active);
      const stored=state.records.find(item=>item.id===active.id);
      const next=other ? combine(active,other) : displayOnly && stored
        ? {...stored,separate:active.separate} : {...active,edited:true};
      // Older manual groups reused the first raw card ID. Free it for that
      // original when detaching the group for the first time.
      if (next.separate && /^(story|meeting):/.test(next.id)) next.id="detached:"+next.id;
      void updateMemoryCalendar(scope,data=>{
        data.records=[...data.records.filter(item=>item.id!==active.id&&item.id!==other?.id),next];
      }).then(()=>{if(panel!=="index"){setDay(active.date);if(!all.some(r=>r.id===active.id))setNotice("日历记录已保存。");}setActive(undefined);}).catch(()=>setNotice("保存失败，请重试。"));
    }}>
      <header className="memory-calendar-bar"><strong>日历记录</strong><button type="button" onClick={() => setActive(undefined)}>{panel==="index"?"返回":"关闭"}</button></header>
      <label>日期<input type="date" required value={active.date} onChange={event => {setMergeId("");setActive({ ...active, date:event.target.value });}}/></label>
      <label>内容<textarea required maxLength={500} value={active.title} onChange={event => setActive({ ...active, title:event.target.value })}/></label>
      <label>概述<textarea value={active.summary??""} onChange={e=>setActive({...active,summary:e.target.value})}/></label>
      {active.sourceId&&<details><summary>查看原文 · {references(active).length} 条</summary>
        {entries.filter(e=>references(active).includes(e.id)).map(e=><p key={e.id}>{e.content}</p>)}
      </details>}
      {canToggleOriginals(active) && <>
        <button type="button" onClick={()=>{
          setMergeId("");
          setActive(displayOriginals(active,!active.separate));
        }}>{active.separate ? "合并展示原文" : "取消关联"}</button>
        <small>{active.separate ? "事件与原文分开显示" : "事件与原文合并展示"}。保留标题、概述和全部标签，保存后生效。</small>
      </>}
      {!!mergeOptions.length && <label>合并到本条<select value={mergeId} onChange={e=>setMergeId(e.target.value)}>
        <option value="">不合并</option>
        {mergeOptions.map(i=><option key={i.id} value={i.id}>{i.startTime} {i.title}</option>)}
      </select></label>}
      {references(active).length>1&&<button type="button" onClick={()=>{
        if(!window.confirm("按原文拆成单条已发生记录，替换本条的标题和概述，原始记忆保留。继续吗？"))return;
        void updateMemoryCalendar(scope,data=>{data.records=[...data.records.filter(r=>r.id!==active.id),...splitEvent(active,entries)];})
          .then(()=>setActive(undefined)).catch(e=>setNotice(String(e)));
      }}>按原始记录拆分</button>}
      <label>状态<select value={active.status} onChange={event => {setMergeId("");setActive({ ...active, rescheduled:false, status:event.target.value as CalendarMemory["status"] });}}>
        <option value="record">已发生</option><option value="planned">已约定</option><option value="done">已完成</option><option value="cancelled">已取消</option>
      </select></label>
      <label><input type="checkbox" checked={!!active.important} onChange={event => setActive({ ...active, important:event.target.checked })}/>重要</label>
      <label><input type="checkbox" checked={active.first??first.has(active.id)} onChange={e=>setActive({...active,first:e.target.checked})}/>首次经历</label>
      <label><input type="checkbox" checked={!!active.anniversary} onChange={e=>setActive({...active,anniversary:e.target.checked})}/>设为纪念日</label>
      <div className="memory-calendar-pills">{tags.map(item => <button type="button" key={item.id} aria-pressed={active.tags.includes(item.id)}
        onClick={() => setActive({ ...active, tags:toggle(active.tags, item.id) })}>{item.name}</button>)}</div>
      <button type="submit">保存</button>
      {active.previousPlan && <button type="button" onClick={() => {
        const restored: CalendarMemory = { ...active, ...active.previousPlan, previousPlan: undefined, rescheduled:false, edited: true };
        void save(value => { value.records = value.records.map(item => item.id === restored.id ? restored : item); });
        setActive(restored); if(panel!=="index")setDay(restored.date);
      }}>撤销上次约定变更</button>}
      {all.some(item => item.id === active.id) && <button type="button" onClick={() => {
        void save(value => { value.hidden = [...new Set([...value.hidden, active.id])]; });
        setActive(undefined); noticeText("已从日历隐藏");
      }}>从日历隐藏</button>}
      {notice&&<small role="status">{notice}</small>}
    </form>}
    </dialog>}
  </section>;
}
