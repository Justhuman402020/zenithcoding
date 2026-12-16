# Match the supplied Lovable chat height

## Goal
Make Code Haven’s message area taller, matching the proportions of the supplied Lovable working-chat screenshot—not the public Lovable homepage. Keep the bottom message box comfortable to type in rather than making it shorter again.

## Reference and confirmed current layout
- The supplied image is 772 × 768 pixels. Its top controls occupy roughly 70 pixels, the bottom message box roughly 114 pixels, and the message region roughly 584 pixels: about 76% of the visible height.
- Code Haven currently uses a full-screen `100dvh` workspace, but has a separate header and a 40-pixel Project views row above the messages.
- The message input is currently 60 pixels tall, with a separate toolbar inside the bottom box. Build settings and attachment tools already open through menus.
- Preserve the existing rule that swiping into history stops incoming progress from pulling the reader down.

## Changes after approval
1. **Give messages the recovered top space.** On phone and short-screen layouts, combine project navigation into one compact top bar. Move the separate Project views row into an accessible view picker, preserving Chat, Preview, Code, Assets, History, Brain, and existing project actions. Keep the desktop navigation unless measurements show it also needs adjustment.
2. **Match the reference proportions.** Use the supplied image as the measured comparison at 772 × 768. Aim for approximately 76% of the visible height for messages at that size. On other screen sizes, let messages fill all remaining space beneath the top bar and above the bottom box; do not force a percentage that clips controls.
3. **Keep a usable bottom box.** Retain the full-width two-line input, plus button, Build choices, microphone and send/stop controls. Target roughly 110–120 pixels for the ordinary bottom area at the reference size, without hiding necessary controls. Attachments and notices may use extra space only while present.
4. **Handle phone height changes.** Check browser bars, safe-area space and the keyboard so the bottom box stays visible and the messages remain independently scrollable. Correct the visible-height handling only if these checks show a problem.
5. **Verify before calling it finished.** Compare screenshots at the reference size, 390 × 844, 320 × 740, the current 690 × 625 preview and 1280 × 1800. Check a long conversation, incoming progress, swipe into history, Jump to latest, typing, view switching and open menus. Run the existing eight scrolling tests and check the latest build result.

## Technical scope
- Presentation changes in the project chat layout and its layout styles only; retain the shared scrolling behavior and all build/model selections.
- Measure the real rendered header, message region and bottom box with browser element bounds, not just a recreated layout or a percentage assertion.
- No changes to account access, provider calls, stored keys, approval rules or background work. No paid AI calls during verification.
- If the test account cannot enter the private workspace, report that limitation explicitly. A separate layout check will not be presented as verification of the owner’s real screen.

## Acceptance
- At the supplied reference dimensions, Code Haven has approximately the same message-area height as the reference, with one compact top bar and a comfortable bottom box.
- All existing project views and message controls remain reachable.
- Building does not pull the reader away from earlier messages.
- No clipped bottom controls or horizontal overflow at the checked sizes.
- Physical iPhone Safari remains a final device check if it cannot be exercised here.
