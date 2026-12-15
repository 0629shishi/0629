"use client";
import { useMemo, useState } from "react";
import { loadCharacters } from "@/lib/character-storage";
import {
  changeConfig,
  builtInPreset,
  copyPreset,
  applyPresetTo,
  editRule,
  rawPolicy,
  needsReview,
  type HolidayPreset,
  config,
  countdown,
  dateKey,
  festivalList,
  ruleFor,
  specialKey,
  type HolidayRule,
  type Policy,
  permissions,
  policy,
  type Action,
  type Occasion,
} from "@/lib/calendar-occasions";
import { updateMemoryCalendar, type Scope } from "@/lib/memory-calendar";

export function OccasionPanel({
  scope,
  owner,
  selected,
  today,
  items,
  close,
}: {
  scope: Scope;
  owner: string;
  selected: string;
  today: string;
  items: Occasion[];
  close: () => void;
}) {
  const k = dateKey(scope);
  const [kind, setKind] = useState<"生日" | "纪念日">("纪念日"),
    [date, setDate] = useState(selected),
    [title, setTitle] = useState("");
  const [error, setError] = useState(""),
    [remove, setRemove] = useState("");
  function save(update: Parameters<typeof changeConfig>[0]) {
    setError("");
    void changeConfig(update).catch(() => setError("保存失败，请检查设备空间后重试"));
  }
  return (
    <div className="modal-overlay calendar-edit-modal-overlay" onClick={close}>
      <section
        role="dialog"
        aria-label="特别的日子"
        className="occasion-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <b>{owner} · 特别的日子</b>
          <button onClick={close}>完成</button>
        </header>
        {items.map((o) => (
          <div className="occasion-card" key={o.id}>
            <strong>{o.title}</strong> · {o.kind}
            <small>
              {o.date} · {countdown(o, today)}
              {o.memory ? " · 记忆卡片" : ""}
            </small>
            {o.kind !== "约定" && (
              <button
                onClick={() => {
                  if (remove !== o.id) return setRemove(o.id);
                  if (o.memory)
                    void updateMemoryCalendar(scope, (state) => {
                      const card = state.records.find((r) => r.id === o.id);
                      if (card) card.anniversary = false;
                    }).catch(() => setError("取消标记失败"));
                  else
                    save((c) => {
                      c.dates[k] = c.dates[k].filter((x) => x.id !== o.id);
                    });
                }}
              >
                {remove === o.id ? "确认取消" : o.memory ? "取消纪念日标记" : "删除"}
              </button>
            )}
          </div>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim() || !date) return;
            const item = { id: crypto.randomUUID(), date, title: title.trim(), kind };
            if (scope.characterId && kind === "纪念日") {
              void updateMemoryCalendar(scope, (s) => {
                s.records.push({
                  ...item,
                  anniversary: true,
                  tags: ["event"],
                  source: "manual",
                  status: "record",
                });
              })
                .then(() => setTitle(""))
                .catch(() => setError("记忆卡片保存失败"));
            } else {
              save((c) => {
                (c.dates[k] ??= []).push(item);
              });
              setTitle("");
            }
          }}
        >
          <select aria-label="类型" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option>纪念日</option>
            <option>生日</option>
          </select>
          <input
            required
            type="date"
            aria-label="起始日期"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <input
            required
            value={title}
            maxLength={60}
            placeholder={kind === "生日" ? "谁的生日" : "纪念日名称"}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button>添加</button>
        </form>
        <small>
          {scope.characterId
            ? "纪念日同步到当前身份与角色的记忆卡片。"
            : "这里的生日和纪念日对当前身份的所有角色可见。"}
        </small>
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}

export function HolidaySettings({
  scope,
  owner,
  year,
  items,
  close,
}: {
  scope: Scope;
  owner: string;
  year: number;
  items: Occasion[];
  close: () => void;
}) {
  const id = scope.characterId || "global",
    p = policy(id),
    inherit = id !== "global" && !config().policies[id];
  const target = id === "global" ? "所有跟随全局设置的角色" : owner;
  const [error, setError] = useState("");
  const list = useMemo(() => festivalList(year), [year]);
  const dates = [
    ...list,
    ...items
      .filter((o) => o.kind !== "约定")
      .map((o) => ({ key: specialKey(o), name: o.title, date: o.date, group: o.kind })),
  ];
  const presets = [builtInPreset(false), builtInPreset(true), ...config().presets];
  const [presetId, choose] = useState("builtin-friend");
  const template = presets.find((t) => t.id === presetId) ?? presets[0];
  const builtIn = template.id.startsWith("builtin-");
  const [editing, edit] = useState<"new" | "rename">();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const activeNames = (policy: Policy) => [
    ...new Set(dates.filter((d) => ruleFor(policy, d.key).active).map((d) => d.name)),
  ];
  const [batch, selectBatch] = useState<string[] | null>(null);
  const [search, searchFor] = useState("");
  const [applying, setApplying] = useState(false);
  const batchCharacters = useMemo(
    () => (batch === null ? [] : loadCharacters().filter((c) => c.id && c.id !== "global")),
    [batch === null],
  );
  const matching = batchCharacters.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()));
  async function applyMany() {
    if (!batch?.length || applying) return;
    const characters = batchCharacters.filter((c) => batch.includes(c.id));
    const changes = characters.map((c) => {
      const before = policy(c.id);
      const after = applyPresetTo(before, template);
      // Preserve the recipient's personal anniversaries and birthdays.
      after.rules = Object.fromEntries([
        ...Object.entries(after.rules ?? {}).filter(([k]) => !k.startsWith("special:")),
        ...Object.entries(before.rules ?? {}).filter(([k]) => k.startsWith("special:")),
      ]);
      return { id: c.id, name: c.name, after };
    });
    const enabled = changes.filter((x) => x.after.active);
    const snapshot = config().policies;
    const notice = [
      "将「" + template.name + "」应用到 " + changes.length + " 个角色？",
      changes.map((c) => c.name).join("、"),
      "所选角色将单独设置，不再跟随全局。替换节日、时段、互动方式和沉默选项。两个总开关与个人日期勾选保持原状。",
      changes.some((c) => c.after.aware) ? awarenessNote : "",
      enabled.length
        ? "主动已开启的角色有 " +
          enabled.map((c) => c.name).join("、") +
          "。预设主动日期为 " +
          (templateDates.join("、") || "无") +
          "。" +
          trigger +
          cost +
          limit
        : "不会开启主动互动。",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!window.confirm(notice)) return;
    setApplying(true);
    setError("");
    try {
      await changeConfig((c) => {
        for (const key of ["global", ...batch])
          if (JSON.stringify(c.policies[key]) !== JSON.stringify(snapshot[key]))
            throw Error("设置已改变，请重新确认。");
        for (const item of changes) c.policies[item.id] = item.after;
      });
      selectBatch(null);
      setMessage("已将「" + template.name + "」应用到 " + changes.length + " 个角色。");
    } catch {
      setError("未能保存，请重新核对设置后再试。");
    } finally {
      setApplying(false);
    }
  }
  const templateDates = activeNames(template.settings);
  const trigger = "仅在允许主动互动的日期和时段内，且小手机在前台时，才可能单独调用日历 API 判断是否联系你。";
  const cost =
    "即使当天没私聊，系统也可能发起这次请求。若模型选择沉默，你不会收到消息，但判断用到的输入和输出 Token 仍可能计费。";
  const limit =
    "同一角色、用户身份和聊天账号组合当天最多判断 1 次。多个节日重合也不重复判断，不同角色分别计算。";
  const awarenessNote =
    "私聊时会附上当天勾选「感知」的节日信息，增加输入 Token。没有私聊请求，感知本身不产生消耗。";
  function persist(update: Parameters<typeof changeConfig>[0], note = "") {
    setError("");
    setMessage("");
    void changeConfig(update)
      .then(() => setMessage(note))
      .catch(() => setError("保存失败，请检查设备空间后重试"));
  }
  function save(next?: Policy, confirmCost = false, reason = "") {
    const effective = next ?? policy("global");
    if (confirmCost || reason) {
      const names = activeNames(effective);
      const info = [
        reason,
        target + " · " + (effective.active ? "主动互动已开启或将开启" : "主动互动关闭"),
        effective.aware ? awarenessNote : "",
        effective.active
          ? "仅在勾选「主动」的日子判断。" +
            (names.length ? "本年已选 " + names.join("、") : "当前没有勾选任何日期。")
          : "",
        effective.active ? trigger + " " + cost + " " + limit : "",
        "确认继续吗？",
      ];
      if (!window.confirm(info.filter(Boolean).join("\n\n"))) return;
    }
    persist(
      (c) => {
        if (next) c.policies[id] = next;
        else delete c.policies[id];
      },
      reason ? "设置已保存。" : "",
    );
  }
  function toggleAware() {
    if (p.aware && p.active && !window.confirm("关闭私聊感知也会关闭主动互动。已选日期保留，继续吗？"))
      return;
    save({ ...p, aware: !p.aware, active: false });
  }
  function update(key: string, change: HolidayRule) {
    const r = ruleFor(p, key);
    if (
      change.aware === false &&
      r.active &&
      !window.confirm("关闭这个日期的感知，也会取消该日期的主动互动。继续吗？")
    )
      return;
    save(
      editRule(p, key, change),
      !!change.active && p.active,
      change.active && p.active ? "此日期将同时开启私聊感知。" : "",
    );
  }
  function saveNamed() {
    const title = name.trim();
    if (!title) return;
    if (presets.some((t) => t.name === title && (editing === "new" || t.id !== template.id))) {
      setError("预设名称已存在。");
      return;
    }
    const item: HolidayPreset =
      editing === "new"
        ? { id: crypto.randomUUID(), name: title, settings: copyPreset(p) }
        : { ...template, name: title };
    persist(
      (c) => {
        c.presets = [...c.presets.filter((t) => t.id !== item.id), item];
      },
      "已保存预设「" + title + "」。",
    );
    choose(item.id);
    edit(undefined);
  }
  function times(key?: string) {
    const rule = key ? ruleFor(p, key) : p;
    const from = rule.from ?? "09:00",
      to = rule.to ?? "22:00";
    return (
      <div className="holiday-times">
        <input
          aria-label="开始时间"
          type="time"
          value={from}
          onChange={(e) => {
            const from = e.target.value;
            if (from) key ? update(key, { from, to }) : save({ ...p, from });
          }}
        />
        至
        <input
          aria-label="结束时间"
          type="time"
          value={to}
          onChange={(e) => {
            const to = e.target.value;
            if (to) key ? update(key, { from, to }) : save({ ...p, to });
          }}
        />
        {from >= to && <small>结束时间须更晚，否则此时段不触发。</small>}
      </div>
    );
  }
  if (batch !== null)
    return (
      <div
        className="modal-overlay calendar-edit-modal-overlay"
        onClick={() => !applying && selectBatch(null)}
      >
        <section
          className="occasion-panel holiday-settings holiday-batch"
          role="dialog"
          aria-label="批量应用节日预设"
          onClick={(e) => e.stopPropagation()}
        >
          <header>
            <b>应用「{template.name}」</b>
            <button type="button" disabled={applying} onClick={() => selectBatch(null)}>
              返回
            </button>
          </header>
          <small>所选角色将不再跟随全局。保留各自的感知和主动总开关，生日和纪念日勾选不变。</small>
          <input
            type="search"
            value={search}
            aria-label="搜索角色"
            placeholder="搜索角色"
            onChange={(e) => searchFor(e.target.value)}
          />
          <div className="batch-bar">
            <button
              type="button"
              onClick={() => selectBatch([...new Set([...batch, ...matching.map((c) => c.id)])])}
            >
              {search.trim() ? "全选搜索结果" : "全选"}
            </button>
            <button type="button" onClick={() => selectBatch([])}>
              取消全选
            </button>
            <span>已选 {batch.length} 人</span>
          </div>
          <div className="batch-list">
            {!matching.length && <small>没有找到角色</small>}
            {matching.map((c) => (
              <label key={c.id}>
                <input
                  type="checkbox"
                  checked={batch.includes(c.id)}
                  onChange={() =>
                    selectBatch(batch.includes(c.id) ? batch.filter((b) => b !== c.id) : [...batch, c.id])
                  }
                />
                {c.name}
                <small>{policy(c.id).active ? "主动已开" : "主动关闭"}</small>
              </label>
            ))}
          </div>
          {error && <small role="alert">{error}</small>}
          <button
            className="batch-apply"
            type="button"
            disabled={applying || !batch.length}
            onClick={() => void applyMany()}
          >
            应用到所选 {batch.length} 人
          </button>
        </section>
      </div>
    );
  return (
    <div className="modal-overlay calendar-edit-modal-overlay" onClick={close}>
      <section
        role="dialog"
        aria-label="节日互动设置"
        className="occasion-panel holiday-settings"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <b>{id === "global" ? "全局" : owner} · 节日互动设置</b>
          <button onClick={close}>完成</button>
        </header>
        <div className="holiday-presets">
          <b>节日互动预设</b>
          <select
            aria-label="选择节日预设"
            value={template.id}
            onChange={(e) => {
              choose(e.target.value);
              edit(undefined);
              setMessage("");
              setError("");
            }}
          >
            {presets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.id.startsWith("builtin-") ? " · 内置" : ""}
              </option>
            ))}
          </select>
          <small>
            预选主动 {templateDates.length} 天 ·{" "}
            {template.settings.allow.map((k) => permissions[k]).join("、") || "不互动"} ·{" "}
            {template.settings.allowSilence === false ? "要求互动" : "允许沉默"}
          </small>
          <details>
            <summary>查看预设日期</summary>
            <small>主动并感知　{templateDates.join("、") || "无"}</small>
            <small>
              仅感知　
              {dates
                .filter((d) => {
                  const r = ruleFor(template.settings, d.key);
                  return r.aware && !r.active;
                })
                .map((d) => d.name)
                .join("、") || "无"}
            </small>
            <small>
              通用时段　{template.settings.from ?? "09:00"}–{template.settings.to ?? "22:00"}
            </small>
          </details>
          <div className="preset-buttons">
            <button
              type="button"
              onClick={() =>
                save(
                  applyPresetTo(p, template),
                  true,
                  "将「" +
                    template.name +
                    "」应用到" +
                    target +
                    "，替换日期选择、时段、沉默和互动方式。两个总开关保持原状。" +
                    (inherit ? "应用后该角色单独设置，不再跟随全局。" : ""),
                )
              }
            >
              应用到{id === "global" ? "全局" : owner}
            </button>
            <button
              type="button"
              onClick={() => {
                searchFor("");
                setError("");
                edit(undefined);
                selectBatch([]);
              }}
            >
              多选角色
            </button>
            <button
              type="button"
              onClick={() => {
                edit("new");
                setName("");
              }}
            >
              ＋ 保存当前为预设
            </button>
          </div>
          {!builtIn && (
            <div className="preset-buttons">
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("用当前页面设置更新「" + template.name + "」？已经应用的角色不受影响。"))
                    persist((c) => {
                      c.presets = c.presets.map((t) =>
                        t.id === template.id ? { ...t, settings: copyPreset(p) } : t,
                      );
                    }, "预设已更新。");
                }}
              >
                用当前设置更新
              </button>
              <button
                type="button"
                onClick={() => {
                  edit("rename");
                  setName(template.name);
                }}
              >
                重命名
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("删除预设「" + template.name + "」？已应用的角色不会改变。")) {
                    persist((c) => {
                      c.presets = c.presets.filter((t) => t.id !== template.id);
                    }, "预设已删除。");
                    edit(undefined);
                    choose("builtin-friend");
                  }
                }}
              >
                删除
              </button>
            </div>
          )}
          {editing && (
            <div className="preset-buttons">
              <input
                aria-label="预设名称"
                placeholder="预设名称"
                maxLength={24}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="button" disabled={!name.trim()} onClick={saveNamed}>
                保存
              </button>
              <button type="button" onClick={() => edit(undefined)}>
                取消
              </button>
            </div>
          )}
          <small>应用后可以单独调整。预设不会开启总开关，也不会复制其他角色的生日和纪念日内容。</small>
          {message && <small role="status">{message}</small>}
          {error && <small role="alert">{error}</small>}
        </div>
        {needsReview(rawPolicy(id)) && (
          <small>
            旧设置允许全部日期，或曾单独开启主动互动。已暂停主动判断，并取消与感知冲突的主动勾选。请核对日期后再开启。
          </small>
        )}
        {inherit && <small>当前使用全局设置，取消跟随即可为 {owner} 单独调整。</small>}
        {id !== "global" && (
          <label>
            <input
              type="checkbox"
              checked={inherit}
              onChange={() =>
                save(inherit ? p : undefined, !inherit && (policy("global").active || policy("global").aware))
              }
            />{" "}
            跟随全局
          </label>
        )}
        <fieldset disabled={inherit}>
          <small>小手机在本地核对日期，不会每天调用 API 查询节日。</small>
          <label>
            <input
              type="checkbox"
              aria-describedby="holiday-awareness-help"
              checked={p.aware}
              onChange={toggleAware}
            />{" "}
            私聊感知节日
          </label>
          <small id="holiday-awareness-help">
            {awarenessNote}感知不会单独调用日历 API。角色可以根据聊天内容自然提起节日。
          </small>
          <label>
            <input
              type="checkbox"
              aria-describedby="holiday-active-cost holiday-active-help"
              checked={p.active}
              onChange={() =>
                save(
                  { ...p, active: !p.active, aware: !p.active || p.aware, individual: true },
                  !p.active,
                  !p.active && !p.aware ? "开启主动互动会同时开启私聊感知。" : "",
                )
              }
            />{" "}
            允许主动互动
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.allowSilence !== false}
              onChange={() => save({ ...p, allowSilence: p.allowSilence === false })}
            />{" "}
            允许角色选择沉默
          </label>
          <aside id="holiday-active-cost">
            <strong>没收到消息，也可能计费</strong>
            <p>{trigger}</p>
            <p>{cost}</p>
          </aside>
          <small id="holiday-active-help">
            {limit}静音、拉黑时不触发。{id === "global" && "适用于所有跟随全局的角色。"}
          </small>
          <dl className="holiday-options">
            <dt>仅感知</dt>
            <dd>聊天时角色知道今天的节日，可自然提起。额外请求 0 次。</dd>
            <dt>主动 · 可沉默</dt>
            <dd>角色自行决定是否联系你，也可以不发消息。最多判断 1 次。</dd>
            <dt>主动 · 不沉默</dt>
            <dd>要求角色选择一种互动方式并生成内容。仍只判断 1 次，若返回无效或请求失败，不会付费重试。</dd>
          </dl>
          <b>当前预选主动 {activeNames(p).length} 个日期</b>
          <small>
            {activeNames(p).join("、") || "未选择日期，不会触发判断。"}
            {!p.active && " 主动总开关已关闭，勾选仅保存偏好。"}
          </small>
          <b>通用互动时段</b>
          {times()}
          <div>
            {(Object.keys(permissions) as Action[]).map((a) => (
              <label key={a}>
                <input
                  type="checkbox"
                  checked={p.allow.includes(a)}
                  onChange={() =>
                    save({
                      ...p,
                      allow: p.allow.includes(a) ? p.allow.filter((x) => x !== a) : [...p.allow, a],
                    })
                  }
                />{" "}
                {permissions[a]}
              </label>
            ))}
          </div>
          {!p.allow.length && <small>未选互动方式，不发起判断。</small>}
          <b>{year} 年 · 逐项设置</b>
          <dl className="holiday-options">
            <dt>显示</dt>
            <dd>在日历上标出这一天。免费，隐藏也不会关闭感知或主动互动。</dd>
            <dt>感知</dt>
            <dd>私聊时让角色知道今天是什么日子，不单独发起请求。</dd>
            <dt>主动</dt>
            <dd>允许角色主动联系你。即使没聊天，也可能单独调用日历 API 并计费。</dd>
          </dl>
          <small>
            勾选主动会一并勾选感知，取消主动则保留感知。关闭感知需同时取消主动。下方选择仅在对应总开关开启后生效。
          </small>
          {["传统节日", "二十四节气", "中外节日", "特殊日期", "生日", "纪念日"].map((group) => (
            <details key={group}>
              <summary>{group}</summary>
              {!dates.some((d) => d.group === group) && <small>可在「＋ 生日／纪念日」中添加。</small>}
              {dates
                .filter((d) => d.group === group)
                .map(({ key, name, date }) => {
                  const r = ruleFor(p, key),
                    custom = !!p.rules?.[key]?.from;
                  return (
                    <article key={key + date}>
                      <strong>
                        {name} · {date.slice(5)}
                      </strong>
                      <div>
                        {(["visible", "aware", "active"] as const).map((field) => (
                          <label key={field}>
                            <input
                              type="checkbox"
                              checked={r[field]}
                              onChange={() => update(key, { [field]: !r[field] })}
                            />{" "}
                            {{ visible: "显示", aware: "感知", active: "主动" }[field]}
                          </label>
                        ))}
                      </div>
                      {r.active && (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              checked={custom}
                              onChange={() =>
                                update(
                                  key,
                                  custom ? { from: undefined, to: undefined } : { from: r.from, to: r.to },
                                )
                              }
                            />{" "}
                            单独时段
                          </label>
                          {custom && times(key)}
                        </>
                      )}
                    </article>
                  );
                })}
            </details>
          ))}
        </fieldset>
      </section>
    </div>
  );
}
