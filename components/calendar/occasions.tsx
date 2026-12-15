"use client";
import { useMemo, useState } from "react";
import {
  changeConfig,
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
  const warning =
    target +
    "开启主动互动后，前台会使用日历 API。每个角色、身份与聊天账号组合每天最多判断 1 次，选择沉默也可能计费。";
  function save(next?: Policy, confirmCost = false) {
    if (confirmCost && !window.confirm(warning + "继续吗？")) return;
    setError("");
    void changeConfig((c) => {
      if (next) c.policies[id] = next;
      else delete c.policies[id];
    }).catch(() => setError("设置保存失败"));
  }
  function update(key: string, change: HolidayRule) {
    save({ ...p, rules: { ...p.rules, [key]: { ...p.rules?.[key], ...change } } }, !!change.active && p.active);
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
        {inherit && <small>当前使用全局设置，取消跟随即可为 {owner} 单独调整。</small>}
        {id !== "global" && (
          <label>
            <input
              type="checkbox"
              checked={inherit}
              onChange={() => save(inherit ? p : undefined, !inherit && policy("global").active)}
            />{" "}
            跟随全局
          </label>
        )}
        <fieldset disabled={inherit}>
          <small>
            日历显示只影响日期标签。感知会在原私聊中附上当天信息，可能增加输入
            Token。主动互动允许角色在你没有发消息时联系你。
          </small>
          <label>
            <input type="checkbox" checked={p.aware} onChange={() => save({ ...p, aware: !p.aware })} />{" "}
            私聊感知节日
          </label>
          <small>{warning}静音、拉黑时不触发。</small>
          <label>
            <input
              type="checkbox"
              checked={p.active}
              onChange={() => save({ ...p, active: !p.active, individual: p.individual ?? !p.active }, !p.active)}
            />{" "}
            允许主动互动
          </label>
          <small>
            {p.active && !p.individual ? "沿用旧设置，默认允许全部节日。" : "请在下方勾选允许主动互动的日期。"}
            总开关关闭时，对应的单项设置不生效。
          </small>
          {p.active && !p.individual && (
            <button onClick={() => save({ ...p, individual: true })}>改为仅允许逐项勾选的日期</button>
          )}
          <b>通用互动时段</b>
          {times()}
          <div>
            {(Object.keys(permissions) as Action[]).map((a) => (
              <label key={a}>
                <input
                  type="checkbox"
                  checked={p.allow.includes(a)}
                  onChange={() =>
                    save({ ...p, allow: p.allow.includes(a) ? p.allow.filter((x) => x !== a) : [...p.allow, a] })
                  }
                />{" "}
                {permissions[a]}
              </label>
            ))}
          </div>
          {!p.allow.length && <small>未选互动方式，不发起判断。</small>}
          <b>{year} 年 · 逐项设置</b>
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
                              disabled={field !== "visible" && !p[field]}
                              onChange={() => update(key, { [field]: !r[field] })}
                            />{" "}
                            {{ visible: "显示", aware: "感知", active: "主动" }[field]}
                          </label>
                        ))}
                      </div>
                      {r.active && p.active && (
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
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
