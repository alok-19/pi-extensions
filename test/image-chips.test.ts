import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type EditorTheme, getKeybindings, type TUI } from "@earendil-works/pi-tui";
import { ImageChipEditor } from "../extensions/image-chips/editor.ts";
import { ChipStore, hideClipboardPaths } from "../extensions/image-chips/paths.ts";

const REX = "/var/folders/ab/xyz/T/rex-clipboard-6F1E2D3C-AAAA-BBBB-CCCC-1234567890AB.png";
const PI = "/var/folders/ab/xyz/T/pi-clipboard-0b1c2d3e-aaaa-bbbb-cccc-1234567890ab.png";

const KEY = {
	left: "\x1b[D",
	right: "\x1b[C",
	down: "\x1b[B",
	backspace: "\x7f",
	del: "\x1b[3~",
	altLeft: "\x1bb",
	altRight: "\x1bf",
	altD: "\x1bd",
	ctrlW: "\x17",
	enter: "\r",
	undo: "\x1f",
	home: "\x01",
	end: "\x05",
};

function newEditor() {
	const tui = { requestRender() {}, terminal: { rows: 40, columns: 80 } } as unknown as TUI;
	const theme: EditorTheme = { borderColor: (s) => s, selectList: {} as EditorTheme["selectList"] };
	const editor = new ImageChipEditor(tui, theme, getKeybindings() as KeybindingsManager);
	assert.deepEqual(editor.missing, []);
	const submitted: string[] = [];
	// Pi assigns onSubmit after the factory returns, like this.
	editor.onSubmit = (text) => submitted.push(text);
	editor.render(80);
	return { editor, submitted };
}

const type = (editor: ImageChipEditor, text: string) => {
	for (const ch of text) editor.handleInput(ch);
};
const paste = (editor: ImageChipEditor, text: string) => editor.handleInput(`\x1b[200~${text}\x1b[201~`);
const caret = (editor: ImageChipEditor) => {
	const { line, col } = editor.getCursor();
	const text = editor.getLines()[line] ?? "";
	return `${text.slice(0, col)}|${text.slice(col)}`;
};

describe("ChipStore", () => {
	it("round-trips paths and keeps the cursor after the chip", () => {
		const chips = new ChipStore();
		const text = `a ${REX} b ${PI}`;
		const out = chips.collapse(text, 2 + REX.length);
		assert.equal(out.text, "a [img 1] b [img 2]");
		assert.equal(out.cursor, "a [img 1]".length);
		assert.equal(chips.expand(out.text), text);
	});

	it("moves a cursor inside a path to the end of its chip", () => {
		const chips = new ChipStore();
		assert.deepEqual(chips.collapse(`x ${REX} y`, 5), { text: "x [img 1] y", cursor: "x [img 1]".length });
	});

	it("leaves [img N] it did not create alone", () => {
		const chips = new ChipStore();
		chips.collapse(REX);
		assert.equal(chips.expand("see [img 1] and [img 7]"), `see ${REX} and [img 7]`);
		assert.deepEqual(chips.spans("[img 7][img 1]"), [{ start: 7, end: 14 }]);
	});

	it("leaves other image paths alone", () => {
		const chips = new ChipStore();
		const text = "/tmp/screenshot.png and ~/rex-clipboard-x.png";
		assert.equal(chips.collapse(text).text, text);
	});

	it("hides paths in the transcript, numbered per message", () => {
		assert.equal(hideClipboardPaths(`look ${REX} and "${PI}"`), 'look [img 1] and "[img 2]"');
	});
});

