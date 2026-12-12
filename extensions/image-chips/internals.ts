/**
 * The only file that reaches into Pi's editor internals.
 *
 * Pi's Editor keeps `state`, `setCursorCol`, `segment`, `killRing` and `lastAction` private, and
 * calls `onSubmit` with text that has not gone through `getExpandedText`. `missingEditorInternals`
 * reports what a Pi update removed, so the extension can turn itself off loudly instead of half
 * working.
 */
import type { ChipTable } from "./paths.ts";

type Segmenter = (text: string, mode?: "grapheme" | "word") => Iterable<Intl.SegmentData>;

/** Field added to the editor's state. Pi deep-copies state for undo and the history draft. */
const TABLE = "imageChips";

const fields = (editor: object): Record<string, unknown> => Object(editor);
const stateOf = (editor: object): Record<string, unknown> => Object(fields(editor).state);

export function missingEditorInternals(editor: object): string[] {
	const record = fields(editor);
	const missing: string[] = [];
	const state: unknown = record.state;
	const box: Record<string, unknown> = typeof state === "object" && state !== null ? Object(state) : {};
	if (!Array.isArray(box.lines) || typeof box.cursorLine !== "number" || typeof box.cursorCol !== "number") missing.push("state");
	if (typeof record.setCursorCol !== "function") missing.push("setCursorCol");
	if (typeof record.segment !== "function") missing.push("segment");
	if (!("onSubmit" in record)) missing.push("onSubmit");
	const ring: unknown = record.killRing;
	if (typeof ring !== "object" || ring === null || typeof Object(ring).push !== "function") missing.push("killRing");
	if (!("lastAction" in record)) missing.push("lastAction");
	return missing;
}

/** The chip table of the text the editor holds right now. */
export function chipTable(editor: object): ChipTable {
	const table: unknown = stateOf(editor)[TABLE];
	return typeof table === "object" && table !== null ? Object(table) : {};
}

export function setChipTable(editor: object, table: ChipTable): void {
	stateOf(editor)[TABLE] = table;
}

/** Replace the editor's lines and cursor. Call `missingEditorInternals` first. */
export function setCaret(editor: object, lines: string[], line: number, col: number): void {
	const record = fields(editor);
	const state = stateOf(editor);
	state.lines = lines;
	state.cursorLine = line;
	const setCursorCol = record.setCursorCol;
	if (typeof setCursorCol === "function") Reflect.apply(setCursorCol, editor, [col]);
}

/** True right after Ctrl+Y or Alt+Y. Alt+Y then deletes exactly the text it inserted, so leave it alone. */
export function justYanked(editor: object): boolean {
	return fields(editor).lastAction === "yank";
}

/** Let `merge` post-process every segmentation the editor does for cursor moves, deletes and wrapping. */
export function wrapSegment(
	editor: object,
	merge: (segments: Iterable<Intl.SegmentData>, text: string, mode?: "grapheme" | "word") => Iterable<Intl.SegmentData>,
): void {
	const record = fields(editor);
	const base = record.segment;
	if (typeof base !== "function") return;
	const segment: Segmenter = (text, mode) => merge(Reflect.apply(base, editor, [text, mode]), text, mode);
	record.segment = segment;
}

/** Store killed text (Ctrl+W, Ctrl+K, ...) as `transform` returns it, so a later Ctrl+Y gets real paths back. */
export function wrapKillRing(editor: object, transform: (text: string) => string): void {
	const ring: Record<string, unknown> = Object(fields(editor).killRing);
	const push = ring.push;
	if (typeof push !== "function") return;
	ring.push = (text: unknown, options: unknown) => Reflect.apply(push, ring, [typeof text === "string" ? transform(text) : text, options]);
}

/**
 * Run `transform` on submitted text before whatever handler Pi installs. Pi assigns `onSubmit`
 * after the editor factory returns, and the field lives on the instance, so the accessor must too.
 */
export function wrapSubmit(editor: object, transform: (text: string) => string): void {
	let wrapped: ((text: string) => void) | undefined;
	Object.defineProperty(editor, "onSubmit", {
		configurable: true,
		enumerable: true,
		get: () => wrapped,
		set: (next: unknown) => {
			wrapped = typeof next === "function" ? (text: string) => Reflect.apply(next, editor, [transform(text)]) : undefined;
		},
	});
}
