import { CustomEditor, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import {
	chipTable,
	justYanked,
	missingEditorInternals,
	setCaret,
	setChipTable,
	wrapKillRing,
	wrapSegment,
	wrapSubmit,
} from "./internals.ts";
import { type ChipTable, chipSpans, mergeChipSegments, normalize, offsetOf, positionOf, sameTable, styleChips, toSend } from "./paths.ts";

const cyan = (text: string): string => `\x1b[36m${text}\x1b[39m`;

/**
 * Pi's editor, with clipboard screenshot paths shown as cyan `[Image #N]` chips.
 *
 * Chips are numbered 1, 2, 3 in reading order, like the transcript. A chip is one unit for cursor
 * moves, deletes, mouse clicks and undo. Every way text leaves the editor (submit,
 * `getExpandedText`, the kill ring) carries the real path, so `!bash`, `/commands`, history, Ctrl+Y
 * and the agent all get the file. Text coming back in is turned into chips again.
 */
export class ImageChipEditor extends CustomEditor {
	/** Pi resets the editor state before calling `onSubmit`, so keep the table of the text being sent. */
	private sending: ChipTable = {};
	/** Pi internals this Pi version lacks. When not empty, the editor must not be used. */
	readonly missing: string[];

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) {
		super(tui, theme, keybindings);
		this.missing = missingEditorInternals(this);
		if (this.missing.length > 0) return;
		wrapSegment(this, (segments, text, mode) => mergeChipSegments(segments, text, chipTable(this), mode));
		wrapSubmit(this, (text) => toSend(text, this.sending));
		wrapKillRing(this, (text) => toSend(text, chipTable(this)));
	}

	override handleInput(data: string): void {
		this.sending = chipTable(this);
		super.handleInput(data);
		this.tidy();
	}

	override insertTextAtCursor(text: string): void {
		super.insertTextAtCursor(text);
		this.tidy();
	}

	override setText(text: string): void {
		super.setText(text);
		this.tidy();
	}

	/** Color chips cyan. Plain ANSI cyan follows the terminal palette; Pi's themes have no cyan token. */
	override render(width: number): string[] {
		const table = chipTable(this);
		return super.render(width).map((line) => styleChips(line, table, cyan));
	}

	override getExpandedText(): string {
		return toSend(super.getExpandedText(), chipTable(this));
	}

	/** Turn new clipboard paths into chips, renumber chips in order, and keep the cursor out of a chip. */
	private tidy(): void {
		if (justYanked(this)) return;
		const lines = this.getLines();
		const cursor = this.getCursor();
		const text = lines.join("\n");
		const table = chipTable(this);
		const next = normalize(text, offsetOf(lines, cursor.line, cursor.col), table);
		if (!sameTable(next.table, table)) setChipTable(this, next.table);
		if (next.text !== text) {
			const pos = positionOf(next.text, next.cursor);
			setCaret(this, next.text.split("\n"), pos.line, pos.col);
			this.onChange?.(this.getText());
			this.tui.requestRender();
			return;
		}
		// Jump-to-char and similar moves can still stop inside a chip. Typing there would break it.
		const inside = chipSpans(lines[cursor.line] ?? "", next.table).find((span) => cursor.col > span.start && cursor.col < span.end);
		if (!inside) return;
		setCaret(this, lines, cursor.line, inside.end);
		this.tui.requestRender();
	}
}
