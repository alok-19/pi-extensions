# pi-extensions

Pi extensions I actually use, in one package.

Install:

```sh
pi install git:github.com/alok-19/pi-extensions
```

After a change here, bump `version` in `package.json`, add a `CHANGELOG.md` entry, push, then `pi update git:github.com/alok-19/pi-extensions` and `/reload`. Pi only shows a package's changelog when `version` goes up.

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
npm test        # drives Pi's real editor
```

Try a change in Pi without pushing: `pi -ne -e ./extensions/image-chips/index.ts`.

## Add one

Put it in `extensions/<name>/index.ts` and export the Pi extension as the default. `pi.extensions` in `package.json` loads every `extensions/*/index.ts`. Other files next to `index.ts` are only loaded when it imports them.
