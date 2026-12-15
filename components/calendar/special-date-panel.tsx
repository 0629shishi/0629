"use client";
import { useEffect, useRef, useState } from "react";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatScope, resolveChatAccountUserIdentity } from "@/lib/chat-scope-storage";
import { changeConfig, countdown, dateKey, type Occasion } from "@/lib/calendar-occasions";
import {
  addCalendarDays,
  calendarDate,
  getCalendarRecords,
  loadMemoryCalendar,
  updateMemoryCalendar,
  type Scope,
} from "@/lib/memory-calendar";
import {
  addSpecialDates,
  choices,
  duplicate,
  createDateRequest,
  parseDateReply,
  type Candidate,
  type InputRow,
  type Options,
  type SpecialDate,
} from "@/lib/special-dates";

type PanelProps = {
  scope: Scope;
  owner: string;
  selected: string;
  today: string;
  items: Occasion[];
  owners: { key: string; name: string; ownerId: string; ownerType: string }[];
  chooseOwner: (key: string) => void;
  close: () => void;
  openSettings: () => void;
};
type Prepared = {
  opts: Options;
  rows: InputRow[];
  content: string;
  estimate: number;
  output: number;
  model: string;
  apiId: string;
};
const tabs = [
  ["all", "全部"],
  ["first", "首次经历"],
  ["important", "重要经历"],
  ["date", "约会"],
  ["meet", "见面"],
  ["trip", "出行"],
];
export function OccasionPanel({
  scope,
  owner,
  selected,
  today,
  items,
  owners,
  chooseOwner,
  close,
  openSettings,
}: PanelProps) {
  const id = scope.characterId;
  const [account] = useState(() => loadChatScope().chatAccountId ?? null);
  const [page, go] = useState<"home" | "manual" | "local" | "ai" | "review">("home");
  const [message, notice] = useState(""),
    [busy, wait] = useState(false);
  const panel = useRef<HTMLElement>(null),
    abort = useRef<AbortController | null>(null);
  const [list, setList] = useState<Candidate[]>([]),
    [picks, pick] = useState<Candidate[]>([]);
  const [tab, filter] = useState("all"),
    [query, search] = useState(""),
    [limit, more] = useState(40);
  const [manual, edit] = useState<SpecialDate>({ kind: "纪念日", date: selected, title: "" });
  const [options, setOptions] = useState<Options>({
    kind: "全部",
    prompt: "",
    name: owner,
    today,
    invent: false,
  });
  const [from, start] = useState(addCalendarDays(today, -29)),
    [to, end] = useState(today);
  const [profile, includeProfile] = useState(true),
    [short, includeShort] = useState(true),
    [calendar, includeCalendar] = useState(true);
  const [output, budget] = useState("2048");
  const [prepared, prepare] = useState<Prepared>(),
    [raw, reply] = useState("");
  const sent = useRef(false);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [page]);
  useEffect(() => {
    more(40);
  }, [tab, query]);
  function assertScope() {
    if (
      (loadChatScope().chatAccountId ?? null) !== account ||
      (resolveChatAccountUserIdentity(account, id || undefined, "chat")?.id ?? null) !==
        (scope.identityId ?? null)
    )
      throw Error("账号或身份已改变，请关闭后重新打开。");
  }
  async function work(fn: (signal: AbortSignal) => Promise<void>) {
    if (abort.current) return;
    const ctl = new AbortController();
    abort.current = ctl;
    wait(true);
    notice("");
    try {
      assertScope();
      await fn(ctl.signal);
    } catch (e) {
      notice(
        ctl.signal.aborted
          ? "已停止，不会重试。已发送的请求仍可能计费。"
          : e instanceof Error
            ? e.message
            : "操作失败。",
      );
      panel.current?.scrollTo?.(0, 0);
    } finally {
      abort.current = null;
      wait(false);
    }
  }
  function home(text = "") {
    go("home");
    prepare(undefined);
    reply("");
    setList([]);
    pick([]);
    notice(text);
    filter("all");
    search("");
  }
  async function loadData(signal: AbortSignal, ai: boolean) {
    const state = loadMemoryCalendar(scope);
    const { loadNativeTimelineAsync } = await import("@/lib/short-term-assembler");
    const history = await loadNativeTimelineAsync(id, {
      appId: "chat",
      chatAccountId: account,
      timeAware: false,
      signal,
    });
    signal.throwIfAborted();
    assertScope();
    const entries = history.filter((e) => {
      if (e.sourceApp === "chat") return (e.chatAccountId ?? null) === account;
      if (e.sourceApp === "facing") return (e.facingIdentityId ?? null) === (scope.identityId ?? null);
      return (
        (e.sourceApp === "story" || e.sourceApp === "map") &&
        (!e.facingIdentityId || e.facingIdentityId === scope.identityId)
      );
    });
    const memories =
      ai && !calendar
        ? []
        : choices(getCalendarRecords(scope, state, entries)).filter((r) => r.date <= today);
    if (!ai) {
      setList(memories);
      go("local");
      return [];
    }
    const rows: InputRow[] = [];
    const hidden = new Set(state.hidden);
    if (short)
      for (const e of entries) {
        const date = calendarDate(e.timestamp);
        if (
          e.memoryScope === "shared" ||
          hidden.has(e.id) ||
          hidden.has("story:" + e.id) ||
          date < from ||
          date > to ||
          !e.content.trim()
        )
          continue;
        if (e.sourceApp === "chat" && e.sourceDetail !== "direct") continue;
        if (e.sourceApp === "story" && account && !e.facingIdentityId) continue;
        if (e.sourceApp === "map") continue;
        rows.push({ source: "短期记忆", date, text: e.content });
      }
    if (calendar)
      for (const m of memories) {
        if (m.date < from || m.date > to || m.tags?.every((t) => t === "chat")) continue;
        rows.push({
          source: "日历记忆",
          date: m.date,
          text: [...new Set([m.title, m.evidence])].filter(Boolean).join(" · "),
          memoryId: m.memoryId,
        });
      }
    return rows;
  }
  async function preview(signal: AbortSignal) {
    if ((short || calendar) && (!from || !to || from > to || to > today))
      throw Error("请核对起止日期，不能晚于今天。");
    if (!Number.isSafeInteger(+output) || +output < 1) throw Error("请填写有效的输出上限。");
    const character = loadCharacters().find((c) => c.id === id);
    if (!character) throw Error("找不到当前角色。");
    const api = await calendarApi(id);
    const rows = short || calendar ? await loadData(signal, true) : [];
    if (profile) {
      const text = [character.persona, character.personality].filter(Boolean).join("\n");
      if (text.trim()) rows.unshift({ source: "角色设定", date: "", text });
    }
    if (!rows.length) throw Error("没有符合范围的资料，未调用 API。");
    const opts = { ...options, invent: options.kind !== "纪念日" && options.invent };
    const req = createDateRequest(opts, rows);
    signal.throwIfAborted();
    sent.current = false;
    prepare({ ...req, rows, opts, output: +output, apiId: api.id, model: api.defaultModel });
    reply("");
    panel.current?.scrollTo?.(0, 0);
  }
  function parse(p: Prepared, text: string) {
    const result = parseDateReply(text, p.opts, p.rows);
    setList(result.items);
    pick([]);
    if (!result.items.length)
      throw Error("没有可核对的日期。已跳过 " + result.skipped + " 项。没有写入，不会自动重试。");
    notice("已调用 1 次。请核对日期与原文，跳过 " + result.skipped + " 项。");
    go("local");
  }
  async function generate(signal: AbortSignal, p: Prepared) {
    if (sent.current) return;
    const api = await calendarApi(id);
    if (api.id !== p.apiId || api.defaultModel !== p.model) throw Error("日历模型已变更，请重新预览。");
    const { simpleLLMCall } = await import("@/lib/api-helpers");
    signal.throwIfAborted();
    assertScope();
    if (
      !window.confirm(
        [
          owner + " · " + p.model,
          "预计输入约 " + p.estimate + " Token，输出上限 " + p.output + " Token。",
          "将发送下方预览的资料，调用 1 次日历 API，按服务商计费。截断或结果不可用也可能计费，不自动重试。继续吗？",
        ].join("\n"),
      )
    )
      return;
    sent.current = true;
    const result = await simpleLLMCall(api, [{ role: "user", content: p.content }], {
      signal,
      max_tokens: p.output,
      label: "日历生日与纪念日",
    });
    signal.throwIfAborted();
    assertScope();
    if (!result.content) throw Error((result.error || "未收到结果。") + " 未自动重试，可能已计费。");
    reply(result.content);
    try {
      parse(p, result.content);
    } catch (e) {
      if (result.wasTruncated) throw Error("模型回复已截断，可能已计费。可在下方修正后免费解析。");
      throw e;
    }
  }
  async function save(dates: SpecialDate[]) {
    const n = await addSpecialDates(scope, dates);
    if (n === 0) {
      notice("已添加过这些日期，未重复保存。");
      panel.current?.scrollTo?.(0, 0);
      return;
    }
    edit({ kind: "纪念日", date: selected, title: "" });
    home(
      "已添加 " +
        n +
        " 项" +
        (dates.length > n ? "，跳过重复 " + (dates.length - n) + " 项" : "") +
        "。新日期默认只显示。",
    );
  }
  const available = list.filter(
    (m) =>
      (tab === "all" ||
        (tab === "first" ? m.first : tab === "important" ? m.important : m.tags?.includes(tab))) &&
      [m.title, m.evidence, m.date].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const back = () => {
    if (page === "review") go("local");
    else if (page === "local" && prepared) {
      notice("");
      go("ai");
    } else home();
  };
  const locked = busy && page === "ai";
  return (
    <div
      className="modal-overlay calendar-edit-modal-overlay"
      onClick={() => {
        if (page === "home" && !busy) close();
      }}
    >
      <section
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="特别的日子"
        className="occasion-panel date-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          {page !== "home" && (
            <button disabled={busy} onClick={back}>
              返回
            </button>
          )}
          <b>
            {
              {
                home: "生日与纪念日",
                manual: "手动添加",
                local: prepared ? "生成结果" : "从日历记忆中选择",
                ai: "AI 生成",
                review: "确认要添加的日子",
              }[page]
            }
          </b>
          {page === "home" ? (
            <button onClick={close} disabled={busy}>
              完成
            </button>
          ) : (
            <small>{owner}</small>
          )}
        </header>
        {message && <p role="status">{message}</p>}
        {locked && <button onClick={() => abort.current?.abort()}>停止 · 已发送的请求仍可能计费</button>}
        <fieldset disabled={busy}>
          {page === "home" && (
            <>
              <label>
                添加到
                <select
                  aria-label="选择日历角色"
                  value={id ? "character:" + id : "user:me"}
                  onChange={(e) => chooseOwner(e.target.value)}
                >
                  {owners.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                      {o.ownerType === "user" ? " · 我的日历" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div className="special-modes">
                <button
                  onClick={() => {
                    go("manual");
                    notice("");
                  }}
                >
                  手动添加<small>填写日期和名称</small>
                </button>
                <button
                  disabled={!id}
                  onClick={() => void work((signal) => loadData(signal, false).then(() => {}))}
                >
                  从日历记忆中选择<small>本机筛选 · 可多选 · 免费</small>
                </button>
                <button
                  disabled={!id}
                  onClick={() => {
                    go("ai");
                    notice("");
                  }}
                >
                  AI 生成<small>自定义提示词 · 确认后可能计费</small>
                </button>
              </div>
              <small>
                {id
                  ? "添加后只在日历显示。需要角色感知或主动联系时，请单独设置。"
                  : "选择具体角色后可以读取记忆或用 AI 生成。我的日历中的日期对当前身份下的角色可见。"}
              </small>
              <button onClick={openSettings}>节日互动设置</button>
              {busy && <small>正在本机读取…</small>}
              {items.map((o) => (
                <div className="occasion-card" key={o.id}>
                  <strong>{o.title}</strong> · {o.kind}
                  <small>
                    {o.yearless ? o.date.slice(5) : o.date} · {countdown(o, today)}
                    {o.memory
                      ? " · 记忆卡片"
                      : o.memoryId
                        ? " · 来自日历记忆"
                        : o.proposed
                          ? " · AI 拟定"
                          : ""}
                  </small>
                  {o.note && <p>{o.note}</p>}
                  {o.kind !== "约定" && (
                    <button
                      onClick={() => {
                        if (!window.confirm("从日历移除「" + o.title + "」？原有记忆会保留。")) return;
                        void work(async () => {
                          if (o.memory)
                            await updateMemoryCalendar(scope, (s) => {
                              const r = s.records.find((r) => r.id === o.id);
                              if (r) r.anniversary = false;
                            });
                          else
                            await changeConfig((c) => {
                              const k = dateKey(scope);
                              c.dates[k] = (c.dates[k] ?? []).filter((v) => v.id !== o.id);
                            });
                          notice("已移除，原记忆保留。");
                        });
                      }}
                    >
                      {o.memory ? "取消纪念日标记" : "删除"}
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {page === "manual" && (
            <>
              <DateEditor item={manual} edit={edit} />
              <button className="date-primary" onClick={() => void work(() => save([manual]))}>
                添加
              </button>
            </>
          )}
          {page === "ai" &&
            (!prepared ? (
              <>
                <label>
                  生成类型
                  <select
                    value={options.kind}
                    onChange={(e) => setOptions({ ...options, kind: e.target.value as Options["kind"] })}
                  >
                    {["全部", "生日", "纪念日"].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </label>
                <b>参考资料</b>
                <label>
                  <input type="checkbox" checked={profile} onChange={() => includeProfile(!profile)} />
                  角色设定
                </label>
                <label>
                  <input type="checkbox" checked={short} onChange={() => includeShort(!short)} />
                  短期记忆（私聊、剧情、面对面）
                </label>
                <label>
                  <input type="checkbox" checked={calendar} onChange={() => includeCalendar(!calendar)} />
                  日历记忆
                </label>
                {(short || calendar) && (
                  <>
                    <div className="date-tags">
                      {[30, 90].map((n) => (
                        <button
                          key={n}
                          onClick={() => {
                            start(addCalendarDays(today, 1 - n));
                            end(today);
                          }}
                        >
                          近 {n} 天
                        </button>
                      ))}
                    </div>
                    <label>
                      起始日期
                      <input type="date" value={from} max={to} onChange={(e) => start(e.target.value)} />
                    </label>
                    <label>
                      截止日期
                      <input type="date" value={to} max={today} onChange={(e) => end(e.target.value)} />
                    </label>
                  </>
                )}
                <label>
                  自定义提示词
                  <textarea
                    rows={3}
                    placeholder="例如，找出初次约会和确定关系的日期，保留地点。"
                    value={options.prompt}
                    onChange={(e) => setOptions({ ...options, prompt: e.target.value })}
                  />
                </label>
                {options.kind !== "纪念日" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={options.invent}
                      onChange={() => setOptions({ ...options, invent: !options.invent })}
                    />
                    找不到生日时允许 AI 拟定月日
                  </label>
                )}
                <label>
                  输出上限（Token）
                  <input type="number" min={1} value={output} onChange={(e) => budget(e.target.value)} />
                </label>
                <button className="date-primary" onClick={() => void work(preview)}>
                  本地预览用量 · 不调用 API
                </button>
              </>
            ) : (
              <>
                <b>
                  {prepared.model} · {prepared.rows.length} 条资料
                </b>
                <p>
                  预计输入约 {prepared.estimate.toLocaleString()} Token，输出上限{" "}
                  {prepared.output.toLocaleString()} Token。估算可能有偏差。
                </p>
                <details>
                  <summary>查看将发送的完整内容</summary>
                  <pre>{prepared.content}</pre>
                </details>
                <small>
                  仅调用一次日历
                  API，不拆批、不续写、不重试。请先核对发送范围和模型限额。返回结果需要你确认后才会写入。
                </small>
                {!sent.current && (
                  <button
                    className="date-primary"
                    onClick={() => void work((signal) => generate(signal, prepared))}
                  >
                    确认生成 · 可能计费
                  </button>
                )}
                {raw && (
                  <>
                    <label>
                      回复副本
                      <textarea rows={6} value={raw} onChange={(e) => reply(e.target.value)} />
                    </label>
                    <button onClick={() => void work(async () => parse(prepared, raw))}>
                      本地重新解析 · 免费
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    prepare(undefined);
                    reply("");
                    notice("");
                  }}
                >
                  调整范围和提示词
                </button>
              </>
            ))}
          {page === "local" && (
            <>
              <input
                type="search"
                placeholder="搜索名称、摘要或日期"
                aria-label="搜索经历"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {!prepared && (
                <>
                  <div className="date-tags">
                    {tabs.map(([k, n]) => (
                      <button key={k} aria-pressed={tab === k} onClick={() => filter(k)}>
                        {n}
                      </button>
                    ))}
                  </div>
                  <small>「首次」包含手动标记和各标签下最早的记录。仅把勾选的经历加入日历。</small>
                </>
              )}
              {!available.length && <p>当前范围没有匹配的经历。</p>}
              {available.slice(0, limit).map((m) => {
                const added = duplicate(items, m),
                  checked = picks.some((x) => x.key === m.key);
                return (
                  <div className="occasion-card" key={m.key}>
                    <label>
                      <input
                        type="checkbox"
                        disabled={added}
                        checked={checked || added}
                        onChange={() => pick(checked ? picks.filter((s) => s.key !== m.key) : [...picks, m])}
                      />
                      {m.title} {added && "· 已添加"}
                    </label>
                    <small>
                      {m.yearless ? m.date.slice(5) : m.date} · {m.kind}
                      {m.first ? " · 首次" : ""}
                      {m.important ? " · 重要" : ""}
                      {m.proposed ? " · AI 拟定" : ""}
                    </small>
                    {m.evidence && (
                      <details>
                        <summary>{prepared ? "核对依据" : "查看摘要"}</summary>
                        <p>{m.evidence}</p>
                      </details>
                    )}
                  </div>
                );
              })}
              {available.length > limit && <button onClick={() => more(limit + 40)}>显示更多</button>}
              <button
                className="date-primary fixed-next"
                disabled={!picks.length}
                onClick={() => {
                  notice("");
                  go("review");
                }}
              >
                下一步 · 已选 {picks.length} 项
              </button>
            </>
          )}
          {page === "review" && (
            <>
              {picks.map((m) => (
                <div className="occasion-card" key={m.key}>
                  {m.proposed && <b>AI 拟定</b>}
                  <DateEditor
                    item={m}
                    edit={(x) => pick(picks.map((p) => (p.key === m.key ? { ...p, ...x } : p)))}
                  />
                </div>
              ))}
              <small>
                保存为独立日历条目，不会修改原记忆。开启对应日期的感知或主动互动后，回忆摘要可随当次请求提供给角色，会增加少量输入
                Token。
              </small>
              <button className="date-primary" onClick={() => void work(() => save(picks))}>
                添加到日历 · {picks.length} 项
              </button>
            </>
          )}
        </fieldset>
      </section>
    </div>
  );
}
export function DateEditor({
  item: m,
  edit,
  onlyDate = false,
}: {
  item: SpecialDate;
  edit: (v: SpecialDate) => void;
  onlyDate?: boolean;
}) {
  return (
    <>
      {!onlyDate && (
        <label>
          类型
          <select
            value={m.kind}
            onChange={(e) =>
              edit({
                ...m,
                kind: e.target.value as SpecialDate["kind"],
                date: m.yearless ? "" : m.date,
                yearless: false,
                proposed: false,
              })
            }
          >
            <option>纪念日</option>
            <option>生日</option>
          </select>
        </label>
      )}
      <label>
        名称
        <input
          value={m.title}
          maxLength={60}
          placeholder={m.kind === "生日" ? "谁的生日" : "纪念日名称"}
          onChange={(e) => edit({ ...m, title: e.target.value })}
        />
      </label>
      {m.yearless ? (
        <label>
          月日（不推算年龄）
          <input
            value={m.date.slice(5)}
            placeholder="MM-DD"
            onChange={(e) => edit({ ...m, date: "2000-" + e.target.value })}
          />
        </label>
      ) : (
        <label>
          日期
          <input type="date" value={m.date} onChange={(e) => edit({ ...m, date: e.target.value })} />
        </label>
      )}
      {m.kind === "生日" && (
        <label>
          <input
            type="checkbox"
            checked={!!m.yearless}
            onChange={() =>
              edit({ ...m, yearless: !m.yearless, date: m.yearless ? "" : "2000-" + m.date.slice(5) })
            }
          />
          只记录月日
        </label>
      )}
      <label>
        回忆摘要（选填）
        <textarea
          rows={2}
          maxLength={120}
          value={m.note ?? ""}
          placeholder="那天一起去了哪里，做了什么？"
          onChange={(e) => edit({ ...m, note: e.target.value })}
        />
      </label>
    </>
  );
}
async function calendarApi(id: string) {
  const { loadApiConfigs, loadBindingConfig, resolveBinding } = await import("@/lib/settings-storage");
  const slot = resolveBinding(loadBindingConfig(), id, "calendar");
  const api = loadApiConfigs().find((a) => a.id === slot.apiConfigId);
  if (!api) throw Error("请先为该角色绑定日历 API。未发起请求。");
  return api;
}
