/** Clipboard screenshots Rex and Pi drop into the prompt. Other image paths stay as typed. */
const CLIPBOARD_IMAGE =
	/(^|[\s"'`(])(\/(?:[^/\s"'`)]+\/)*(?:rex-clipboard|pi-clipboard)-[^/\s"'`)]+\.(?:png|jpe?g|gif|webp|bmp))/gi;

const CHIP = /\[img (\d+)\]/g;

export interface CollapseResult {
	text: string;
	cursor: number;
}

export function collapseClipboardPaths(
	text: string,
	cursor: number,
	images: Map<number, string>,
	nextId: () => number,
): CollapseResult {
	const pattern = new RegExp(CLIPBOARD_IMAGE.source, "gi");
	const replacements: { start: number; end: number; chip: string }[] = [];
	for (const match of text.matchAll(pattern)) {
		const path = match[2];
		if (path === undefined || match.index === undefined) continue;
		const id = nextId();
		images.set(id, path);
		replacements.push({ start: match.index + match[1].length, end: match.index + match[0].length, chip: `[img ${id}]` });
	}
	if (replacements.length === 0) return { text, cursor };

	let out = "";
	let last = 0;
	let cursorOut = cursor;
	let placedInside = false;
	for (const replacement of replacements) {
		out += text.slice(last, replacement.start) + replacement.chip;
		const shrink = replacement.end - replacement.start - replacement.chip.length;
		if (!placedInside && cursor >= replacement.end) cursorOut -= shrink;
		if (!placedInside && cursor > replacement.start && cursor < replacement.end) {
			cursorOut = out.length;
			placedInside = true;
		}
		last = replacement.end;
	}
	out += text.slice(last);
	return { text: out, cursor: Math.max(0, Math.min(cursorOut, out.length)) };
}

export function expandChips(text: string, images: ReadonlyMap<number, string>): string {
	return text.replace(new RegExp(CHIP.source, "g"), (chip, id: string) => images.get(Number(id)) ?? chip);
}

/** Hide clipboard paths in a transcript. Numbering starts at 1 for that message. */
export function hideClipboardPaths(markdown: string): string {
	let n = 0;
	return markdown.replace(new RegExp(CLIPBOARD_IMAGE.source, "gi"), (match, prefix: string) => {
		n += 1;
		return `${prefix}[img ${n}]`;
	});
}

export function chipSpan(line: string, col: number): { start: number; end: number } | undefined {
	for (const match of line.matchAll(new RegExp(CHIP.source, "g"))) {
		if (match.index === undefined) continue;
		const start = match.index;
		const end = start + match[0].length;
		if (col >= start && col <= end) return { start, end };
	}
	return undefined;
}

export function offsetOf(lines: readonly string[], line: number, col: number): number {
	let offset = 0;
	const last = Math.min(line, lines.length);
	for (let i = 0; i < last; i++) offset += (lines[i]?.length ?? 0) + 1;
	return offset + col;
}

export function positionOf(text: string, offset: number): { line: number; col: number } {
	const bounded = Math.max(0, Math.min(offset, text.length));
	if (bounded === 0) return { line: 0, col: 0 };
	const line = text.slice(0, bounded).split("\n").length - 1;
	const newline = text.lastIndexOf("\n", bounded - 1);
	const col = newline === -1 ? bounded : bounded - newline - 1;
	return { line, col };
}
