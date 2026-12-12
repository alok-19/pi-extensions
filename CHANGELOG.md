# Changelog

## 0.3.2 - 2026-12-12

- image-chips: chips are numbered 1, 2, 3 in the order they appear in the draft, the same as the transcript. Before, deleted chips and history browsing pushed the numbers up, e.g. `[img 6]` for the first screenshot.
- image-chips: undo brings back the earlier numbering with the right images, because the number-to-path table is saved with the editor's undo state.
- image-chips: Ctrl+W then Ctrl+Y brings back the same image. Cut text keeps the real path.

## 0.3.1 - 2026-12-12

- image-chips: several screenshots pasted in a row were sent as one glued string of paths, so the agent had to guess where each path ended. A path pasted right after a chip now gets a space before it, and chips that touch are sent with a space between their paths.

## 0.3.0 - 2026-12-12

- image-chips: chips are numbered from 1 in each message, matching the transcript.
- image-chips: a chip uses a no-break space, so `[img 1]` typed or copied from the transcript is never expanded to a path.
- image-chips: history keeps the real path, so the same prompt sent twice is stored once.
- image-chips: warns when it replaces another extension's editor.
- CI runs against the locked and the latest Pi, and weekly.

## 0.2.0 - 2026-12-12

- image-chips: `!bash` commands and extension `/commands` now get the real path instead of `[img 1]`.
- image-chips: a chip is one unit for every cursor move and delete (word moves, Ctrl+W, Alt+D, up/down, jump-to-char). Before, some of them cut into a chip and the path was lost or swapped for another screenshot.
- image-chips: undo after deleting a chip brings back only the chip.
- image-chips: a second image pasted right after a chip now becomes a chip too.
- image-chips: typed `[img N]` text is only expanded when it matches a chip pasted in the same editor. The `input` hook that rewrote `[img N]` in every message is gone.
- image-chips: if a Pi update removes the editor internals it needs, it turns off with a warning instead of breaking the editor.
- Added a typecheck, tests against Pi's real editor, and CI.

## 0.1.0 - 2026-12-12

- image-chips: pasted Rex and Pi clipboard screenshots show as `[img 1]` instead of a temp path. The real path is restored when the message is sent.
