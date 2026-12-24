import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ effects: [] as (() => unknown)[], setters: [] as unknown[] }));
vi.mock("react", () => ({
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => [initial, (value: unknown) => state.setters.push(value)],
  useEffect: (effect: () => unknown) => state.effects.push(effect),
}));
import { useChatScroll } from "../src/hooks/use-chat-scroll";
function setup() {
  const chat = useChatScroll([]);
  const el = { scrollTop: 600, scrollHeight: 1000, clientHeight: 400, children: [] };
  chat.scrollRef.current = el as HTMLDivElement;
  return { chat, el, update: () => state.effects.forEach((effect) => effect()) };
}
beforeEach(() => {
  state.effects = []; state.setters = [];
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { callback(); return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
describe("reading chat history during builds", () => {
  it("follows new output while reading the latest message", () => {
    const { el, update } = setup(); update(); expect(el.scrollTop).toBe(1000);
  });
  it("stops a pending follow as soon as a finger touches the transcript", () => {
    const { chat, el, update } = setup(); chat.scrollHandlers.onTouchStart(); update();
    expect(el.scrollTop).toBe(600); expect(state.setters).toContain(true);
  });
  it("keeps earlier messages in place after a swipe ends and output arrives", () => {
    const { chat, el, update } = setup(); chat.scrollHandlers.onTouchStart(); el.scrollTop = 400;
    chat.scrollHandlers.onScroll(); chat.scrollHandlers.onTouchEnd(); el.scrollHeight = 1300; update();
    expect(el.scrollTop).toBe(400);
  });
  it("pauses on the first upward wheel movement even near the bottom", () => {
    const { chat, el, update } = setup();
    chat.scrollHandlers.onWheel({ deltaY: -1 } as React.WheelEvent<HTMLElement>); update(); expect(el.scrollTop).toBe(600);
  });
  it("the latest button restores following", () => {
    const { chat, el, update } = setup(); chat.scrollHandlers.onTouchStart(); el.scrollTop = 100;
    chat.scrollHandlers.onTouchEnd(); chat.jumpToLatest(); el.scrollHeight = 1300; update();
    expect(el.scrollTop).toBe(1300); expect(state.setters.at(-1)).toBe(false);
  });
  it("an explicit latest tap wins over leftover swipe momentum", () => {
    const { chat, el } = setup(); chat.jumpToLatest(); el.scrollTop = 400;
    chat.scrollHandlers.onScroll(); expect(el.scrollTop).toBe(1000);
  });
  it("upward keyboard navigation pauses following", () => {
    const { chat, el, update } = setup();
    chat.scrollHandlers.onKeyDown({ key: "PageUp" } as React.KeyboardEvent<HTMLElement>);
    el.scrollTop = 200; update(); expect(el.scrollTop).toBe(200);
  });

  it("returning from work details keeps the saved reading position during new output", () => {
    const { chat, el, update } = setup(); chat.restoreScroll(250);
    el.scrollHeight = 1300; update(); chat.scrollHandlers.onScroll();
    expect(el.scrollTop).toBe(250);
  });

});
