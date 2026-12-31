import { useEffect, useRef, useState } from "react";

/** Follow output only until the reader starts scrolling into history. */
export function useChatScroll(content: unknown, view?: unknown) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const touching = useRef(false);
  const lastTop = useRef(0);
  const [showJumpDown, setShowJumpDown] = useState(false);
  const pause = () => { following.current = false; setShowJumpDown(true); };
  const jumpToLatest = () => {
    following.current = true;
    setShowJumpDown(false);
    const el = scrollRef.current;
    if (el) { el.scrollTop = el.scrollHeight; lastTop.current = el.scrollTop; }
  };
  const restoreScroll = (top: number) => {
    const el = scrollRef.current;
    if (!el || !Number.isFinite(top)) return;
    following.current = false;
    el.scrollTop = top;
    lastTop.current = el.scrollTop;
    setShowJumpDown(el.scrollHeight - el.scrollTop - el.clientHeight >= 8);
  };
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Check again inside the frame: a swipe may have started since rendering.
        if (following.current && !touching.current) jumpToLatest();
      });
    };
    follow();
    const el = scrollRef.current;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    if (el) {
      observer?.observe(el);
      for (const child of el.children) observer?.observe(child);
    }
    // Cards that appear later (a build's live steps) must be followed too.
    const added = typeof MutationObserver === "undefined" ? null : new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) if (node instanceof Element) observer?.observe(node);
      follow();
    });
    if (el) added?.observe(el, { childList: true });
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); added?.disconnect(); };
  }, [content, view]);
  const scrollHandlers = {
    onTouchStart: () => { touching.current = true; pause(); },
    onTouchEnd: () => {
      touching.current = false;
      const el = scrollRef.current;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 8) jumpToLatest();
    },
    onTouchCancel: () => { touching.current = false; },
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => { if (event.pointerType === "mouse") pause(); },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) pause();
    },
    onWheel: (event: React.WheelEvent<HTMLElement>) => { if (event.deltaY < 0) pause(); },
    onScroll: () => {
      const el = scrollRef.current;
      if (!el) return;
      // An explicit latest tap wins over the tail of an earlier swipe.
      if (following.current && !touching.current && el.scrollTop < lastTop.current) {
        jumpToLatest();
        return;
      }
      if (!touching.current && el.scrollHeight - el.scrollTop - el.clientHeight < 8) {
        following.current = true;
        setShowJumpDown(false);
      }
      lastTop.current = el.scrollTop;
    },
  };
  return { scrollRef, scrollHandlers, showJumpDown, jumpToLatest, restoreScroll };
}
