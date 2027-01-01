import { APP_ORIGIN } from "./app-origin";

// Notifications always return to the owner's public app, even from Preview.
export const NOTIFICATION_ORIGIN = APP_ORIGIN;

export function chatNotificationUrl(chatId: string): string {
  return `${NOTIFICATION_ORIGIN}/chats/${encodeURIComponent(chatId)}`;
}

export function openChatNotification(chatId: string): void {
  window.open(chatNotificationUrl(chatId), "_blank", "noopener,noreferrer");
}

export function notifyChatCompletion(chatId: string, body: string): void {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const notification = new Notification("Code Haven", {
      body,
      tag: `chat:${chatId}`,
      data: { url: chatNotificationUrl(chatId) },
    });
    notification.onclick = () => {
      openChatNotification(chatId);
      notification.close();
    };
  } catch { /* Unsupported notifications must not interrupt chat refresh. */ }
}