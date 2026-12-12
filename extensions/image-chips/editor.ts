import { CustomEditor, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { missingEditorInternals, setCaret, wrapSegment, wrapSubmit } from "./internals.ts";
import { ChipStore, offsetOf, positionOf } from "./paths.ts";

/**
 * Pi's editor, with clipboard screenshot paths shown as `[img N]`.
 *
 * A chip is one unit for cursor moves, deletes and undo. Every way text leaves the editor
 * (submit, `getExpandedText`, history) carries the real path, so `!bash`, `/commands` and the
 * agent all see the file. Text coming in (`setText`, history) is collapsed again.
 */
export class ImageChipEditor extends CustomEditor {
	private readonly chips = new ChipStore();
	/** Pi internals this Pi version lacks. When not empty, the editor must not be used. */
	readonly missing: string[];

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) {
		super(tui, theme, keybindings);
		this.missing = missingEditorInternals(this);
		if (this.missing.length > 0) return;
		wrapSegment(this, (segments, text, mode) => this.chips.mergeSegments(segments, text, mode));
		wrapSubmit(this, (text) => this.chips.expand(text));
	}

	override handleInput(data: string): void {
		super.handleInput(data);
		this.tidy();
	}

	override insertTextAtCursor(text: string): void {
		super.insertTextAtCursor(text);
		this.tidy();
	}

	override setText(text: string): void {
		super.setText(this.chips.collapse(text).text);
	}

	override addToHistory(text: string): void {
		super.addToHistory(this.chips.collapse(text).text);
	}

	override getExpandedText(): string {
		return this.chips.expand(super.getExpandedText());
	}

	/** Turn new clipboard paths into chips, and keep the cursor out of a chip. */
	private tidy(): void {
		const lines = this.getLines();
		const cursor = this.getCursor();
		const text = lines.join("\n");
		const collapsed = this.chips.collapse(text, offsetOf(lines, cursor.line, cursor.col));
		if (collapsed.text !== text) {
			const pos = positionOf(collapsed.text, collapsed.cursor);
			setCaret(this, collapsed.text.split("\n"), pos.line, pos.col);
			this.onChange?.(this.getText());
			this.tui.requestRender();
			return;
		}
		// Jump-to-char and similar moves can still stop inside a chip. Typing there would break it.
		const inside = this.chips.spans(lines[cursor.line] ?? "").find((span) => cursor.col > span.start && cursor.col < span.end);
		if (!inside) return;
		setCaret(this, lines, cursor.line, inside.end);
		this.tui.requestRender();
	}
}
