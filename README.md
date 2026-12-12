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
| image-chips | A pasted `rex-clipboard` or `pi-clipboard` screenshot shows as `[img 1]`. The chip moves and deletes as one unit. Sending, `!bash`, `/commands`, history and the external editor all get the real path. |

Chips are numbered from 1 in each message, the same as in the transcript. A chip uses a no-break space, so `[img 1]` you type or copy from the transcript stays plain text.

image-chips replaces Pi's editor, so it warns if another extension had already replaced it. It reaches into private parts of Pi's editor; if a Pi update removes them, it turns itself off with a warning and Pi's normal editor is used. CI also runs the tests against the latest Pi every week.

Two places still show the full temp path, because Pi draws them and gives extensions no hook: the dim `Steering:` / `Follow-up:` line for a message queued while Pi is busy, and the `$ command` line of a `!bash` command. The path is right in both; only the display differs.

## Develop

```sh
npm install
npm run check   # tsc against Pi's published types
npm test        # drives Pi's real editor in Node
npm run smoke   # drives a real Pi in a Rex side pane, about a minute
```

Run all three before pushing. `npm run smoke` loads this working copy (`pi -ne -e .`), pastes fake screenshot paths, and checks what the editor shows and what `!echo` commands receive. It makes no model calls; add `-- --agent` to also send one short prompt and check the agent gets the real path. It needs Rex and Pi, so CI runs only `check` and `test`.

Try a change in Pi by hand without pushing: `pi -ne -e .`

## Add one

Put it in `extensions/<name>/index.ts` and export the Pi extension as the default. `pi.extensions` in `package.json` loads every `extensions/*/index.ts`. Other files next to `index.ts` are only loaded when it imports them.
