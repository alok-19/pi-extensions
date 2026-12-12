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

image-chips replaces Pi's editor. If another extension also replaces the editor, the one that loads last wins. It reaches into private parts of Pi's editor; if a Pi update removes them, it turns itself off with a warning and Pi's normal editor is used.

## Develop

```sh
npm install
npm run check   # tsc against Pi's published types
npm test        # drives Pi's real editor
```

Try a change in Pi without pushing: `pi -ne -e ./extensions/image-chips/index.ts`.

## Add one

Put it in `extensions/<name>/index.ts` and export the Pi extension as the default. `pi.extensions` in `package.json` loads every `extensions/*/index.ts`. Other files next to `index.ts` are only loaded when it imports them.
