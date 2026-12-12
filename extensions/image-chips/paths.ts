/**
 * Clipboard screenshots Rex and Pi drop into the prompt. Other image paths stay as typed.
 * A path may follow `]` because Pi's Ctrl+V inserts a second image right after a chip.
 */
const CLIPBOARD_IMAGE =
	/(^|[\s"'`(\]])(\/(?:[^/\s"'`)]+\/)*(?:rex-clipboard|pi-clipboard)-[^/\s"'`)]+\.(?:png|jpe?g|gif|webp|bmp))/gi;

/**
 * An editor chip is `[img N]` with a no-break space, so it looks like `[img 1]` but `[img 1]`
 * typed or copied from the transcript (a normal space) can never be mistaken for one.
 */
const NBSP = "\u00a0";
const CHIP = /\[img\u00a0(\d+)\]/g;
const CHIP_START = `[img${NBSP}`;
const chipText = (id: number): string => `${CHIP_START}${id}]`;

/** Cheap check before running the full pattern. */
export function hasClipboardPath(text: string): boolean {
	return text.includes("rex-clipboard-") || text.includes("pi-clipboard-");
}

export interface Span {
	start: number;
	end: number;
}

/**
 * The chips of one editor draft: which id stands for which path, and the next id to hand out.
 * Only chips this store created are atomic or expanded. Any other text is left alone.
 */
export class ChipStore {
	private readonly paths = new Map<number, string>();
	private readonly ids = new Map<string, number>();
	private nextId = 1;

	/** Replace clipboard paths in `text` with chips. `cursor` is an offset into `text`. */
	collapse(text: string, cursor = text.length): { text: string; cursor: number } {
		if (!hasClipboardPath(text)) return { text, cursor };
		let out = "";
		let last = 0;
		let cursorOut = cursor;
		for (const match of text.matchAll(CLIPBOARD_IMAGE)) {
			const prefix = match[1] ?? "";
			const path = match[2];
			if (path === undefined || match.index === undefined) continue;
			const start = match.index + prefix.length;
			const end = start + path.length;
			// Pi only puts a space before a pasted path after a word character. After a chip's `]`
			// it adds none, and the paths would be sent glued together.
			const chip = (prefix === "]" ? " " : "") + chipText(this.add(path));
			out += text.slice(last, start) + chip;
			if (cursor >= end) cursorOut -= path.length - chip.length;
			else if (cursor > start) cursorOut = out.length;
			last = end;
		}
		if (last === 0) return { text, cursor };
		out += text.slice(last);
		return { text: out, cursor: Math.max(0, Math.min(cursorOut, out.length)) };
	}

	/** Put real paths back. Chips that touch, e.g. after deleting the space between them, still get one. */
	expand(text: string): string {
		if (!text.includes(CHIP_START)) return text;
		let previousEnd = -1;
		return text.replace(CHIP, (chip, id: string, offset: number) => {
			const path = this.paths.get(Number(id));
			if (path === undefined) return chip;
			const gap = offset === previousEnd ? " " : "";
			previousEnd = offset + chip.length;
			return gap + path;
		});
	}

	/** Chips in `line` that this store created. */
	spans(line: string): Span[] {
		const spans: Span[] = [];
		if (!line.includes(CHIP_START)) return spans;
		for (const match of line.matchAll(CHIP)) {
			if (match.index === undefined || !this.paths.has(Number(match[1]))) continue;
			spans.push({ start: match.index, end: match.index + match[0].length });
		}
		return spans;
	}

	/**
	 * Merge the segments inside a chip into one segment, so the editor moves over, deletes,
	 * and wraps a chip as one unit. Pi does the same for its own `[paste #N]` markers.
	 *
	 * Pi's word moves treat any segment containing a space as whitespace, and `[img 1]` has one.
	 * So in word mode a chip is reported as a single word of the same length. Word moves only
	 * read a segment's length and kind, never its text.
	 */
	mergeSegments(segments: Iterable<Intl.SegmentData>, text: string, mode?: "grapheme" | "word"): Iterable<Intl.SegmentData> {
		const chips = this.spans(text);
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

	/** Forget every chip. Call once a draft is sent, so the next message numbers from 1 again. */
	clear(): void {
		this.paths.clear();
		this.ids.clear();
		this.nextId = 1;
	}

	/** The same path gets the same id within a draft. */
	private add(path: string): number {
		const known = this.ids.get(path);
		if (known !== undefined) return known;
		const id = this.nextId++;
		this.paths.set(id, path);
		this.ids.set(path, id);
		return id;
	}
}

/**
 * Hide clipboard paths in a transcript, numbered from 1 per message like the editor.
 * Uses a normal space, so copying this text back into the editor never makes a chip.
 */
export function hideClipboardPaths(markdown: string): string {
	if (!hasClipboardPath(markdown)) return markdown;
	let n = 0;
	return markdown.replace(CLIPBOARD_IMAGE, (_match, prefix: string) => {
		n += 1;
		return `${prefix}[img ${n}]`;
	});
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
