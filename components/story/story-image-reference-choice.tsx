"use client";

import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import "@/styles/story-image-tools.css";

const OPTIONS = [
  { value: "text", label: "纯文字生图" },
  { value: "depicted", label: "按出镜角色" },
] as const;

export function StoryImageReferenceChoice({ value = "text", onChange, disabled }: {
  value?: "text" | "depicted";
  onChange: (value: "text" | "depicted") => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="story-image-reference" onKeyDown={event => {
    if (open && event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }}>
    <button ref={trigger} className="story-image-reference-trigger" type="button" disabled={disabled}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <span>人物参考方式</span>
      <span>{OPTIONS.find(option => option.value === value)?.label}<ChevronDown size={15}/></span>
    </button>
    <div id={id} className="story-image-reference-options" role="group" aria-label="人物参考方式选项" hidden={!open}>
      {OPTIONS.map(option => <button key={option.value} type="button" aria-pressed={value === option.value}
        disabled={disabled} onClick={() => { onChange(option.value); close(); }}>
        <span aria-hidden="true">{value === option.value ? "✓" : ""}</span>{option.label}
      </button>)}
    </div>
  </div>;
}
