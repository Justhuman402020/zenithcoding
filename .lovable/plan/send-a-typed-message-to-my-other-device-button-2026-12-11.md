# Send a typed message to my other device (👤 button)

## What you'll see
- A small 👤 button appears in the chat box only once you've typed something. Empty box = no button.
- Tap 👤: the message is saved as a "handed-over draft" for that project chat. It stays in your box on this device too.
- On any other device you're signed in on (PC, phone), open the same project chat: the draft drops into the chat box automatically, with a small note "Draft from your other device". Then you just tap Send there.
- If your PC already has that chat open, the draft arrives within a few seconds, without refreshing.
- Pictures you attached travel with it.
- Once it's sent from any device, the draft is cleared everywhere, so it never sends twice.
- Tapping 👤 again replaces the old draft with the new text. A small ✕ on the note throws the draft away.
- If the other box already has text in it, nothing is overwritten: the note shows "Use draft from other device" and you choose.
- Only you can see your drafts.

## Technical details
- New table `chat_drafts` (user_id, project_id, content, attachments jsonb, from_device, updated_at), one row per user+project, owner-only access rules, live updates turned on.
- Server functions: `saveDraft`, `getDraft`, `clearDraft` (owner-checked middleware).
- Composer in `src/routes/_authenticated/p.$projectId.tsx`: 👤 button shown when the input is non-empty; on load and on live update, fill the empty box or show the "Use draft" note; clear the draft after a successful send.
- Device id kept in browser storage only to skip echoing a draft back to the device that sent it.
- Small test for "fill only if empty, otherwise offer" and "cleared after send".
- Free: uses the existing database, no paid calls.
