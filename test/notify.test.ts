import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { appleString, isFocused, message, type Run, sendDesktop, soundFile } from "../extensions/notify/backend.ts";
import { type Config, defaults, isQuiet, loadConfig, parseConfig } from "../extensions/notify/config.ts";
import { type Dependencies, registerNotify } from "../extensions/notify/index.ts";

type Handler = (event: unknown, ctx: ExtensionContext) => unknown;
type Command = { handler: (args: string, ctx: ExtensionContext) => Promise<void>; getArgumentCompletions?: (p: string) => unknown };

/** Pi with the events notify listens to, a UI that records notify() calls, and fake delivery. */
function setup(overrides: Partial<Dependencies> = {}, mode: ExtensionContext["mode"] = "tui") {
	const handlers = new Map<string, Handler[]>();
	const commands = new Map<string, Command>();
	const pi = {
		on(name: string, handler: Handler) {
			handlers.set(name, [...(handlers.get(name) ?? []), handler]);
		},
		registerCommand(name: string, command: Command) {
			commands.set(name, command);
		},
	} as unknown as ExtensionAPI;
	const sent: { kind: string; sound: unknown; cwd: string }[] = [];
	const shown: { text: string; level: string }[] = [];
	const ctx = {
		mode,
		hasUI: true,
		cwd: "/Users/me/projects/secret-app",
		ui: { notify: (text: string, level: string) => shown.push({ text, level }) },
	} as unknown as ExtensionContext;
	registerNotify(pi, {
		load: async () => defaults(),
		send: async (kind, sound, cwd) => void sent.push({ kind, sound, cwd }),
		focused: async () => false,
		now: () => new Date(2026, 0, 1, 12, 0),
		platform: "darwin",
		...overrides,
	});
	const settle = () => new Promise((resolve) => setImmediate(resolve));
	const emit = async (name: string, event: Record<string, unknown> = {}) => {
		for (const handler of handlers.get(name) ?? []) await handler({ type: name, ...event }, ctx);
		await settle();
	};
	const run = async (outcome = "completed", aborted = false) => {
		await emit("agent_start");
		await emit("agent_before_settle", { outcome });
		await emit("agent_settled", { aborted });
	};
	const command = async (args: string) => {
		await commands.get("notify")?.handler(args, ctx);
		await settle();
	};
	return { emit, run, command, commands, sent, shown, kinds: () => sent.map((s) => s.kind) };
}

describe("notify: when it alerts", () => {
	it("a finished run plays the done sound with only the folder name", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.run();
		assert.deepEqual(t.sent, [{ kind: "done", sound: "Glass", cwd: "/Users/me/projects/secret-app" }]);
	});

	it("an error run alerts as error", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.run("error");
		assert.deepEqual(t.kinds(), ["error"]);
	});

	it("aborted runs are silent", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.run("completed", true);
		await t.run("aborted");
		assert.deepEqual(t.kinds(), []);
	});

	it("a settle without a run (startup, /reload) is silent", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("agent_settled", { aborted: false });
		assert.deepEqual(t.kinds(), []);
	});

	it("uses the outcome from agent_before_settle, so a retried error that recovered is done", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("agent_start");
		await t.emit("agent_before_settle", { outcome: "error" });
		await t.emit("agent_before_settle", { outcome: "completed" });
		await t.emit("agent_settled", { aborted: false });
		assert.deepEqual(t.kinds(), ["done"]);
	});

	it("dialogs during a run alert: confirm as permission, others as question", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("agent_start");
		await t.emit("ui_prompt_start", { kind: "confirm" });
		await t.emit("ui_prompt_start", { kind: "select" });
		await t.emit("ui_prompt_start", { kind: "input" });
		assert.deepEqual(t.kinds(), ["permission", "question", "question"]);
	});

	it("dialogs outside a run are silent", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("ui_prompt_start", { kind: "confirm" });
		await t.run();
		await t.emit("ui_prompt_start", { kind: "select" });
		assert.deepEqual(t.kinds(), ["done"]);
	});

	it("a question tool alerts once, and its own dialog does not alert again", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("agent_start");
		await t.emit("tool_call", { toolName: "bash", toolCallId: "a" });
		await t.emit("tool_call", { toolName: "mcp__pstack__ask_user_question", toolCallId: "b" });
		await t.emit("tool_call", { toolName: "mcp__pstack__ask_user_question", toolCallId: "b" });
		await t.emit("ui_prompt_start", { kind: "select" });
		await t.emit("tool_result", { toolCallId: "b" });
		await t.emit("ui_prompt_start", { kind: "select" });
		await t.emit("tool_call", { toolName: "question", toolCallId: "c" });
		assert.deepEqual(t.kinds(), ["question", "question", "question"]);
	});

	it("tool names that only contain 'question' do not alert", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("agent_start");
		await t.emit("tool_call", { toolName: "questionnaire", toolCallId: "a" });
		await t.emit("tool_call", { toolName: "my_question_log", toolCallId: "b" });
		assert.deepEqual(t.kinds(), []);
	});

	it("only interactive sessions alert", async () => {
		for (const mode of ["print", "json", "rpc"] as const) {
			const t = setup({}, mode);
			await t.emit("session_start");
			await t.run();
			await t.emit("agent_start");
			await t.emit("ui_prompt_start", { kind: "confirm" });
			assert.deepEqual(t.kinds(), [], mode);
		}
	});

	it("nothing after session_shutdown", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.emit("agent_start");
		await t.emit("session_shutdown");
		await t.emit("agent_settled", { aborted: false });
		assert.deepEqual(t.kinds(), []);
	});

	it("off on other platforms, with one warning", async () => {
		const t = setup({ platform: "linux" });
		await t.emit("session_start");
		await t.run();
		await t.command("test");
		assert.deepEqual(t.kinds(), []);
		assert.equal(t.shown.filter((s) => s.text.includes("macOS only")).length, 2);
	});
});

