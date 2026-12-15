"use client";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ChatMessage } from "@/lib/chat-storage";
import type { Suggestion } from "./calendar/chat-date-card";
import { anniversaryIntent } from "@/lib/anniversary-intent";
const ChatDateCard = lazy(() => import("./calendar/chat-date-card"));

export function OccasionScheduler() {
  const [suggestion, show] = useState<Suggestion>();
  useEffect(() => {
    let disposed = false;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void import("@/lib/occasion-interaction")
          .then((m) => (disposed ? undefined : m.tickOccasions()))
          .catch((e) => console.warn("节日互动未完成", e));
    }, 60000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    // Only an explicit user request arms a short-lived local listener. No model call or polling.
    let pending: { id: string; session: string; until: number } | undefined,
      timer: number | undefined,
      version = 0;
    function reset() {
      pending = undefined;
      version++;
      window.clearTimeout(timer);
    }
    function onMessage(e: Event) {
      const m = (e as CustomEvent<{ message: ChatMessage }>).detail?.message;
      if (!m || !m.content || document.visibilityState !== "visible") return;
      if (m.role === "user") {
        reset();
        if (!m.isRetracted && anniversaryIntent(m.content))
          pending = { id: m.id, session: m.sessionId, until: Date.now() + 300000 };
        return;
      }
      if (!pending || pending.session !== m.sessionId || m.role !== "assistant" || Date.now() > pending.until)
        return;
      const current = pending,
        revision = ++version;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void import("./calendar/chat-date-card")
          .then(({ suggestDate }) => {
            if (version !== revision) return;
            const card = suggestDate(current.session, current.id);
            if (card) {
              reset();
              show(card);
            }
          })
          .catch(() => {
            /* No calendar write if the dialogue cannot be verified. */
          });
      }, 900);
    }
    window.addEventListener("chat-message-pushed", onMessage);
    return () => {
      reset();
      window.removeEventListener("chat-message-pushed", onMessage);
    };
  }, []);
  return suggestion ? (
    <Suspense fallback={null}>
      <ChatDateCard suggestion={suggestion} close={() => show(undefined)} />
    </Suspense>
  ) : null;
}
