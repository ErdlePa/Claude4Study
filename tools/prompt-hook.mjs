#!/usr/bin/env node
// Claude Code hook (UserPromptSubmit, see .claude/settings.json): adds the whiteboard's
// short state to every message, so Claude knows the mode, the view and what is on the
// board without asking first. Prints nothing when the app is not running, and never
// fails, so it can never block a message.
import { call } from "./client.mjs";

// The app's own chat attaches the board state itself (only when it changed), so skip it here.
if (process.env.CLAUDE4STUDY_CHAT) process.exit(0);

try {
  const timer = setTimeout(() => process.exit(0), 2500);
  const s = await call("GET", "/state?brief=1");
  clearTimeout(timer);
  const b = s.board ?? {};
  const out = {
    mode: s.mode,
    whiteboard: s.whiteboard?.name,
    view: b.view,
    free_spot_600x400: b.free_spot_600x400,
    item_count: b.item_count,
    items_in_view: b.items_in_view,
  };
  console.log(`Claude4Study whiteboard is open (state from the hook, no need to call board_state first): ${JSON.stringify(out)}`);
} catch {
  // app not running or not reachable: say nothing
}
process.exit(0);