describe("notify: focus and quiet hours", () => {
	it("a focused pane silences done and error, never questions or permission", async () => {
		const t = setup({ focused: async () => true });
		await t.emit("session_start");
		await t.run();
		await t.run("error");
		await t.emit("agent_start");
		await t.emit("ui_prompt_start", { kind: "confirm" });
		await t.emit("ui_prompt_start", { kind: "select" });
		assert.deepEqual(t.kinds(), ["permission", "question"]);
	});

	it("suppressWhenFocused false alerts while focused", async () => {
		const t = setup({ focused: async () => true, load: async () => parseConfig({ suppressWhenFocused: false }) });
		await t.emit("session_start");
		await t.run();
		assert.deepEqual(t.kinds(), ["done"]);
	});

	it("a failing focus check alerts and warns once", async () => {
		const t = setup({
			focused: async () => {
				throw new Error("no rex");
			},
		});
		await t.emit("session_start");
		await t.run();
		await t.run();
		assert.deepEqual(t.kinds(), ["done", "done"]);
		assert.equal(t.shown.filter((s) => s.level === "warning").length, 1);
	});

	it("quiet hours silence everything, questions too", async () => {
		const load = async () => parseConfig({ quietHours: { enabled: true, start: "11:00", end: "13:00" } });
		const t = setup({ load });
		await t.emit("session_start");
		await t.run();
		await t.emit("agent_start");
		await t.emit("ui_prompt_start", { kind: "confirm" });
		assert.deepEqual(t.kinds(), []);
	});

	it("a failing banner warns once and never throws into Pi", async () => {
		const t = setup({
			send: async () => {
				throw new Error("osascript failed");
			},
		});
		await t.emit("session_start");
		await t.run();
		await t.run();
		assert.equal(t.shown.filter((s) => s.level === "warning").length, 1);
	});
});

