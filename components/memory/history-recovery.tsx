"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getApiLogs, type DebugInfo } from "@/lib/api-log-store";
import { loadNativeTimelineAsync, type NativeTimelineEntry } from "@/lib/short-term-assembler";
import { loadChatScope } from "@/lib/chat-scope-storage";
import { loadCharacters } from "@/lib/character-storage";
import { datedTitle, references } from "@/lib/calendar-history";
import { calendarDate, calendarTags, loadMemoryCalendar, updateMemoryCalendar, type Scope } from "@/lib/memory-calendar";
import {
  independentEvents,
  recoveryDates,
  applyRecoveryDates,
  type DateEvidence,
  draftScope,
  listDrafts,
  deleteDraft,
  legacyDraft,
  inScope,
  changedSources,
  recoveryPreview,
  recoveryKey,
  type CalendarDraft,
} from "@/lib/calendar-recovery";

type Props = {
  scope: Scope;
  account: string | null;
  busy: boolean;
  latest?: CalendarDraft;
  clear: () => void;
  refresh: (history: NativeTimelineEntry[]) => void;
};
const label = (at: number) => new Date(at).toLocaleString("zh-CN", { hour12: false });

export function HistoryRecovery({ scope, account, busy, latest, clear, refresh }: Props) {
  const fold = useRef<HTMLDetailsElement>(null);
  const key = draftScope(scope, account);
  const name = loadCharacters().find((c) => c.id === scope.characterId)?.name ?? "";
  const [saved, setSaved] = useState<CalendarDraft[]>([]);
  const [draft, setDraft] = useState<CalendarDraft>();
  const [selected, select] = useState<string[]>([]);
  const [message, notice] = useState("");
  const [loading, wait] = useState(false);
  const [mode, setMode] = useState<"home" | "logs" | "paste" | "dates">("home");
  const [hints, setHints] = useState(new Map<string, DateEvidence>());
  const [dates, setDates] = useState(new Map<string, string>());
  const [revision, reload] = useState(0);
  const [onlyContent, only] = useState(false);
  const [pasted, paste] = useState("");
  const [limit, more] = useState(40);
  const state = useMemo(() => loadMemoryCalendar(scope), [scope, draft, revision]);
  const tags = useMemo(() => new Map(calendarTags(state).map((t) => [t.id, t.name])), [state]);
  const report = useMemo(
    () => (draft ? recoveryPreview(draft, draft.raw, state, onlyContent) : null),
    [state, draft, onlyContent],
  );
  const sources = useMemo(() => new Map(draft?.rows.map((r) => [r.id, r])), [draft]);
  const readLogs = () =>
      name
        ? getApiLogs()
            .filter(
              (l) =>
                !!l.rawResponse &&
                l.characterName === "整理日历记忆" &&
                l.source === "background" &&
                l.messages?.[0]?.content?.startsWith("只整理用户与" + name + "共同经历"),
            )
            .reverse()
        : [];
  const logs = mode === "logs" ? readLogs() : [];
  const independent = useMemo(() => independentEvents(state), [state]);
  const review = useMemo(() => {
    const rank = (e: typeof independent[number]) => !hints.has(e.id) ? 1 : hints.get(e.id)?.date === e.date ? 2 : 0;
    return [...independent].sort((a,b) => rank(a)-rank(b) || a.date.localeCompare(b.date));
  }, [independent, hints]);
  const differences = review.filter(e => hints.has(e.id) && hints.get(e.id)?.date !== e.date);
  function open(item?: CalendarDraft, page: typeof mode = "home") {
    setHints(new Map());
    setDates(new Map());
    setDraft(item);
    setMode(page);
    select([]);
    notice("");
    only(false);
    more(40);
    if (page !== "paste" && !item?.pasted) paste("");
  }
  useEffect(() => {
    if (!fold.current) return;
    if (busy) {
      fold.current.open = false;
      return;
    }
    if (latest && latest.scope === key) {
      fold.current.open = true;
      fold.current.scrollIntoView?.({ block: "start" });
    }
  }, [latest, key, busy]);
  useEffect(() => {
    let cancelled = false;
    void listDrafts(key)
      .then((items) => {
        if (!cancelled) setSaved(items);
      })
      .catch(() => {
        if (!cancelled) notice("暂时无法读取本地暂存，仍可以查看旧日志。");
      });
    return () => {
      cancelled = true;
    };
  }, [key, revision, latest, busy]);
  useEffect(() => {
    open(latest?.scope === key ? latest : undefined);
  }, [latest, key]);
  function checkAccount() {
    if ((loadChatScope().chatAccountId ?? null) !== account) throw Error("聊天账号已切换，请重新打开。");
  }
  async function local(fn: () => Promise<void>) {
    if (busy || loading) return;
    wait(true);
    notice("");
    try {
      checkAccount();
      await fn();
    } catch (e) {
      notice(e instanceof Error ? e.message : "本地操作失败。");
    } finally {
      wait(false);
    }
  }
  async function current() {
    const entries = await loadNativeTimelineAsync(scope.characterId, {
      appId: "chat",
      chatAccountId: account,
      timeAware: false,
    });
    return entries.filter((e) => inScope(e, scope, account));
  }
  async function readLog(log: DebugInfo) {
    // Reading the timeline is optional. Even a failed read leaves the model reply usable.
    const history = await current().catch(() => []);
    checkAccount();
    open(legacyDraft(log, name, key, history, loadMemoryCalendar(scope)));
  }
  function changeDate(id: string, original: string, value: string) {
    setDates(prev => {
      const next = new Map(prev);
      if (original === value) next.delete(id);
      else next.set(id, value);
      return next;
    });
  }
  async function reviewDates() {
    const history = await current().catch(() => []);
    checkAccount();
    const replies = [...saved.map(d => d.raw), ...readLogs().map(l => l.rawResponse)];
    open(undefined, "dates");
    setHints(recoveryDates(independent, replies, history, state));
    fold.current?.scrollIntoView?.({ block: "start" });
  }
  async function saveDates() {
    if (!dates.size || !window.confirm("只修改选中的 " + dates.size + " 条独立记忆的日期？聊天原文不变。")) return;
    let count = 0;
    await updateMemoryCalendar(scope, data => {
      checkAccount();
      count = applyRecoveryDates(data, independent, dates);
    });
    open();
    reload(n => n + 1);
    notice("已修改 " + count + " 条日期，未调用 API。");
  }
  async function save() {
    if (!draft || !report || draft.scope !== key || !selected.length) return;
    const ids = new Set(selected);
    const pick = report.events.filter((e) => ids.has(e.id)).map(e => {
      if (e.source !== "manual" || !dates.has(e.id)) return e;
      const date = dates.get(e.id)!;
      if (!date || calendarDate(date) !== date) throw Error("请先填写「" + e.title + "」的日期。");
      return { ...e, date };
    });
    const needsSource = pick.some((e) => e.source !== "manual");
    const history = needsSource ? await current().catch(() => null) : null;
    checkAccount();
    let linked = 0,
      independent = 0,
      stale = 0;
    const stillPending: string[] = [];
    await updateMemoryCalendar(scope, (data) => {
      checkAccount();
      const changed = history ? changedSources(draft, history, data) : null;
      const known = new Set(data.records.map(recoveryKey));
      const protectedIds = new Set([...data.hidden, ...data.records.map((r) => r.id)]);
      const activeTags = calendarTags(loadMemoryCalendar(scope));
      for (const event of pick) {
        const fingerprint = recoveryKey(event);
        if (
          known.has(fingerprint) ||
          protectedIds.has(event.id) ||
          protectedIds.has("recovered:" + fingerprint)
        )
          continue;
        if (event.source !== "manual") {
          if (
            !changed ||
            references(event).some((id) => changed.has(id)) ||
            event.tags.some((id) => !activeTags.some((t) => t.id === id && t.sources.includes(event.source)))
          ) {
            stale++;
            stillPending.push(event.id);
            continue;
          }
          linked++;
        } else independent++;
        // Restoration never edits old memories or marks the original range scanned.
        data.records.push(event);
        known.add(fingerprint);
        protectedIds.add(event.id);
      }
    });
    if (history) refresh(history);
    const skipped = pick.length - linked - independent - stale;
    reload((n) => n + 1);
    select(stillPending);
    notice(
      "已补回 " +
        (linked + independent) +
        " 项，其中独立记忆 " +
        independent +
        " 项。" +
        (skipped ? "跳过 " + skipped + " 项重复记录。" : "") +
        (stale ? stale + " 项原文有变化，可勾选「只保存内容」后再补回。" : "") +
        "未调用 API。" +
        (independent && !state.sources.includes("manual")
          ? "如需查看，请在日历记忆设置的「显示来源」勾选「手动」。"
          : ""),
    );
  }
  useEffect(() => {
    if (fold.current?.open && (draft || message)) fold.current.scrollIntoView?.({ block: "start" });
  }, [draft, message]);
  const all = report?.events ?? [];
  const picked = new Set(selected);
  return (
    <details ref={fold} className="history-rescue">
      <summary>本地恢复 · 不调用 API</summary>
      {message && <p role="status">{message}</p>}
      {!draft && mode === "home" && (
        <small>不用复制聊天记录。选择之前的整理时间，勾选想保留的事件即可。</small>
      )}
      <fieldset disabled={busy || loading}>
        {!draft && mode === "home" && (
          <>
            {!!independent.length && (
              <button type="button" onClick={() => void local(reviewDates)}>核对已补回的日期</button>
            )}
            <button type="button" className="recover-main" onClick={() => open(undefined, "logs")}>
              从旧日志恢复
            </button>
            <button type="button" onClick={() => open(undefined, "paste")}>
              粘贴模型回复
            </button>
            {!!saved.length && (
              <>
                <b>最近暂存</b>
                <small>按角色、身份和账号保留最近 3 次回复及对应原文。</small>
              </>
            )}
            {saved.map((d) => (
              <div className="history-row" key={d.id}>
                <button type="button" onClick={() => open(d)}>
                  {label(d.at)} · {d.rows.length} 条 · 预览
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("删除这份本机暂存？已保存的日历记忆不会改变。"))
                      void local(async () => {
                        await deleteDraft(d.id);
                        if (latest?.id === d.id) clear();
                        reload((n) => n + 1);
                      });
                  }}
                >
                  删除
                </button>
              </div>
            ))}
          </>
        )}
        {!draft && mode === "dates" && (
          <>
            <strong>独立记忆 · {review.length} 项，找到原文 {hints.size} 项，日期不同 {differences.length} 项</strong>
            <small>按旧回复里的引文查找本机记录。原文日期仅供参考，可能是谈起往事的那一天。找不到唯一原文时可以自己填。已手动改过日期的记录不会自动套用建议。</small>
            {!!differences.length && <button type="button" onClick={() => {
              const next = new Map(dates);
              for (const e of differences) if (!next.has(e.id)) next.set(e.id, hints.get(e.id)!.date);
              setDates(next);
            }}>选用全部原文日期（{differences.length}）</button>}
            <div className="history-results">
              {review.slice(0,limit).map(e => {
                const hint = hints.get(e.id);
                return <div key={e.id}>
                  <strong>{datedTitle(e)}</strong>
                  <small>{e.tags.map(t => tags.get(t) ?? t).join(" · ")}</small>
                  {e.summary && <p>{e.summary}</p>}
                  {hint ? <p>原文 {hint.date} · 「{hint.quote}」</p> : <small>请自行核对日期</small>}
                  {hint && hint.date !== e.date && !dates.has(e.id) && (
                    <button type="button" onClick={() => changeDate(e.id, e.date, hint.date)}>选用 {hint.date}</button>
                  )}
                  <label>改为<input type="date" aria-label={"修改日期 " + e.title} value={dates.get(e.id) ?? e.date}
                    onChange={ev => changeDate(e.id, e.date, ev.target.value)} /></label>
                  {dates.has(e.id) && <button type="button" onClick={() => changeDate(e.id, e.date, e.date)}>取消这项修改</button>}
                </div>;
              })}
              {review.length > limit && <button type="button" onClick={() => more(n => n + 40)}>显示更多</button>}
            </div>
            <button type="button" className="recover-main" disabled={!dates.size || [...dates.values()].some(v => !v)}
              onClick={() => void local(saveDates)}>保存 {dates.size} 项日期修改</button>
            <button type="button" onClick={() => open()}>返回恢复首页</button>
          </>
        )}
        {!draft && mode === "logs" && (
          <>
            <strong>选择一次整理 · {name}</strong>
            <small>
              这里会自动读取当时的回复。旧日志可能只保留前 8000 个字符，能读到的完整事件仍可补回。
            </small>
            {!logs.length && <small>没有找到这个角色的旧日志。请确认使用的是原来的浏览器和网址。</small>}
            {logs.map((log) => (
              <button type="button" key={log.id} onClick={() => void local(() => readLog(log))}>
                {label(Date.parse(log.timestamp))} · {log.model} · 尝试恢复
              </button>
            ))}
            <button type="button" onClick={() => open(undefined, "paste")}>
              粘贴模型回复
            </button>
            <button type="button" onClick={() => open()}>
              返回恢复首页
            </button>
          </>
        )}
        {!draft && mode === "paste" && (
          <>
            <strong>粘贴模型整理好的结果</strong>
            <small>
              选填。只有拿到模型返回的事件列表时才用这里。请勿粘贴聊天原文、密钥或其他指令。结果只会作为独立记忆预览。
            </small>
            <textarea
              rows={5}
              value={pasted}
              onChange={(e) => paste(e.target.value)}
              placeholder="粘贴包含日期、标题、摘要的模型回复（JSON）"
              aria-label="模型整理结果"
            />
            <button
              type="button"
              className="recover-main"
              disabled={!pasted.trim()}
              onClick={() =>
                open({
                  id: "paste",
                  at: Date.now(),
                  scope: key,
                  raw: pasted,
                  truncated: false,
                  rows: [],
                  prior: [],
                  pasted: true,
                })
              }
            >
              本地预览
            </button>
            <button type="button" onClick={() => open()}>
              返回恢复首页
            </button>
          </>
        )}
        {loading && <small>正在本机处理…</small>}
        {draft && report && (
          <>
            <strong>
              {name} · {all.length ? "可补回 " + all.length + " 项" : message ? "已处理" : "预览结果"}
            </strong>
            {draft.legacy && <small>{label(draft.at)} · 请核对这些经历是否属于当前角色和身份。</small>}
            {(draft.truncated || report.cut) && (
              <small>
                {draft.legacy ? "旧日志只保留了部分回复。" : "回复有一部分没有保存完整。"}
                只提取完整的事件，不会重新生成。
              </small>
            )}
            {!message && report.duplicates > 0 && (
              <small>已跳过 {report.duplicates} 项重复或隐藏的记录。</small>
            )}
            {report.skipped > 0 && <small>有 {report.skipped} 项缺少有效的日期或标题，暂时无法补回。</small>}
            {!all.length && !message && (
              <p>
                {report.duplicates
                  ? "没有其他可补回的事件。"
                  : "这份回复里没有读到完整的事件。可以换一条旧日志，或粘贴模型返回的结果。"}
              </p>
            )}
            {!!all.length && (
              <>
                <small>
                  {all.length - report.independent} 项有原文 · {report.independent} 项独立记忆
                </small>
                {!!report.independent && (
                  <small>
                    独立记忆会保留日期、标题、摘要和可识别的标签，不能展开查看原聊天。原记录不变。
                  </small>
                )}
                {!draft.pasted && (onlyContent || all.length > report.independent) && (
                  <label>
                    <input
                      type="checkbox"
                      checked={onlyContent}
                      onChange={(e) => {
                        only(e.target.checked);
                        setDates(new Map());
                        select([]);
                        notice("");
                      }}
                    />
                    只保存内容，不关联原文
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => select(picked.size === all.length ? [] : all.map((e) => e.id))}
                >
                  {picked.size === all.length ? "取消全选" : "全选可补回的事件"}
                </button>
                <div className="history-results">
                  {all.slice(0, limit).map((e) => (
                    <div key={e.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={picked.has(e.id)}
                          onChange={() =>
                            select(
                              picked.has(e.id) ? selected.filter((id) => id !== e.id) : [...selected, e.id],
                            )
                          }
                        />
                        {datedTitle({ ...e, date: dates.get(e.id) || e.date })}
                      </label>
                      <small>
                        {e.source === "manual" ? "独立记忆" : "已关联原文"} ·{" "}
                        {e.tags.map((id) => tags.get(id) ?? id).join("、")}
                      </small>
                      {e.summary && <p>{e.summary}</p>}
                      {report.suggestions.has(e.id) && (
                        <button type="button" onClick={() => changeDate(e.id, e.date, report.suggestions.get(e.id)!)}>
                          模型日期 {e.date} · 选用原文日期 {report.suggestions.get(e.id)}
                        </button>
                      )}
                      {e.source === "manual" && (
                        <label>日期待核对<input type="date" aria-label={"补回日期 " + e.title}
                          value={dates.get(e.id) ?? e.date}
                          onChange={ev => changeDate(e.id, e.date, ev.target.value)} /></label>
                      )}
                      {e.source !== "manual" && (
                        <details>
                          <summary>核对原文</summary>
                          {references(e)
                            .flatMap((id) => sources.get(id) ?? [])
                            .map((r) => (
                              <p key={r.index}>
                                {r.date} {r.time} · {r.text}
                              </p>
                            ))}
                        </details>
                      )}
                    </div>
                  ))}
                  {all.length > limit && (
                    <button type="button" onClick={() => more((n) => n + 40)}>
                      显示更多
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="recover-main"
                  disabled={!picked.size}
                  onClick={() => void local(save)}
                >
                  写入所选 {picked.size} 项 · 不调用 API
                </button>
              </>
            )}
            {draft.pasted ? (
              <button type="button" onClick={() => open(undefined, "paste")}>
                修改粘贴内容
              </button>
            ) : (
              <details>
                <summary>查看模型回复</summary>
                <textarea aria-label="模型整理回复" readOnly value={draft.raw} rows={5} />
                <button
                  type="button"
                  onClick={() => {
                    paste(draft.raw);
                    open(undefined, "paste");
                  }}
                >
                  修改副本并重新解析
                </button>
              </details>
            )}
            {draft.legacy && (
              <button type="button" onClick={() => open(undefined, "logs")}>
                换一条旧日志
              </button>
            )}
            <button type="button" onClick={() => open()}>
              关闭预览
            </button>
          </>
        )}
      </fieldset>
    </details>
  );
}