describe("ImageChipEditor", () => {
	it("shows a pasted path as a chip and submits the real path", () => {
		const { editor, submitted } = newEditor();
		type(editor, "look ");
		paste(editor, REX);
		assert.equal(caret(editor), "look [img 1]|");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`look ${REX}`]);
	});

	it("submits the real path for bash and slash commands", () => {
		const { editor, submitted } = newEditor();
		type(editor, "!file ");
		paste(editor, REX);
		editor.handleInput(KEY.enter);
		type(editor, "/mycmd ");
		editor.insertTextAtCursor(PI);
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`!file ${REX}`, `/mycmd ${PI}`]);
	});

	it("deletes a chip as one unit with backspace, delete, ctrl+w and alt+d", () => {
		// After the chip: "see [img 1]| now". Before it: "see |[img 1] now".
		for (const [beforeChip, key] of [
			[false, KEY.backspace],
			[false, KEY.ctrlW],
			[true, KEY.del],
			[true, KEY.altD],
		] as const) {
			const { editor } = newEditor();
			type(editor, "see ");
			paste(editor, PI);
			type(editor, " now");
			for (let i = 0; i < 4; i++) editor.handleInput(KEY.left);
			if (beforeChip) editor.handleInput(KEY.left);
			assert.equal(caret(editor), beforeChip ? "see |[img 1] now" : "see [img 1]| now");
			editor.handleInput(key);
			assert.equal(caret(editor), "see | now", `key ${JSON.stringify(key)}`);
		}
	});

	it("ctrl+w after a space removes the whole chip", () => {
		const { editor } = newEditor();
		type(editor, "see ");
		paste(editor, PI);
		type(editor, " ");
		editor.handleInput(KEY.ctrlW);
		assert.equal(caret(editor), "see |");
	});

	it("never leaves the cursor inside a chip", () => {
		const { editor } = newEditor();
		editor.setText(`abcdefghij\nx ${REX}`);
		editor.handleInput("\x1b[A"); // up, to the end of line 1
		editor.handleInput(KEY.home);
		for (let i = 0; i < 5; i++) editor.handleInput(KEY.right);
		editor.handleInput(KEY.down); // column 5 is inside "[img 1]" on line 2
		assert.ok(["x |[img 1]", "x [img 1]|"].includes(caret(editor)), caret(editor));
		editor.handleInput(KEY.end);
		editor.handleInput(KEY.altLeft);
		assert.equal(caret(editor), "x |[img 1]");
		editor.handleInput(KEY.altRight);
		assert.equal(caret(editor), "x [img 1]|");
		editor.handleInput("\x1d"); // ctrl+] jump to the next "g"
		editor.handleInput(KEY.home);
		editor.handleInput("\x1d");
		editor.handleInput("g");
		assert.equal(caret(editor), "x [img 1]|");
	});

	it("treats adjacent chips as two units", () => {
		const { editor, submitted } = newEditor();
		paste(editor, REX);
		editor.insertTextAtCursor(PI);
		assert.equal(caret(editor), "[img 1][img 2]|");
		editor.handleInput(KEY.left);
		assert.equal(caret(editor), "[img 1]|[img 2]");
		editor.handleInput(KEY.right);
		assert.equal(caret(editor), "[img 1][img 2]|");
		editor.handleInput(KEY.left);
		editor.handleInput(KEY.del);
		assert.equal(caret(editor), "[img 1]|");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [REX]);
	});

	it("undo after deleting a chip brings back only the chip", () => {
		const { editor } = newEditor();
		type(editor, "see ");
		paste(editor, PI);
		type(editor, " now");
		for (let i = 0; i < 4; i++) editor.handleInput(KEY.left);
		editor.handleInput(KEY.backspace);
		editor.handleInput(KEY.undo);
		assert.equal(editor.getText(), "see [img 1] now");
	});

	it("collapses text set from outside and keeps getExpandedText real", () => {
		const { editor } = newEditor();
		editor.setText(`restore ${REX}`);
		assert.equal(editor.getText(), "restore [img 1]");
		assert.equal(editor.getExpandedText(), `restore ${REX}`);
	});

	it("history keeps chips that still expand", () => {
		const { editor, submitted } = newEditor();
		editor.addToHistory(`old ${PI}`);
		editor.handleInput("\x1b[A"); // up recalls history
		assert.equal(editor.getText(), "old [img 1]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`old ${PI}`]);
	});

	it("the same prompt added to history twice is kept once", () => {
		const { editor } = newEditor();
		editor.addToHistory(`old ${PI}`);
		editor.addToHistory(`other`);
		editor.addToHistory(`old ${PI}`);
		editor.handleInput("\x1b[A");
		assert.equal(editor.getText(), "old [img 1]");
		editor.handleInput("\x1b[A");
		assert.equal(editor.getText(), "other");
		editor.handleInput("\x1b[A");
		assert.equal(editor.getText(), "other", "no third entry");
	});

	it("does not expand typed [img N] that no paste created", () => {
		const { editor, submitted } = newEditor();
		type(editor, "about [img 1]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, ["about [img 1]"]);
	});
});