describe("notify: config", () => {
	it("an invalid config turns notifications off and says why", async () => {
		const t = setup({ load: async () => parseConfig({ enabld: true }) });
		await t.emit("session_start");
		await t.run();
		assert.deepEqual(t.kinds(), []);
		assert.match(t.shown[0]?.text ?? "", /invalid \(unknown key "enabld"\); notifications are off/);
	});

	it("missing keys keep their defaults; a permission override leaves question alone", () => {
		const config = parseConfig({ sounds: { permission: "Hero", error: false } });
		assert.deepEqual(config.sounds, { done: "Glass", error: false, permission: "Hero", question: "Ping" });
		assert.equal(config.enabled, true);
		assert.equal(config.suppressWhenFocused, true);
	});

	it("rejects wrong types, unknown keys and bad times", () => {
		const bad: unknown[] = [
			[],
			null,
			{ enabled: "yes" },
			{ sounds: { done: "" } },
			{ sounds: { idle: "Glass" } },
			{ sounds: { done: 1 } },
			{ quietHours: { start: "7:00" } },
			{ quietHours: { end: "24:00" } },
			{ quietHours: { enabled: 1 } },
			{ quietHours: { from: "22:00" } },
		];
		for (const value of bad) assert.throws(() => parseConfig(value), JSON.stringify(value));
	});

	it("a missing file gives the defaults; broken JSON throws", async () => {
		assert.deepEqual(await loadConfig("/nonexistent/pi-notify.json"), defaults());
		const { mkdtemp, writeFile } = await import("node:fs/promises");
		const { tmpdir } = await import("node:os");
		const dir = await mkdtemp(`${tmpdir()}/notify-test-`);
		await writeFile(`${dir}/c.json`, "{ nope");
		await assert.rejects(loadConfig(`${dir}/c.json`));
		await writeFile(`${dir}/c.json`, JSON.stringify({ enabled: false }));
		assert.equal((await loadConfig(`${dir}/c.json`)).enabled, false);
	});

	it("quiet hours include start, exclude end, and cross midnight", () => {
		const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);
		const night: Config = parseConfig({ quietHours: { enabled: true, start: "22:00", end: "08:00" } });
		assert.equal(isQuiet(night, at(21, 59)), false);
		assert.equal(isQuiet(night, at(22)), true);
		assert.equal(isQuiet(night, at(3)), true);
		assert.equal(isQuiet(night, at(7, 59)), true);
		assert.equal(isQuiet(night, at(8)), false);
		const day = parseConfig({ quietHours: { enabled: true, start: "09:00", end: "17:00" } });
		assert.equal(isQuiet(day, at(8, 59)), false);
		assert.equal(isQuiet(day, at(12)), true);
		assert.equal(isQuiet(day, at(17)), false);
		assert.equal(isQuiet(parseConfig({ quietHours: { enabled: true, start: "10:00", end: "10:00" } }), at(10)), false);
		assert.equal(isQuiet(parseConfig({ quietHours: { start: "00:00", end: "23:59" } }), at(12)), false);
	});
});

describe("notify: /notify", () => {
	it("off silences runs, on brings them back", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.command("off");
		await t.run();
		await t.command("on");
		await t.run();
		assert.deepEqual(t.kinds(), ["done"]);
	});

	it("test sends each kind, even when off or in quiet hours", async () => {
		const load = async () => parseConfig({ enabled: false, quietHours: { enabled: true, start: "00:00", end: "23:59" } });
		const t = setup({ load, focused: async () => true });
		await t.emit("session_start");
		await t.command("test");
		await t.command("test error");
		await t.command("test permission");
		await t.command("test question");
		assert.deepEqual(t.kinds(), ["done", "error", "permission", "question"]);
		assert.equal(t.shown.filter((s) => s.text.startsWith("notify: sent")).length, 4);
	});

	it("a failed test shows the error", async () => {
		const t = setup({
			send: async () => {
				throw new Error("afplay failed (1)");
			},
		});
		await t.emit("session_start");
		await t.command("test");
		await t.command("test");
		assert.equal(t.shown.filter((s) => s.text === "notify: done test failed: afplay failed (1)").length, 2);
	});

	it("status reports state and config path; bad arguments show usage", async () => {
		const t = setup();
		await t.emit("session_start");
		await t.command("");
		await t.command("off");
		await t.command("status");
		for (const args of ["test idle", "test done extra", "off now", "loud"]) await t.command(args);
		const texts = t.shown.map((s) => s.text);
		assert.match(texts[0] ?? "", /^notify: on · secret-app · config .*pi-notify\.json$/);
		assert.match(texts[2] ?? "", /^notify: off · /);
		assert.equal(texts.filter((s) => s.startsWith("Usage: /notify")).length, 4);
		assert.deepEqual(t.kinds(), []);
	});

	it("completes its arguments", () => {
		const t = setup();
		const complete = t.commands.get("notify")?.getArgumentCompletions;
		assert.deepEqual(
			(complete?.("test e") as { value: string }[]).map((i) => i.value),
			["test error"],
		);
		assert.equal(complete?.("zzz"), null);
	});
});

