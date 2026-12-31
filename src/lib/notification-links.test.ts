import { afterEach, describe, expect, it, vi } from "vitest";
import { chatNotificationUrl, notifyChatCompletion, openChatNotification } from "./notification-links";

afterEach(() => vi.unstubAllGlobals());

describe("notification destinations", () => {
  it("keeps the chat destination on the new domain", () => {
    expect(chatNotificationUrl("chat-123")).toBe("https://autonomouswizardsystem.tech/chats/chat-123");
  });

  it("cannot replace the domain through a chat identifier", () => {
    const url = new URL(chatNotificationUrl("//old.example/chat?x=1#reply"));
    expect(url.origin).toBe("https://autonomouswizardsystem.tech");
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
  });

  it("opens in-app alerts on the new domain rather than the current preview", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open, location: { origin: "http://localhost:8080" } });
    openChatNotification("chat-123");
    expect(open).toHaveBeenCalledWith("https://autonomouswizardsystem.tech/chats/chat-123", "_blank", "noopener,noreferrer");
  });

  it.each(["Finished ✅", "Stopped — see why below"])("links the system notification for %s", (body) => {
    const open = vi.fn();
    const close = vi.fn();
    const notification = { onclick: null as null | (() => void), close };
    const create = vi.fn(function () { return notification; });
    Object.assign(create, { permission: "granted" });
    vi.stubGlobal("window", { open });
    vi.stubGlobal("Notification", create);
    notifyChatCompletion("chat-123", body);
    expect(create).toHaveBeenCalledWith("Code Haven", {
      body, tag: "chat:chat-123", data: { url: "https://autonomouswizardsystem.tech/chats/chat-123" },
    });
    expect(notification.onclick).toBeTypeOf("function");
    notification.onclick?.();
    expect(open).toHaveBeenCalledWith("https://autonomouswizardsystem.tech/chats/chat-123", "_blank", "noopener,noreferrer");
    expect(close).toHaveBeenCalledOnce();
  });

  it("does not ask for permission or interrupt work when notifications are unavailable", () => {
    vi.stubGlobal("Notification", undefined);
    expect(() => notifyChatCompletion("chat-123", "Finished ✅")).not.toThrow();
    const create = vi.fn();
    Object.assign(create, { permission: "denied" });
    vi.stubGlobal("Notification", create);
    notifyChatCompletion("chat-123", "Finished ✅");
    expect(create).not.toHaveBeenCalled();
  });
});