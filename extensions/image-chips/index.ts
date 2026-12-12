/**
 * Show pasted Rex and Pi clipboard screenshots as [img 1] in the editor.
 * The real path is restored when the message is sent, so the agent can still open the file.
 * The transcript hides the same temp paths. Other image paths are left alone.
 */
import { CustomEditor, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ImageChipEditor } from "./editor.ts";
import { hasClipboardPath, hideClipboardPaths } from "./paths.ts";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		let warned = false;
		ctx.ui.setEditorComponent((tui, theme, keybindings) => {
			const editor = new ImageChipEditor(tui, theme, keybindings);
			if (editor.missing.length === 0) return editor;
			if (!warned) {
				warned = true;
				ctx.ui.notify(`image-chips is off: this Pi editor has no ${editor.missing.join(", ")}.`, "warning");
			}
			return new CustomEditor(tui, theme, keybindings);
		});
	});

	pi.registerMarkdownTransformer((markdown, { messageType }) =>
		messageType === "user" && hasClipboardPath(markdown) ? hideClipboardPaths(markdown) : markdown,
	);
}
