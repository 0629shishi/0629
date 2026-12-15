"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getApiLogs } from "@/lib/api-log-store";
import {
  loadNativeTimelineAsync,
  type NativeTimelineEntry,
} from "@/lib/short-term-assembler";
import { loadChatScope } from "@/lib/chat-scope-storage";
import { loadCharacters } from "@/lib/character-storage";
import { applyHistory, parseHistory, references } from "@/lib/calendar-history";
import {
  calendarTags,
  loadMemoryCalendar,
  updateMemoryCalendar,
  type Scope,
} from "@/lib/memory-calendar";
import {
  draftScope,
  listDrafts,
  deleteDraft,
  legacyDraft,
  inScope,
  changedSources,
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
const label = (at: number) =>
  new Date(at).toLocaleString("zh-CN", { hour12: false });
export function HistoryRecovery({
  scope,
  account,
  busy,
  latest,
  clear,
  refresh,
}: Props) {
  const fold = useRef<HTMLDetailsElement>(null);
  const [original, setOriginal] = useState("");
  useEffect(() => {
    if (!fold.current) return;
    if (busy) {
      fold.current.open = false;
      return;
    }
    if (latest) {
      fold.current.open = true;
      fold.current.scrollIntoView?.({ block: "start" });
    }
  }, [latest, busy]);
  const key = draftScope(scope, account);
  const [saved, setSaved] = useState<CalendarDraft[]>([]);
  const [draft, setDraft] = useState<CalendarDraft>();
  const [raw, setRaw] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [revision, reload] = useState(0);
  const report = useMemo(
    () =>
      draft
        ? parseHistory(
            draft,
            raw,
            !draft.legacy && draft.truncated && raw === draft.raw,
          )
        : null,
    [draft, raw],
  );
  const sources = useMemo(
    () => new Map(draft?.rows.map((r) => [r.id, r])),
    [draft],
  );
  const logs = useMemo(
    () =>
      showLogs
        ? getApiLogs()
            .filter(
              (l) =>
                !!l.rawResponse &&
                l.characterName === "整理日历记忆" &&
                l.source === "background" &&
                l.messages?.[0]?.content?.startsWith(
                  "只整理用户与" +
                    (loadCharacters().find((c) => c.id === scope.characterId)
                      ?.name ?? "") +
                    "共同经历",
                ),
            )
            .reverse()
        : [],
    [showLogs, scope.characterId, latest, busy],
  );
  function open(item?: CalendarDraft) {
    setDraft(item);
    setRaw(item?.raw ?? "");
    setSelected([]);
    setMessage("");
  }
  useEffect(() => {
    let cancelled = false;
    void listDrafts(key)
      .then((items) => {
        if (!cancelled) setSaved(items);
      })
      .catch(() => {
        if (!cancelled) setMessage("无法读取本地暂存。");
      });
    return () => {
      cancelled = true;
    };
  }, [key, revision, latest, busy]);
  useEffect(() => {
    open(latest?.scope === key ? latest : undefined);
  }, [latest, key]);
  async function local(work: () => Promise<void>) {
    if (busy || loading) return;
    setLoading(true);
    setMessage("");
    try {
      await work();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "本地操作失败。");
    } finally {
      setLoading(false);
    }
  }
  async function current() {
    const rows = await loadNativeTimelineAsync(scope.characterId, {
      appId: "chat",
      chatAccountId: account,
      timeAware: false,
    });
    if ((loadChatScope().chatAccountId ?? null) !== account)
      throw Error("聊天账号已切换，请重新打开。");
    return rows.filter((e) => inScope(e, scope, account));
  }
  async function save() {
    if (!draft || !report || draft.scope !== key || !selected.length) return;
    const history = await current();
    let written = 0;
    await updateMemoryCalendar(scope, (state) => {
      const changed = changedSources(draft, history, state);
      const tags = calendarTags(loadMemoryCalendar(scope));
      const valid = report.events.filter((item) => {
        if (
          !selected.includes(item.id) ||
          references(item).some((id) => changed.has(id))
        )
          return false;
        if (
          item.tags.some(
            (id) =>
              !tags.some((t) => t.id === id && t.sources.includes(item.source)),
          )
        )
          return false;
        const old = draft.prior.find((o) => o.id === item.id);
        const existing = state.records.find((o) => o.id === item.id);
        if (old && JSON.stringify(existing) !== JSON.stringify(old))
          return false;
        if (existing && !old) return false;
        return true;
      });
      // Local salvage never marks the entire range as processed.
      written = applyHistory(state, valid, draft, []);
    });
    refresh(history);
    setMessage(
      "已写入 " +
        written +
        " 项，跳过 " +
        (selected.length - written) +
        " 项（重复、已编辑或来源变更）。未调用 API。",
    );
    setSelected([]);
  }
  return (
    <details ref={fold} className="history-rescue">
      <summary>本地恢复 · 不调用 API</summary>
      <small>
        整理已生成回复但未写入时，可在这里核对并恢复。只恢复经过验证的事件。
      </small>
      <small>
        本机按角色、身份和账号保留最近 3
        次回复及对应原文。可删除暂存，不影响已写入的日历。
      </small>
      <fieldset disabled={busy || loading}>
        {saved.map((d) => (
          <div className="history-row" key={d.id}>
            <button type="button" onClick={() => open(d)}>
              {label(d.at)} · {d.rows.length} 条 · 重新解析
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm("删除这份本地暂存？"))
                  void local(async () => {
                    await deleteDraft(d.id);
                    if (draft?.id === d.id) open();
                    if (latest?.id === d.id) clear();
                    reload((n) => n + 1);
                  });
              }}
            >
              删除
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setShowLogs(!showLogs)}>
          {showLogs ? "收起旧日志" : "从旧日志恢复"}
        </button>
        {showLogs && (
          <>
            <small>
              请在原来的浏览器和账号下，选择当时的请求。旧日志最多保留回复前
              8000 个字符，原文编号需要重新核对。
            </small>
            {!logs.length && <small>没有找到当前角色的整理日志。</small>}
            {logs.length > 0 && (
              <details>
                <summary>编号核对失败？补充原请求</summary>
                <small>
                  如果后台保留了完整请求，请粘贴同一次的用户提示词（以「只整理用户与」开头），再点该条日志的「尝试恢复」。不用粘贴密钥或请求头。只在本机核对，不发送。
                </small>
                <textarea
                  rows={4}
                  value={original}
                  onChange={(e) => setOriginal(e.target.value)}
                  aria-label="完整整理请求"
                />
              </details>
            )}
            {logs.map((log) => (
              <button
                type="button"
                key={log.id}
                onClick={() =>
                  void local(async () => {
                    open();
                    const history = await current();
                    const name =
                      loadCharacters().find((c) => c.id === scope.characterId)
                        ?.name ?? "";
                    open(
                      legacyDraft(
                        log,
                        name,
                        key,
                        history,
                        loadMemoryCalendar(scope),
                        original,
                      ),
                    );
                    setOriginal("");
                    setShowLogs(false);
                  })
                }
              >
                {label(Date.parse(log.timestamp))} · {log.model} · 尝试恢复
              </button>
            ))}
          </>
        )}
        {loading && <small>正在本机核对…</small>}
        {draft && report && (
          <>
            <strong>
              {draft.legacy ? "旧日志预览" : "解析预览"} · 可核对{" "}
              {report.events.length} 项 · 异常 {report.issues.length} 项
            </strong>
            {draft.legacy && (
              <small>
                旧日志可能仅有前半段，已按当前原文重建编号。请展开查看来源，只勾选确认无误的事件。
              </small>
            )}
            {draft.originalCount && (
              <small>
                原请求有 {draft.originalCount} 条，已逐条核对{" "}
                {draft.rows.length}{" "}
                个编号。未核对的编号和涉及旧事件更新的项目会跳过。
              </small>
            )}
            {draft.truncated && draft.legacy && (
              <small>旧日志已截断，不代表模型一定达到了输出上限。</small>
            )}
            {report.incomplete.map((s) => (
              <small key={s}>{s}</small>
            ))}
            {report.issues.length > 0 && (
              <details>
                <summary>查看异常原因</summary>
                {report.issues.map((s) => (
                  <small key={s}>{s}</small>
                ))}
              </details>
            )}
            <details>
              <summary>查看回复或粘贴完整结果</summary>
              <small>
                可修改副本后重新解析，原暂存不变。请只粘贴同一次请求的回复。
              </small>
              <textarea
                key={draft.id}
                defaultValue={draft.raw}
                aria-label="整理回复副本"
                rows={6}
              />
              <button
                type="button"
                onClick={(e) => {
                  setRaw(
                    e.currentTarget.parentElement!.querySelector("textarea")!
                      .value,
                  );
                  setMessage("");
                  setSelected([]);
                }}
              >
                本地重新解析
              </button>
            </details>
            {!!report.events.length && (
              <>
                {!draft.legacy && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelected(
                        selected.length ? [] : report.events.map((r) => r.id),
                      )
                    }
                  >
                    {selected.length ? "清空选择" : "全选可用事件"}
                  </button>
                )}
                <div className="history-results">
                  {report.events.map((e) => (
                    <div key={e.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.includes(e.id)}
                          onChange={() =>
                            setSelected(
                              selected.includes(e.id)
                                ? selected.filter((id) => id !== e.id)
                                : [...selected, e.id],
                            )
                          }
                        />
                        {e.date} · {e.title}
                      </label>
                      <small>{e.summary}</small>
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
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!selected.length}
                  onClick={() => void local(save)}
                >
                  写入所选 {selected.length} 项 · 不调用 API
                </button>
              </>
            )}
            <button type="button" onClick={() => open()}>
              关闭预览
            </button>
          </>
        )}
      </fieldset>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
