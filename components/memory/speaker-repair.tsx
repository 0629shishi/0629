"use client";
import { useMemo, useState } from "react";
import { loadChatScope, resolveChatAccountUserIdentity } from "@/lib/chat-scope-storage";
import { corrections, speakerGroups, saveSpeakers, undoSpeakers, type SpeakerGroup } from "@/lib/memory-speaker";
import type { NativeTimelineEntry } from "@/lib/short-term-assembler";

export function SpeakerRepair({
  characterId,
  current,
  changed,
  disabled,
}: {
  characterId: string;
  current: NativeTimelineEntry[];
  changed: () => void;
  disabled: boolean;
}) {
  const [start, from] = useState(""),
    [end, until] = useState(""),
    [name, setName] = useState(""),
    [selected, pick] = useState<SpeakerGroup>(),
    [replacement, setReplacement] = useState<string>(),
    [notice, show] = useState(""),
    [working, wait] = useState(false);
  const main = resolveChatAccountUserIdentity(null, characterId, "chat")?.name || "";
  const groups = useMemo(() => speakerGroups(current, start, end), [current, start, end]);
  const labels = [...new Set(groups.map((g) => g.from))];
  const old = labels.includes(name) ? name : labels.length === 1 && labels[0] !== main ? labels[0] : "";
  const existing = useMemo(() => {
    try {
      return corrections(characterId);
    } catch {
      return null;
    }
  }, [characterId, current]);
  async function run(task: () => Promise<void>) {
    if (working || disabled) return;
    wait(true);
    try {
      await task();
      changed();
    } catch (e) {
      show(e instanceof Error ? e.message : "修正失败，请重试");
    } finally {
      wait(false);
    }
  }
  const g = selected && groups.includes(selected) && selected.from === old ? selected : undefined;
  const target = (replacement ?? main).trim();
  const same = target === g?.from.trim();
  const showTime = (time: string) => new Date(time).toLocaleString();
  const stamp = (group: SpeakerGroup) =>
    showTime(group.entries[0].timestamp) + " 至 " + showTime(group.entries.at(-1)!.timestamp);
  return (
    <fieldset className="speaker-repair" disabled={working || disabled}>
      <p>
        只修正这个角色的短期记忆和读取这些记忆时的称呼。聊天原文、正文里的同名词、账号归属和已有摘要都不改。可撤销，不调用
        API。
      </p>
      {!existing ? (
        <p>无法读取已有修正，请稍后再试。</p>
      ) : loadChatScope().chatAccountId ? (
        <p>请切回主号再操作。</p>
      ) : (
        <>
          <p>从这段记忆里选出原称呼和会话，再填写想用的新昵称。使用中的小号不参与。</p>
          <div className="speaker-period">
            <label>
              开始日期
              <input type="date" value={start} onChange={(e) => from(e.target.value)} />
            </label>
            <label>
              结束日期
              <input type="date" value={end} onChange={(e) => until(e.target.value)} />
            </label>
          </div>
          {end && start > end ? (
            <p>结束日期应晚于或等于开始日期。</p>
          ) : labels.length ? (
            <label>
              原称呼
              <select
                value={old}
                onChange={(e) => {
                  setName(e.target.value);
                  pick(undefined);
                }}
              >
                <option value="">选择旧昵称</option>
                {labels.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
          ) : (
            <p>这段时间没有找到可修正的称呼。</p>
          )}
          {groups
            .filter((item) => item.from === old)
            .map((item) => (
              <label key={JSON.stringify([item.account, item.session])}>
                <input type="radio" name="speaker-session" checked={item === g} onChange={() => {
                  pick(item);
                  setReplacement(undefined);
                }} />
                {item.kind} · {item.entries.length} 条<small>{stamp(item)}</small>
              </label>
            ))}
          {g && (
            <>
              <label>
                修正为
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="输入新昵称"
                  value={replacement ?? main}
                  onChange={(e) => setReplacement(e.target.value)}
                />
              </label>
              <small>{main ? "默认填入当前主号名称，可自行修改。" : ""}只对所选记忆生效，不会更改账号昵称。</small>
              {main && replacement !== undefined && replacement !== main && (
                <button type="button" onClick={() => setReplacement(undefined)}>使用主号名称</button>
              )}
              {!target ? <small>请填写新昵称。</small> : same ? (
                <small>新昵称与原称呼相同，请修改后再保存。</small>
              ) : (
                <strong>{g.from} → {target}</strong>
              )}
              {g.account && (
                <p>这段会话有旧账号标记。仅在确认它属于主号时修正。不会合并账号，也不会把这段聊天转入主号日历。</p>
              )}
              <div className="speaker-sample">
                {g.entries.slice(0, 3).map((e) => (
                  <p key={e.id}>{e.content.slice(0, 100)}</p>
                ))}
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-action"
                disabled={!target || same}
                onClick={() => {
                  if (
                    !window.confirm(
                      [
                        g.kind,
                        stamp(g),
                        "将所选的 " +
                          g.entries.length +
                          " 条短期记忆里的「" +
                          g.from +
                          "」修正为「" +
                          target +
                          "」？",
                        "不改写聊天和记忆原文，可撤销。",
                      ].join("\n"),
                    )
                  )
                    return;
                  void run(async () => {
                    if (
                      loadChatScope().chatAccountId ||
                      (resolveChatAccountUserIdentity(null, characterId, "chat")?.name || "") !== main
                    )
                      throw Error("账号或主号名称已变，请重新打开");
                    await saveSpeakers(characterId, g, target);
                  });
                }}
              >
                修正这 {g.entries.length} 条称呼
              </button>
            </>
          )}
          {existing.length > 0 && (
            <>
              <b>已修正</b>
              {existing.map((r) => (
                <div key={r.id}>
                  {r.from} → {r.to} · {r.ids.length} 条<small>{new Date(r.at).toLocaleString()}</small>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("撤销这批称呼修正，恢复原显示？"))
                        void run(() => undoSpeakers(characterId, r.id));
                    }}
                  >
                    撤销修正
                  </button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
    </fieldset>
  );
}
