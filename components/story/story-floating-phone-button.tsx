"use client";

import { useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import { loadFloatingPhonePosition, saveFloatingPhonePosition } from "@/lib/floating-phone-settings";

function relativePosition(x: number, y: number, bounds: DOMRect, button: DOMRect) {
  return {
    x: Math.max(0, Math.min(1, x / Math.max(1, bounds.width - button.width))),
    y: Math.max(0, Math.min(1, y / Math.max(1, bounds.height - button.height))),
  };
}

export function StoryFloatingPhoneButton({ hostRef, children, onOpen }: {
  hostRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  onOpen: () => void;
}) {
  const [position, setPosition] = useState(loadFloatingPhonePosition);
  const drag = useRef<{
    id: number; clientX: number; clientY: number; bounds: DOMRect; button: DOMRect;
    next?: NonNullable<typeof position>;
  } | null>(null);
  const consumedClick = useRef(false);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !hostRef.current) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    consumedClick.current = false;
    drag.current = {
      id: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      bounds: hostRef.current.getBoundingClientRect(),
      button: event.currentTarget.getBoundingClientRect(),
    };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - active.clientX;
    const dy = event.clientY - active.clientY;
    if (!active.next && Math.hypot(dx, dy) < 6) return;
    active.next = relativePosition(active.button.left - active.bounds.left + dx,
      active.button.top - active.bounds.top + dy, active.bounds, active.button);
    consumedClick.current = true;
    setPosition(active.next);
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    event.stopPropagation();
    drag.current = null;
    if (active.next) saveFloatingPhonePosition(active.next);
  }

  const x = (position?.x ?? 0) * 100;
  const y = (position?.y ?? 0) * 100;
  return <button className="story-floating-phone-ball" type="button" aria-label="打开悬浮小手机"
    title="轻点打开，按住或用方向键移动"
    style={position ? { left: `${x}%`, top: `${y}%`, right: "auto", bottom: "auto", transform: `translate(-${x}%, -${y}%)` } : undefined}
    onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
    onTouchStart={event => event.stopPropagation()} onTouchMove={event => event.stopPropagation()} onTouchEnd={event => event.stopPropagation()}
    onMouseDown={event => event.stopPropagation()} onMouseMove={event => event.stopPropagation()} onMouseUp={event => event.stopPropagation()}
    onClick={event => {
      event.stopPropagation();
      if (!consumedClick.current || event.detail === 0) onOpen();
      consumedClick.current = false;
    }}
    onKeyDown={event => {
      const delta = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] }[event.key];
      const bounds = hostRef.current?.getBoundingClientRect();
      if (!delta || !bounds) return;
      event.preventDefault();
      event.stopPropagation();
      const button = event.currentTarget.getBoundingClientRect();
      const next = relativePosition(button.left - bounds.left + delta[0], button.top - bounds.top + delta[1], bounds, button);
      setPosition(next);
      saveFloatingPhonePosition(next);
    }}>{children}</button>;
}
