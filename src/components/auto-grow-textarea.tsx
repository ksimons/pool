"use client";

import { useLayoutEffect, useRef } from "react";

type Props = Omit<React.ComponentProps<"textarea">, "value" | "rows"> & {
  value: string;
  /** Tallest the field gets before it scrolls. */
  maxRows?: number;
  /** For one-line values such as titles: line breaks (typed or pasted) become spaces. */
  singleLine?: boolean;
};

/**
 * A text field that starts one line tall, wraps long text and grows with it up to `maxRows`,
 * then scrolls. Enter submits the surrounding form; Shift+Enter adds a line break.
 */
export function AutoGrowTextarea({
  value,
  maxRows = 5,
  singleLine = false,
  onChange,
  onKeyDown,
  className = "",
  ...props
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const cs = getComputedStyle(el);
      const px = (v: string) => parseFloat(v) || 0;
      const border = px(cs.borderTopWidth) + px(cs.borderBottomWidth);
      const padding = px(cs.paddingTop) + px(cs.paddingBottom);
      const max = (px(cs.lineHeight) || 20) * maxRows + padding + border;
      el.style.height = "auto";
      const wanted = el.scrollHeight + border;
      el.style.height = `${Math.min(wanted, max)}px`;
      el.style.overflowY = wanted > max ? "auto" : "hidden";
    };
    fit();
    // Text re-wraps when the field's width changes (e.g. the window is resized).
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, maxRows]);

  return (
    <textarea
      {...props}
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => {
        if (singleLine) e.target.value = e.target.value.replace(/\s*[\r\n]+\s*/g, " ");
        onChange?.(e);
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.key !== "Enter" || e.nativeEvent.isComposing) return;
        if (e.shiftKey && !singleLine) return;
        e.preventDefault();
        e.currentTarget.form?.requestSubmit();
      }}
      className={`block resize-none ${className}`}
    />
  );
}
