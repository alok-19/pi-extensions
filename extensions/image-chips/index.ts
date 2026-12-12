/**
 * Show pasted Rex and Pi clipboard screenshots as [img 1] in the editor.
 * The real path is restored when the message is sent, so the agent can still open the file.
 * The transcript hides the same temp paths. Other image paths are left alone.
 */
import { CustomEditor, type ExtensionAPI, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { chipSpan, collapseClipboardPaths, expandChips, hideClipboardPaths, offsetOf, positionOf } from "./paths.ts";

interface EditorCaret {
	lines: string[];
	cursorLine: number;
	cursorCol: number;
}

function readCaret(editor: CustomEditor): EditorCaret | undefined {
	const record: Record<string, unknown> = Object(editor);
	const state = record.state;
	if (typeof state !== "object" || state === null) return undefined;
	const box: Record<string, unknown> = Object(state);
	const { lines, cursorLine, cursorCol } = box;
	if (!Array.isArray(lines) || lines.some((line) => typeof line !== "string")) return undefined;
	if (typeof cursorLine !== "number" || typeof cursorCol !== "number") return undefined;
	return { lines, cursorLine, cursorCol };
}

function writeCaret(editor: CustomEditor, caret: EditorCaret): void {
	const record: Record<string, unknown> = Object(editor);
	const state = record.state;
	if (typeof state !== "object" || state === null) return;
	const box: Record<string, unknown> = Object(state);
	box.lines = caret.lines;
	box.cursorLine = caret.cursorLine;
	box.cursorCol = caret.cursorCol;
}

class ImageChipEditor extends CustomEditor {
	private readonly keys: KeybindingsManager;
	private readonly images: Map<number, string>;
	private nextId: number;
	private collapsing = false;

	constructor(
		tui: TUI,
		theme: EditorTheme,
		keybindings: KeybindingsManager,
		images: Map<number, string>,
		options?: { embedWorkingStatus?: boolean },
	) {
		super(tui, theme, keybindings, options);
		this.keys = keybindings;
		this.images = images;
		this.nextId = 1;
	}

	override handleInput(data: string): void {
		if (!this.isShowingAutocomplete() && this.consumeChipKey(data)) return;
		super.handleInput(data);
		this.collapseInPlace();
	}

	override insertTextAtCursor(text: string): void {
		super.insertTextAtCursor(text);
		this.collapseInPlace();
	}

	/** History restore and setText both land here. Chip before the editor stores the line. */
	setTextInternal(text: string, cursorPlacement?: "start" | "end"): void {
		const collapsed = collapseClipboardPaths(text, text.length, this.images, () => this.nextId++);
		const proto: object = Object.getPrototypeOf(CustomEditor.prototype);
		if (!("setTextInternal" in proto) || typeof proto.setTextInternal !== "function") return;
		proto.setTextInternal.call(this, collapsed.text, cursorPlacement);
	}

	override getExpandedText(): string {
		return expandChips(super.getExpandedText(), this.images);
	}

	private collapseInPlace(): void {
		if (this.collapsing) return;
		const caret = readCaret(this);
		if (!caret) return;
		const text = caret.lines.join("\n");
		if (!text.includes("rex-clipboard-") && !text.includes("pi-clipboard-")) return;
		const cursor = offsetOf(caret.lines, caret.cursorLine, caret.cursorCol);
		const collapsed = collapseClipboardPaths(text, cursor, this.images, () => this.nextId++);
		if (collapsed.text === text) return;
		const pos = positionOf(collapsed.text, collapsed.cursor);
		this.collapsing = true;
		writeCaret(this, {
			lines: collapsed.text.split("\n"),
			cursorLine: pos.line,
			cursorCol: pos.col,
		});
		this.onChange?.(this.getText());
		this.tui.requestRender();
		this.collapsing = false;
	}

	private consumeChipKey(data: string): boolean {
		const back = this.keys.matches(data, "tui.editor.deleteCharBackward") || this.keys.matches(data, "tui.editor.deleteWordBackward");
		const forward = this.keys.matches(data, "tui.editor.deleteCharForward");
		const left = this.keys.matches(data, "tui.editor.cursorLeft");
		const right = this.keys.matches(data, "tui.editor.cursorRight");
		if (!back && !forward && !left && !right) return false;

		const caret = readCaret(this);
		if (!caret) return false;
		const line = caret.lines[caret.cursorLine] ?? "";
		const span = chipSpan(line, caret.cursorCol);
		if (!span) return false;
		if (left && caret.cursorCol === span.start) return false;
		if (right && caret.cursorCol === span.end) return false;
		if (forward && caret.cursorCol === span.end) return false;
		if (back && caret.cursorCol === span.start) return false;

		if (left) {
			writeCaret(this, { ...caret, cursorCol: span.start });
		} else if (right) {
			writeCaret(this, { ...caret, cursorCol: span.end });
		} else {
			const next = line.slice(0, span.start) + line.slice(span.end);
			const lines = caret.lines.slice();
			lines[caret.cursorLine] = next;
			writeCaret(this, { lines, cursorLine: caret.cursorLine, cursorCol: span.start });
			this.onChange?.(this.getText());
		}
		this.tui.requestRender();
		return true;
	}
}

export default function (pi: ExtensionAPI) {
	const images = new Map<number, string>();

	pi.on("session_start", (_event, ctx) => {
		ctx.ui.setEditorComponent((tui, theme, keybindings) => new ImageChipEditor(tui, theme, keybindings, images));
	});

	pi.on("input", (event) => {
		if (!event.text.includes("[img ")) return undefined;
		const text = expandChips(event.text, images);
		if (text === event.text) return undefined;
		return { action: "transform", text, images: event.images };
	});

	pi.registerMarkdownTransformer((markdown, { messageType }) => {
		if (messageType !== "user" || (!markdown.includes("rex-clipboard-") && !markdown.includes("pi-clipboard-"))) return markdown;
		return hideClipboardPaths(markdown);
	});
}
