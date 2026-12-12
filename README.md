# pi-extensions

Pi extensions I actually use, in one package.

Install:

```sh
pi install git:github.com/alok-19/pi-extensions
```

After a change here, push, then `pi update git:github.com/alok-19/pi-extensions` and `/reload`.

## Extensions

| Name | What it does |
| --- | --- |
| image-chips | A pasted `rex-clipboard` or `pi-clipboard` screenshot shows as `[img 1]`. Sending still gives the agent the file. |

## Add one

Put it in `extensions/<name>/index.ts`. Export the Pi extension as the default. Add that file to `pi.extensions` in `package.json`. A helper next to `index.ts` is not loaded on its own.
