import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtensionAPI, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { CombinedAutocompleteProvider, type EditorTheme, getKeybindings, type TUI } from "@earendil-works/pi-tui";
import { ImageChipEditor } from "../extensions/image-chips/editor.ts";
import extension from "../extensions/image-chips/index.ts";
import { missingEditorInternals } from "../extensions/image-chips/internals.ts";
import { chipSpans, expand, hideClipboardPaths, normalize } from "../extensions/image-chips/paths.ts";

const REX = "/var/folders/ab/xyz/T/rex-clipboard-6F1E2D3C-AAAA-BBBB-CCCC-1234567890AB.png";
const PI = "/var/folders/ab/xyz/T/pi-clipboard-0b1c2d3e-aaaa-bbbb-cccc-1234567890ab.png";

const KEY = {
	left: "\x1b[D",
	right: "\x1b[C",
	up: "\x1b[A",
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
	jump: "\x1d",
};

/** Editor chips use a no-break space. Tests read them with a normal space. */
const shown = (text: string) => text.replaceAll(" ", " ");

function newEditor() {
	const tui = { requestRender() {}, terminal: { rows: 40, columns: 80 } } as unknown as TUI;
	const theme: EditorTheme = { borderColor: (s) => s, selectList: {} as EditorTheme["selectList"] };
	const editor = new ImageChipEditor(tui, theme, getKeybindings() as KeybindingsManager);
	assert.deepEqual(editor.missing, []);
	const submitted: string[] = [];
	// Pi assigns onSubmit after the factory returns, then adds what was sent to history.
	editor.onSubmit = (text) => {
		submitted.push(text);
		editor.addToHistory(text);
	};
	editor.render(80);
	return { editor, submitted };
}

const type = (editor: ImageChipEditor, text: string) => {
	for (const ch of text) editor.handleInput(ch);
};
const paste = (editor: ImageChipEditor, text: string) => editor.handleInput(`\x1b[200~${text}\x1b[201~`);
const caret = (editor: ImageChipEditor) => {
	const { line, col } = editor.getCursor();
	const text = shown(editor.getLines()[line] ?? "");
	return `${text.slice(0, col)}|${text.slice(col)}`;
};
const text = (editor: ImageChipEditor) => shown(editor.getText());

describe("chip text", () => {
	it("round-trips paths and keeps the cursor after the chip", () => {
		const input = `a ${REX} b ${PI}`;
		const out = normalize(input, 2 + REX.length, {});
		assert.equal(shown(out.text), "a [Image #1] b [Image #2]");
		assert.equal(out.cursor, "a [Image #1]".length);
		assert.deepEqual(out.table, { 1: REX, 2: PI });
		assert.equal(expand(out.text, out.table), input);
	});

	it("moves a cursor inside a path to the end of its chip", () => {
		const out = normalize(`x ${REX} y`, 5, {});
		assert.deepEqual({ text: shown(out.text), cursor: out.cursor }, { text: "x [Image #1] y", cursor: "x [Image #1]".length });
	});

	it("numbers chips in reading order", () => {
		const out = normalize("[Image\u00a0#7] then [Image\u00a0#3]", 0, { 3: PI, 7: REX });
		assert.equal(shown(out.text), "[Image #1] then [Image #2]");
		assert.deepEqual(out.table, { 1: REX, 2: PI });
	});

	it("never treats [Image #N] with a normal space as a chip", () => {
		const { text, table } = normalize(REX, 0, {});
		assert.equal(expand(`${text} [Image #1]`, table), `${REX} [Image #1]`);
		assert.deepEqual(chipSpans(`[Image #1]${text}`, table), [{ start: 10, end: 20 }]);
	});

	it("leaves other image paths alone", () => {
		const input = `/tmp/screenshot.png and ~/rex-clipboard-x.png and https://host/rex-clipboard-x.png and file://${REX} and docs${REX}`;
		assert.equal(normalize(input, 0, {}).text, input);
	});

	it("hides paths in user messages, numbered per message with plain text", () => {
		assert.equal(hideClipboardPaths(`look ${REX} and "${PI}"`), 'look [Image #1] and "[Image #2]"');
	});
});