describe("notify: macOS delivery", () => {
	function recorder(replies: Record<string, string> = {}) {
		const calls: string[][] = [];
		const run: Run = async (command, args) => {
			calls.push([command, ...args]);
			const key = Object.keys(replies).find((k) => [command, ...args].join(" ").includes(k));
			if (key === undefined) return "";
			return replies[key] ?? "";
		};
		return { calls, run };
	}

	it("shows a banner and plays a system sound by name", async () => {
		const r = recorder();
		await sendDesktop("done", "Glass", "/Users/me/projects/app", r.run);
		assert.deepEqual(r.calls, [
			["osascript", "-e", 'display notification "app: Task finished" with title "Pi · Ready for review"'],
			["afplay", "/System/Library/Sounds/Glass.aiff"],
		]);
	});

	it("plays an absolute path as given, and nothing for false", async () => {
		const r = recorder();
		await sendDesktop("error", "/Users/me/sounds/oops.wav", "/x", r.run);
		await sendDesktop("question", false, "/x", r.run);
		assert.deepEqual(
			r.calls.filter((c) => c[0] === "afplay"),
			[["afplay", "/Users/me/sounds/oops.wav"]],
		);
		assert.equal(soundFile(false), undefined);
	});

	it("escapes the folder name inside the AppleScript string", () => {
		assert.equal(appleString('a "b" \\ c\nd'), '"a \\"b\\" \\\\ c d"');
		assert.equal(message("done", '/tmp/we"ird').body, 'we"ird: Task finished');
		assert.equal(message("done", "/").body, "Pi: Task finished");
	});

	const VIEW = (active: string, focused: string) =>
		JSON.stringify({
			active_window_id: active,
			windows: [
				{ window_id: "window:pi", focused_block_id: focused },
				{ window_id: "window:other", focused_block_id: "block:x" },
			],
		});
	const INSPECT = JSON.stringify({ session_id: "session:1", block: { window_id: "window:pi" } });
	const env = { REX_BLOCK: "block:pi" };

	it("in Rex, focused only when Rex is in front and Pi's pane is the focused pane of the active window", async () => {
		const cases: [string, string, string, boolean][] = [
			["Rex", "window:pi", "block:pi", true],
			["Rex", "window:pi", "block:claude", false],
			["Rex", "window:other", "block:pi", false],
			["Safari", "window:pi", "block:pi", false],
		];
		for (const [front, active, focused, expected] of cases) {
			const r = recorder({ "System Events": front, "block inspect": INSPECT, "session.view": VIEW(active, focused) });
			assert.equal(await isFocused(env, r.run), expected, `${front} ${active} ${focused}`);
		}
	});

	it("asks Rex about this pane's own session", async () => {
		const r = recorder({ "System Events": "Rex", "block inspect": INSPECT, "session.view": VIEW("window:pi", "block:pi") });
		await isFocused(env, r.run);
		assert.deepEqual(r.calls.slice(1), [
			["rex", "block", "inspect", "--json", "block:pi"],
			["rex", "api", "call", "session.view", '{"session_id":"session:1"}'],
		]);
	});

	it("a broken Rex reply throws, so the caller notifies", async () => {
		const r = recorder({ "System Events": "Rex", "block inspect": "not json" });
		await assert.rejects(isFocused(env, r.run));
	});

	it("outside Rex, checks the terminal app; unknown terminals count as not focused without asking", async () => {
		const r = recorder({ "System Events": "Ghostty" });
		assert.equal(await isFocused({ TERM_PROGRAM: "ghostty" }, r.run), true);
		assert.equal(await isFocused({ TERM_PROGRAM: "Apple_Terminal" }, r.run), false);
		const none = recorder();
		assert.equal(await isFocused({ TERM_PROGRAM: "mystery" }, none.run), false);
		assert.deepEqual(none.calls, []);
	});
});
