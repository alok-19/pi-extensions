/**
 * Show pasted Rex and Pi clipboard screenshots as [Image #1] in the editor.
 * The real path is restored when the message is sent, so the agent can still open the file.
 * The transcript hides the same temp paths. Other image paths are left alone.
 */
import { CustomEditor, type ExtensionAPI, type ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { ImageChipEditor } from "./editor.ts";
import { hasClipboardPath, hideClipboardPaths } from "./paths.ts";

type EditorFactory = NonNullable<Parameters<ExtensionUIContext["setEditorComponent"]>[0]>;

/** Marks our editor factory, so a reload does not warn about replacing itself. */
const OWN_FACTORY = "imageChipsEditor";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		const previous = ctx.ui.getEditorComponent();
		if (previous && !(OWN_FACTORY in previous)) {
			ctx.ui.notify("image-chips replaced the editor another extension set. Only one custom editor can be active.", "warning");
		}
		let warned = false;
		const factory: EditorFactory = (tui, theme, keybindings) => {
			const editor = new ImageChipEditor(tui, theme, keybindings);
			if (editor.missing.length === 0) return editor;
			if (!warned) {
				warned = true;
				ctx.ui.notify(`image-chips is off: this Pi editor has no ${editor.missing.join(", ")}.`, "warning");
			}
			return new CustomEditor(tui, theme, keybindings);
		};
		ctx.ui.setEditorComponent(Object.assign(factory, { [OWN_FACTORY]: true }));
	});

	pi.registerMarkdownTransformer((markdown, { messageType }) =>
		messageType === "user" && hasClipboardPath(markdown) ? hideClipboardPaths(markdown) : markdown,
	);
}