describe("ImageChipEditor", () => {
	it("shows a pasted path as a chip and submits the real path", () => {
		const { editor, submitted } = newEditor();
		type(editor, "look ");
		paste(editor, REX);
		assert.equal(caret(editor), "look [Image #1]|");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`look ${REX}`]);
	});

	it("draws chips in cyan, but not typed [Image #1] text", () => {
		const { editor } = newEditor();
		type(editor, "a [Image #1] ");
		paste(editor, REX);
		type(editor, " b");
		const line = editor.render(80).find((l) => l.includes("a [Image")) ?? "";
		assert.ok(line.includes("a [Image #1] \x1b[36m[Image #1]\x1b[39m b"), JSON.stringify(line));
	});

	it("chips a path pasted right after punctuation, where Pi adds no space", () => {
		for (const mark of [":", ",", "=", ";", "!", "?", ">", "[", "{", "."]) {
			const { editor, submitted } = newEditor();
			type(editor, `topics${mark}`);
			paste(editor, REX);
			assert.equal(caret(editor), `topics${mark}[Image #1]|`, mark);
			editor.handleInput(KEY.enter);
			assert.deepEqual(submitted, [`topics${mark}${REX}`], mark);
			assert.equal(hideClipboardPaths(submitted[0] ?? ""), `topics${mark}[Image #1]`, mark);
		}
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

	it("numbers chips from 1 in every message, like the transcript", () => {
		const { editor } = newEditor();
		paste(editor, REX);
		editor.handleInput(KEY.enter);
		paste(editor, PI);
		assert.equal(text(editor), "[Image #1]");
		assert.equal(editor.getExpandedText(), PI);
	});

	it("sends typed or copied [Image #1] as typed, even next to a real chip", () => {
		const { editor, submitted } = newEditor();
		paste(editor, PI);
		type(editor, " see [Image #1]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`${PI} see [Image #1]`]);
	});

	it("deletes a chip as one unit with backspace, delete, ctrl+w and alt+d", () => {
		// After the chip: "see [Image #1]| now". Before it: "see |[Image #1] now".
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
			assert.equal(caret(editor), beforeChip ? "see |[Image #1] now" : "see [Image #1]| now");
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
		editor.handleInput(KEY.up);
		editor.handleInput(KEY.home);
		for (let i = 0; i < 5; i++) editor.handleInput(KEY.right);
		editor.handleInput(KEY.down); // column 5 is inside "[Image #1]" on line 2
		assert.ok(["x |[Image #1]", "x [Image #1]|"].includes(caret(editor)), caret(editor));
		editor.handleInput(KEY.end);
		editor.handleInput(KEY.altLeft);
		assert.equal(caret(editor), "x |[Image #1]");
		editor.handleInput(KEY.altRight);
		assert.equal(caret(editor), "x [Image #1]|");
		editor.handleInput(KEY.home);
		editor.handleInput(KEY.jump);
		editor.handleInput("g"); // jump to the "g" inside the chip
		assert.equal(caret(editor), "x [Image #1]|");
	});

	it("a mouse click inside a chip puts the cursor at its edge", () => {
		const { editor } = newEditor();
		editor.setText(`ab ${REX} cd`);
		editor.render(80);
		const event = { type: "click", button: "left", x: 6, y: 1, screenX: 6, screenY: 1, width: 80, height: 3, shift: false, alt: false, ctrl: false };
		editor.handleMouse(event as unknown as Parameters<ImageChipEditor["handleMouse"]>[0]);
		assert.equal(caret(editor), "ab |[Image #1] cd");
	});

	it("does not split a chip when the line wraps", () => {
		const { editor } = newEditor();
		editor.setText(`aaaaaaaaaaaaaaa ${REX} bbb`);
		const rendered = editor.render(24).map(shown).join("\n");
		assert.match(rendered, /\[Image #1\]/);
	});

	it("several screenshots pasted in a row are sent as separate paths", () => {
		const { editor, submitted } = newEditor();
		const third = "/var/folders/ab/xyz/T/rex-clipboard-THIRD.png";
		paste(editor, REX);
		paste(editor, PI);
		editor.insertTextAtCursor(third); // Pi's Ctrl+V inserts with no space
		assert.equal(caret(editor), "[Image #1] [Image #2] [Image #3]|");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`${REX} ${PI} ${third}`]);
	});

	it("chips that touch still send separate paths", () => {
		const { editor, submitted } = newEditor();
		paste(editor, REX);
		paste(editor, PI);
		editor.handleInput(KEY.left);
		editor.handleInput(KEY.backspace); // delete the space between them
		assert.equal(caret(editor), "[Image #1]|[Image #2]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`${REX} ${PI}`]);
	});

	it("treats each chip as its own unit", () => {
		const { editor, submitted } = newEditor();
		paste(editor, REX);
		paste(editor, PI);
		editor.handleInput(KEY.left);
		assert.equal(caret(editor), "[Image #1] |[Image #2]");
		editor.handleInput(KEY.right);
		assert.equal(caret(editor), "[Image #1] [Image #2]|");
		editor.handleInput(KEY.left);
		editor.handleInput(KEY.del);
		assert.equal(caret(editor), "[Image #1] |");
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
		assert.equal(text(editor), "see [Image #1] now");
	});

	it("collapses text set from outside and keeps getExpandedText real", () => {
		const { editor } = newEditor();
		editor.setText(`restore ${REX}`);
		assert.equal(text(editor), "restore [Image #1]");
		assert.equal(editor.getExpandedText(), `restore ${REX}`);
	});

	it("history recall shows chips and sends the real path", () => {
		const { editor, submitted } = newEditor();
		editor.addToHistory(`old ${PI}`);
		editor.handleInput(KEY.up);
		assert.equal(text(editor), "old [Image #1]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`old ${PI}`]);
	});

	it("the same prompt sent twice is kept once in history", () => {
		const { editor } = newEditor();
		paste(editor, PI);
		editor.handleInput(KEY.enter);
		type(editor, "other");
		editor.handleInput(KEY.enter);
		paste(editor, PI);
		editor.handleInput(KEY.enter);
		editor.handleInput(KEY.up);
		assert.equal(text(editor), "[Image #1]");
		editor.handleInput(KEY.up);
		assert.equal(text(editor), "other");
		editor.handleInput(KEY.up);
		assert.equal(text(editor), "other", "no third entry");
	});

	it("a paste while autocomplete is open still becomes a chip", async () => {
		const { editor } = newEditor();
		editor.setAutocompleteProvider(new CombinedAutocompleteProvider([{ name: "model", description: "Pick a model" }], "/tmp"));
		type(editor, "/mo");
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.ok(editor.isShowingAutocomplete(), "autocomplete should be open");
		paste(editor, ` ${REX}`);
		assert.equal(text(editor), "/mo [Image #1]");
		assert.equal(editor.getExpandedText(), `/mo ${REX}`);
	});
	it("numbers chips 1, 2, 3 in order, even after deleting some", () => {
		const { editor, submitted } = newEditor();
		const third = "/var/folders/ab/xyz/T/rex-clipboard-THIRD.png";
		paste(editor, REX);
		paste(editor, PI);
		editor.handleInput(KEY.backspace);
		editor.handleInput(KEY.backspace);
		editor.handleInput(KEY.backspace);
		assert.equal(text(editor), "");
		paste(editor, REX);
		paste(editor, PI);
		paste(editor, third);
		assert.equal(text(editor), "[Image #1] [Image #2] [Image #3]");
		editor.handleInput(KEY.home);
		editor.handleInput(KEY.del); // delete the first chip
		assert.equal(text(editor), " [Image #1] [Image #2]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`${PI} ${third}`]);
	});

	it("undo after renumbering brings back the right images", () => {
		const { editor, submitted } = newEditor();
		paste(editor, REX);
		paste(editor, PI);
		editor.handleInput(KEY.home);
		editor.handleInput(KEY.del);
		assert.equal(text(editor), " [Image #1]");
		assert.equal(editor.getExpandedText(), ` ${PI}`);
		editor.handleInput(KEY.undo);
		assert.equal(text(editor), "[Image #1] [Image #2]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`${REX} ${PI}`]);
	});

	it("ctrl+w then ctrl+y brings back the same image, even after other pastes", () => {
		const { editor, submitted } = newEditor();
		type(editor, "a ");
		paste(editor, REX);
		editor.handleInput(KEY.ctrlW);
		assert.equal(text(editor), "a ");
		paste(editor, PI);
		type(editor, " ");
		editor.handleInput("\x19"); // ctrl+y
		editor.handleInput(KEY.end);
		assert.equal(text(editor), "a [Image #1] [Image #2]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [`a ${PI} ${REX}`]);
	});

	it("leaving history browsing restores the draft's chips", () => {
		const { editor, submitted } = newEditor();
		editor.addToHistory(`old ${PI}`);
		paste(editor, REX);
		editor.handleInput(KEY.up); // to the start of the line
		editor.handleInput(KEY.up); // into history
		assert.equal(text(editor), "old [Image #1]");
		editor.handleInput(KEY.down);
		assert.equal(text(editor), "[Image #1]");
		editor.handleInput(KEY.enter);
		assert.deepEqual(submitted, [REX]);
	});
});

describe("extension", () => {
	function load(previous?: object) {
		const notes: string[] = [];
		let factory: object | undefined;
		let start: ((event: unknown, ctx: unknown) => void) | undefined;
		const pi = {
			on: (name: string, handler: (event: unknown, ctx: unknown) => void) => {
				if (name === "session_start") start = handler;
			},
			registerMarkdownTransformer: () => {},
		};
		extension(pi as unknown as ExtensionAPI);
		const ui = {
			getEditorComponent: () => previous,
			setEditorComponent: (next: object) => {
				factory = next;
			},
			notify: (message: string) => notes.push(message),
		};
		start?.({}, { ui });
		return { notes, factory };
	}

	it("warns when it replaces another extension's editor, not its own", () => {
		assert.equal(load(() => undefined).notes.length, 1);
		const first = load();
		assert.deepEqual(first.notes, []);
		assert.deepEqual(load(first.factory).notes, [], "reload does not warn");
	});

	it("reports the Pi internals it needs when they are missing", () => {
		assert.deepEqual(missingEditorInternals({}), ["state", "setCursorCol", "segment", "onSubmit", "killRing", "lastAction"]);
	});
});
