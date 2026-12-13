# pi-extensions

Pi extensions I actually use, in one package.

Install:

```sh
pi install git:github.com/alok-19/pi-extensions
```

After a change here, run the checks under Develop, bump `version` in `package.json`, add a `CHANGELOG.md` entry, push, then `pi update git:github.com/alok-19/pi-extensions` and `/reload`. Pi only shows a package's changelog when `version` goes up.

## Extensions

| Name | What it does |
| --- | --- |
| image-chips | A pasted `rex-clipboard` or `pi-clipboard` screenshot shows as a cyan `[Image #1]`. The chip moves and deletes as one unit. Sending, `!bash`, `/commands`, history and the external editor all get the real path. |
| notify | macOS banner and sound when a run finishes or fails, or when Pi waits on a dialog or question tool. Silent while you are looking at that Pi's Rex pane. |

Chips are numbered from 1 in each message, the same as in the transcript. A chip uses a no-break space, so `[Image #1]` you type or copy from the transcript stays plain text.

image-chips replaces Pi's editor, so it warns if another extension had already replaced it. It reaches into private parts of Pi's editor; if a Pi update removes them, it turns itself off with a warning and Pi's normal editor is used. CI also runs the tests against the latest Pi every week.

Two places still show the full temp path, because Pi draws them and gives extensions no hook: the dim `Steering:` / `Follow-up:` line for a message queued while Pi is busy, and the `$ command` line of a `!bash` command. The path is right in both; only the display differs.

## notify

Adapted from [d3vv3/pi-notify](https://github.com/d3vv3/pi-notify) (MIT, see `extensions/notify/NOTICE`). macOS only, with no dependencies: banners come from `osascript` and sounds from `afplay`.

| When | Banner | Default sound |
| --- | --- | --- |
| A run finished | Ready for review | Glass |
| A run stopped with an error | Something went wrong | Basso |
| A confirm dialog opened during a run | Waiting for you | Funk |
| Another dialog, or a tool named `question` / `ask_user_question` (any namespace), during a run | Question for you | Ping |

- Completion waits for `agent_settled`, so retries and automatic continuations don't alert early. Aborted runs (Escape) are silent. Dialogs at startup, on `/reload` or from a command you ran yourself are silent.
- Done and error are skipped while you are looking: Rex is the front app and Pi's pane is the focused pane of its window. Questions and confirms always alert. Outside Rex it falls back to "the terminal app is in front". If the focus check fails, it alerts.
- One limit: Rex does not say which session the app is showing. With two sessions open, Pi's pane can count as focused while you look at the other session.
- Only interactive sessions alert; `pi -p`, JSON and RPC runs are silent.
- The banner shows only the folder name and fixed text, never prompts, commands or error details, because banners show on the lock screen.
- If `/notify test` succeeds but no banner shows, look in System Settings > Notifications. On recent macOS, `osascript` banners are listed under Script Editor.

```text
/notify                  status and config path
/notify off | on         mute or unmute until /reload
/notify test [kind]      send done, error, permission or question now
```

`/notify test` ignores mute, quiet hours and focus, and reports a failure in Pi.

Optional config at `~/.pi/agent/pi-notify.json` (or `$PI_NOTIFY_CONFIG`), read on start and `/reload`. Every key is optional:

```json
{
  "enabled": true,
  "suppressWhenFocused": true,
  "sounds": { "done": "Glass", "error": "Basso", "permission": "Funk", "question": "Ping" },
  "quietHours": { "enabled": false, "start": "22:00", "end": "08:00" }
}
```

A sound is a name from `/System/Library/Sounds`, an absolute path to a file `afplay` can play, or `false`. Quiet hours use local time, include the start, exclude the end and may cross midnight; they silence questions too. A bad file (unknown key, wrong type) turns notifications off with a warning saying what is wrong.

## Develop

```sh
npm install
npm run check   # tsc against Pi's published types
npm test        # drives Pi's real editor in Node
npm run smoke   # drives a real Pi in a Rex side pane, about a minute
```

Run all three before pushing. `npm run smoke` loads this working copy (`pi -ne -e .`), pastes fake screenshot paths, and checks what the editor shows and what `!echo` commands receive. It runs notify with notifications off and checks `/notify status`; try banners and sounds by hand with `/notify test`. It makes no model calls; add `-- --agent` to also send one short prompt and check the agent gets the real path. It needs Rex and Pi, so CI runs only `check` and `test`.

Try a change in Pi by hand without pushing: `pi -ne -e .`

## Add one

Put it in `extensions/<name>/index.ts` and export the Pi extension as the default. `pi.extensions` in `package.json` loads every `extensions/*/index.ts`. Other files next to `index.ts` are only loaded when it imports them.
