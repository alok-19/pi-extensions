/**
 * Clipboard screenshots Rex and Pi drop into the prompt. Other image paths stay as typed.
 *
 * Pi only puts a space before a pasted path after a word character, so a path often lands right
 * after punctuation (`topics:/var/...`, `]` of a chip, `=`, `,`). Only characters that would make
 * the `/` part of something longer (a word, URL, `~/` or another path) rule a match out.
 */
const PATH = String.raw`(?<![\w/~-])\/(?:[^/\s"'\x60)]+\/)*(?:rex-clipboard|pi-clipboard)-[^/\s"'\x60)]+\.(?:png|jpe?g|gif|webp|bmp)`;
const CLIPBOARD_IMAGE = new RegExp(PATH, "gi");

/**
 * An editor chip is `[Image #N]` with a no-break space, so it looks like `[Image #1]` but `[Image #1]`
 * typed or copied from the transcript (a normal space) can never be mistaken for one.
 */
const CHIP_START = "[Image #";
const CHIP = /\[Image #(\d+)\]/g;
const chipText = (n: number): string => `${CHIP_START}${n}]`;

/** An existing chip or a new clipboard path, found in one left-to-right scan. */
const TOKEN = new RegExp(String.raw`\[Image #(\d+)\]|${PATH}`, "gi");

/**
 * Chip number to path for one draft. It lives in the editor's own state, so undo and the
 * history draft bring back the numbers that matched the text at that moment.
 */
export type ChipTable = Record<string, string>;

/** Cheap check before running the full pattern. */
export function hasClipboardPath(text: string): boolean {
	return text.includes("rex-clipboard-") || text.includes("pi-clipboard-");
}

/**
 * Turn new clipboard paths into chips and number every chip 1, 2, 3 in reading order, the same
 * way the transcript numbers them. `cursor` is an offset into `text`; the result keeps it next
 * to the same content, never inside a chip.
 */
export function normalize(text: string, cursor: number, table: ChipTable): { text: string; cursor: number; table: ChipTable } {
	const next: ChipTable = {};
	if (!text.includes(CHIP_START) && !hasClipboardPath(text)) return { text, cursor, table: next };
	let out = "";
	let last = 0;
	let n = 0;
	let cursorOut = cursor;
	for (const match of text.matchAll(TOKEN)) {
		if (match.index === undefined) continue;
		const start = match.index;
		const end = start + match[0].length;
		const number = match[1];
		const path = number === undefined ? match[0] : table[number];
		if (path === undefined) continue; // a chip from somewhere else: plain text
		n += 1;
		next[n] = path;
		// Pi only puts a space before a pasted path after a word character, not after a chip's `]`.
		const gap = number === undefined && text[start - 1] === "]" ? " " : "";
		const chip = gap + chipText(n);
		out += text.slice(last, start) + chip;
		if (cursor >= end) cursorOut += chip.length - (end - start);
		else if (cursor > start) cursorOut = out.length;
		last = end;
	}
	out += text.slice(last);
	return { text: out, cursor: Math.max(0, Math.min(cursorOut, out.length)), table: next };
}

/** Put real paths back. Chips that touch, e.g. after deleting the space between them, still get one. */
export function expand(text: string, table: ChipTable): string {
	if (!text.includes(CHIP_START)) return text;
	let previousEnd = -1;
	return text.replace(CHIP, (chip, number: string, offset: number) => {
		const path = table[number];
		if (path === undefined) return chip;
		const gap = offset === previousEnd ? " " : "";
		previousEnd = offset + chip.length;
		return gap + path;
	});
}

/** Text as the agent should get it: any path not yet a chip is numbered first, then all expanded. */
export function toSend(text: string, table: ChipTable): string {
	const normalized = normalize(text, 0, table);
	return expand(normalized.text, normalized.table);
}

export function sameTable(a: ChipTable, b: ChipTable): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

export interface Span {
	start: number;
	end: number;
}

/** Chips in `line` that `table` knows. */
export function chipSpans(line: string, table: ChipTable): Span[] {
	const spans: Span[] = [];
	if (!line.includes(CHIP_START)) return spans;
	for (const match of line.matchAll(CHIP)) {
		if (match.index === undefined || match[1] === undefined || table[match[1]] === undefined) continue;
		spans.push({ start: match.index, end: match.index + match[0].length });
	}
	return spans;
}

/** Run `style` on every chip in a rendered `line` that `table` knows. Chips the cursor sits on are left as drawn. */
export function styleChips(line: string, table: ChipTable, style: (chip: string) => string): string {
	if (!line.includes(CHIP_START)) return line;
	return line.replace(CHIP, (chip, number: string) => (table[number] === undefined ? chip : style(chip)));
}

/**
 * Merge the segments inside a chip into one segment, so the editor moves over, deletes,
 * and wraps a chip as one unit. Pi does the same for its own `[paste #N]` markers.
 *
 * Pi's word moves treat any segment containing a space as whitespace, and `[Image #1]` has one.
 * So in word mode a chip is reported as a single word of the same length. Word moves only
 * read a segment's length and kind, never its text.
 */
export function mergeChipSegments(
	segments: Iterable<Intl.SegmentData>,
	text: string,
	table: ChipTable,
	mode?: "grapheme" | "word",
): Iterable<Intl.SegmentData> {
	const chips = chipSpans(text, table);
	if (chips.length === 0) return segments;
	const out: Intl.SegmentData[] = [];
	const piece = (start: number, end: number): Intl.SegmentData => ({ segment: text.slice(start, end), index: start, input: text });
	const chipPiece = (span: Span): Intl.SegmentData =>
		mode === "word"
			? { segment: "x".repeat(span.end - span.start), index: span.start, input: text, isWordLike: true }
			: piece(span.start, span.end);
	let chip = 0;
	let emitted = -1;
	for (const seg of segments) {
		const segEnd = seg.index + seg.segment.length;
		while (chip < chips.length && (chips[chip]?.end ?? 0) <= seg.index) chip++;
		const span = chips[chip];
		if (span === undefined || segEnd <= span.start) {
			out.push(seg);
			continue;
		}
		if (seg.index < span.start) out.push(piece(seg.index, span.start));
		if (emitted !== chip) {
			out.push(chipPiece(span));
			emitted = chip;
		}
		if (segEnd > span.end) out.push(piece(span.end, segEnd));
	}
	return out;
}

/**
 * Hide clipboard paths in a transcript, numbered from 1 per message like the editor.
 * Uses a normal space, so copying this text back into the editor never makes a chip.
 */
export function hideClipboardPaths(markdown: string): string {
	if (!hasClipboardPath(markdown)) return markdown;
	let n = 0;
	return markdown.replace(CLIPBOARD_IMAGE, () => `[Image #${++n}]`);
}

export function offsetOf(lines: readonly string[], line: number, col: number): number {
	let offset = 0;
	const last = Math.min(line, lines.length);
	for (let i = 0; i < last; i++) offset += (lines[i]?.length ?? 0) + 1;
	return offset + col;
}

export function positionOf(text: string, offset: number): { line: number; col: number } {
	const before = text.slice(0, Math.max(0, Math.min(offset, text.length)));
	const newline = before.lastIndexOf("\n");
	return { line: before.split("\n").length - 1, col: before.length - newline - 1 };
}
