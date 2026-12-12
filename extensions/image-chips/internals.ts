/**
 * The only file that reaches into Pi's editor internals.
 *
 * Pi's Editor keeps `state`, `setCursorCol` and `segment` private, and calls `onSubmit` with
 * text that has not gone through `getExpandedText`. `missingEditorInternals` reports what a
 * Pi update removed, so the extension can turn itself off loudly instead of half working.
 */

type Segmenter = (text: string, mode?: "grapheme" | "word") => Iterable<Intl.SegmentData>;

const fields = (editor: object): Record<string, unknown> => Object(editor);

export function missingEditorInternals(editor: object): string[] {
	const record = fields(editor);
	const missing: string[] = [];
	const state: unknown = record.state;
	const box: Record<string, unknown> = typeof state === "object" && state !== null ? Object(state) : {};
	if (!Array.isArray(box.lines) || typeof box.cursorLine !== "number" || typeof box.cursorCol !== "number") missing.push("state");
	if (typeof record.setCursorCol !== "function") missing.push("setCursorCol");
	if (typeof record.segment !== "function") missing.push("segment");
	if (!("onSubmit" in record)) missing.push("onSubmit");
	return missing;
}

/** Replace the editor's lines and cursor. Call `missingEditorInternals` first. */
export function setCaret(editor: object, lines: string[], line: number, col: number): void {
	const record = fields(editor);
	const state: Record<string, unknown> = Object(record.state);
	state.lines = lines;
	state.cursorLine = line;
	const setCursorCol = record.setCursorCol;
	if (typeof setCursorCol === "function") Reflect.apply(setCursorCol, editor, [col]);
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
