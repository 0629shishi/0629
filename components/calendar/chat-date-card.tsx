"use client";
import { useEffect, useRef, useState } from "react";
import { getActiveChatSessionId, loadChatSessions, loadChatMessages } from "@/lib/chat-storage";
import { resolveChatAccountUserIdentity, sessionMatchesChatScope } from "@/lib/chat-scope-storage";
import { loadCharacters } from "@/lib/character-storage";
import { chatDateDraft } from "@/lib/anniversary-intent";
import { addSpecialDates, type SpecialDate } from "@/lib/special-dates";
import { calendarDate, type Scope } from "@/lib/memory-calendar";
import { DateEditor } from "./special-date-panel";

export type Suggestion = {
  scope: Scope;
  sessionId: string;
  requestId: string;
  account?: string;
  date: SpecialDate;
  name: string;
  answer: string;
};
export function suggestDate(sessionId: string, requestId: string) {
  if (document.visibilityState !== "visible" || getActiveChatSessionId() !== sessionId) return;
  const session = loadChatSessions().find((s) => s.id === sessionId);
  if (!session || session.isGroup || session.isBlacklisted || !sessionMatchesChatScope(session)) return;
  const msgs = loadChatMessages(sessionId, 24).filter(
    (m) =>
      !m.isRetracted &&
      m.status !== "rejected" &&
      m.status !== "failed" &&
      (m.role === "user" || m.role === "assistant") &&
      (!m.mediaType || m.mediaType === "quote" || m.mediaType === "audio"),
  );
  const position = msgs.findIndex((m) => m.id === requestId && m.role === "user");
  if (position < 0 || msgs.slice(position + 1).some((m) => m.role === "user")) return;
  const request = msgs[position],
    answer = msgs
      .slice(position + 1)
      .map((m) => m.content)
      .join(" ");
  const date = chatDateDraft(request.content, answer, calendarDate(request.createdAt));
  if (!date) return;
  const characterId = session.contactId;
  const identityId = resolveChatAccountUserIdentity(session.chatAccountId, characterId, "chat")?.id ?? null;
  const name = loadCharacters().find((c) => c.id === characterId)?.name;
  if (!name) return;
  return {
    scope: { characterId, identityId },
    sessionId,
    requestId,
    account: session.chatAccountId,
    name,
    date,
    answer,
  } satisfies Suggestion;
}

export default function ChatDateCard({
  suggestion: s,
  close,
}: {
  suggestion: Suggestion;
  close: () => void;
}) {
  const [item, edit] = useState(s.date),
    [msg, status] = useState(""),
    [saving, wait] = useState(false),
    [saved, done] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal?.();
    return () => d.close?.();
  }, []);
  async function save() {
    if (saving || saved) return;
    const current = suggestDate(s.sessionId, s.requestId);
    if (
      !current ||
      current.account !== s.account ||
      current.scope.identityId !== s.scope.identityId ||
      current.scope.characterId !== s.scope.characterId
    ) {
      status("原对话或账号有变化，未保存。");
      return;
    }
    wait(true);
    try {
      const n = await addSpecialDates(s.scope, [item]);
      status(n ? "已加入" + s.name + "的日历，每年同日显示。" : "这一天已经添加过了。");
      done(true);
    } catch (e) {
      status(e instanceof Error ? e.message : "保存未完成，请重试。");
    } finally {
      wait(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="occasion-panel date-panel chat-date"
      aria-label="确认纪念日"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <header>
        <b>{s.name} · 一起记住这一天</b>
        <button type="button" disabled={saving} onClick={close}>
          {saved ? "完成" : "暂不添加"}
        </button>
      </header>
      {!saved && (
        <>
          <p>{s.answer.slice(0, 120)}</p>
          <small>
            {s.date.date ? "请核对对话中的日期。" : "对话中没有唯一确定的完整日期，请补充。"}
            确认后才写入，不调用 API。
          </small>
          <DateEditor item={item} edit={edit} onlyDate />
          <button
            type="button"
            disabled={saving || !item.title.trim() || !item.date}
            className="date-primary"
            onClick={() => void save()}
          >
            确认加入日历
          </button>
        </>
      )}
      {msg && <p role="status">{msg}</p>}
      <small>需要角色每年感知或主动联系时，可以到日历里的「节日互动设置 → 纪念日」单独勾选。</small>
    </dialog>
  );
}
