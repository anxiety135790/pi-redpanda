# Pill API

Starline renders the pills other extensions publish through `ctx.ui.setStatus(key, text)`.
This bridge is the other half of that: the owning extension says what a click on its pill
means, and Starline opens the bubble and positions it on the pill the footer drew. A
`pi-balance` pill can show its 5h/7d numbers, a `pi-subagents` pill can list its runs, and
neither has to render or place anything.

The handshake is a global symbol rather than an import: an extension cannot depend on a
package Starline may be loaded twice from, and load order is not guaranteed. The published
types other extensions compile against are in [`types/pill-api.d.ts`](../types/pill-api.d.ts);
the implementation is `src/starline/pill-api.ts` and the popover is
`src/starline/pill-bubble.ts`.

## The handshake

- Symbol: `Symbol.for("pi-starline.pill-api.v1")`, holding an object with `version: 1`,
  `register(key, action)` and `showBubble(ctx, content, pill?)`.
- Starline publishes it when the extension loads, before any `session_start` runs, so a
  bridge registered in `session_start` always finds the object of the Starline that is
  actually running. A later load (including `/reload`) replaces the object; the newest
  Starline wins. An incompatible future change ships under a new symbol.
- When Starline is not loaded the symbol is absent; check for it and do nothing.

## Registering an action

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.on("session_start", () => {
    const api = globalThis[Symbol.for("pi-starline.pill-api.v1")];
    if (!api) return; // Starline is not loaded in this session.

    api.register("pi-balance", ({ ctx, pill }) => {
      api.showBubble(
        ctx,
        {
          title: "Balance",
          body: [
            "5h: 42%",
            { text: "7d: 12%", current: true, onSelect: () => { /* open your dashboard */ } },
          ],
          hint: "enter opens · esc closes",
        },
        pill,
      );
    });
  });
}
```

- Register from a `session_start` handler: it runs after every extension in the process has
  been loaded, and `/reload` re-runs it, so registering there is also what keeps the bridge
  alive across a reload.
- `register(key, action)` returns a disposer. A second registration for the same key
  replaces the first, which is what a reloaded owner wants; the disposer only removes its
  own action, so a stale handle cannot take a newer bridge down with it.
- The key is the `ctx.ui.setStatus()` key, matched exactly on the click path. The keyboard
  path (`/starline <key>`) lowercases its argument, so register lower-case keys if that
  path should reach the action.
- Keys Starline owns (its built-in segments such as `queue`) win over a bridge, so a status
  cannot hijack a built-in pill. Everything else is looked up in the bridge first and then
  in a configured command; see "Settings and fallbacks" below.

## Actions

An action runs with `{ ctx, pill, via }`:

- `ctx` — the command/session context of the call that dispatched it. Use it for
  `ui.custom`, `ui.notify` and overlays rather than a context cached at registration time.
- `pill` — the anchor Starline recorded for the pill that was clicked (inclusive and
  exclusive columns in terminal cells, the pill's SGR colors, and the terminal width).
  It is absent when the keyboard path runs while the pill is off screen or the session has
  no UI; pass it straight through to `showBubble`, and the bubble falls back to the
  terminal width.
- `via` — `"click"` or `"command"`.

Actions may be async; a rejected action is swallowed so it cannot take down the render loop
that dispatched the click.

## Bubbles

`showBubble(ctx, content, pill?)` returns a handle with `refresh()`, `close()`, `isOpen()`
and `onClose(callback)`.

- `content` is `{ title?, body, hint? }`. A body row is either plain text or
  `{ text, current?, onSelect? }`; `current` marks the row the selection starts on, and
  `onSelect` runs when that row is chosen (the bubble closes first).
- A row with `onSelect` is chosen with ↑/↓ then Enter, or by clicking it; Esc closes the
  bubble. Hovering selects a row, and its callback runs on click. `hint` is a dim row under
  the body.
- `content` may also be a function. It is re-read on every `refresh()`, which is how live
  data stays current: the selection follows the `current` mark until the user moves it, and
  the overlay widens when the new content needs more room.
- One bubble at a time: opening a second one swaps the popover instead of stacking.
- Without a UI (`ctx.hasUI === false`) the call returns a closed no-op handle, so the same
  code path works in print/JSON mode; `onClose` fires immediately on a closed handle.

## Settings and fallbacks

- Third-party statuses that are currently set are listed in `/starline` under the
  **Extension segments** tab, each with a `placement` and a `colorMode` row; Starline
  stores those in `starline.json` (`extensionStatuses`).
- `extensionStatuses.commands[key]` in `starline.json` can name a Pi command to run when
  the pill is clicked. It is a default, not a rule: a registered bridge overrides it, and a
  bridge that unregisters hands the click back to the configured command (or leaves the
  pill a plain label when neither exists).
- `/starline <key>` runs the same action from the keyboard and points the bubble at the
  pill Starline last drew, which is best effort while the layout measures at several
  widths. The click path always uses the exact span that was hit.
