/**
 * macOS banners and sounds when Pi needs you: a run finished or failed, or a dialog or question tool is waiting.
 * Silent while you are looking at this Pi's pane, for aborted runs, and outside interactive sessions.
 * Banners carry only the folder name and fixed text.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { basename } from "node:path";
import { isFocused, sendDesktop } from "./backend.ts";
import { type Config, configPath, defaults, isQuiet, KINDS, type Kind, loadConfig, type Sound } from "./config.ts";

export interface Dependencies {
	load: () => Promise<Config>;
	send: (kind: Kind, sound: Sound, cwd: string) => Promise<void>;
	focused: () => Promise<boolean>;
	now: () => Date;
	platform: NodeJS.Platform;
}

/** Tools that ask the user something, with or without a namespace, e.g. `ask_user_question` or `mcp__x__question`. */
const QUESTION_TOOL = /(?:^|__|[.:/])(?:ask_user_question|question)$/;

const USAGE = "Usage: /notify [status|on|off|test [done|error|permission|question]]";

export function registerNotify(pi: ExtensionAPI, overrides: Partial<Dependencies> = {}): void {
	const deps: Dependencies = {
		load: () => loadConfig(),
		send: (kind, sound, cwd) => sendDesktop(kind, sound, cwd),
		focused: () => isFocused(),
		now: () => new Date(),
		platform: process.platform,
		...overrides,
	};
	let config = defaults();
	let running = false;
	let outcome = "completed";
	let stopped = false;
	const warned = new Set<string>();
	/** Question tool calls that already alerted, so a dialog they open does not alert again. */
	const questionCalls = new Set<string>();

	function warn(ctx: ExtensionContext, text: string) {
		if (warned.has(text)) return;
		warned.add(text);
		if (ctx.hasUI) ctx.ui.notify(`notify: ${text}`, "warning");
	}

	/** Never throws and is never awaited by a Pi event, so a slow or failing banner cannot hold up the agent. */
	async function notify(kind: Kind, ctx: ExtensionContext, test = false): Promise<void> {
		if (stopped || ctx.mode !== "tui" || deps.platform !== "darwin") return;
		if (!test && (!config.enabled || isQuiet(config, deps.now()))) return;
		const urgent = kind === "question" || kind === "permission";
		if (!test && !urgent && config.suppressWhenFocused) {
			let focused = false;
			try {
				focused = await deps.focused();
			} catch {
				warn(ctx, "could not tell if this pane is focused, so notifying anyway.");
			}
			if (focused) return;
		}
		try {
			if (!stopped) await deps.send(kind, config.sounds[kind], ctx.cwd);
			if (test) ctx.ui.notify(`notify: sent a ${kind} test`, "info");
		} catch (error) {
			if (test) ctx.ui.notify(`notify: ${kind} test failed: ${(error as Error).message}`, "error");
			else warn(ctx, "a banner or sound failed. Run /notify test to see why.");
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		stopped = false;
		running = false;
		outcome = "completed";
		warned.clear();
		questionCalls.clear();
		if (deps.platform !== "darwin") {
			if (ctx.mode === "tui") warn(ctx, "macOS only; this extension does nothing here.");
			return;
		}
		try {
			config = await deps.load();
		} catch (error) {
			config = { ...defaults(), enabled: false };
			warn(ctx, `${configPath()} is invalid (${(error as Error).message}); notifications are off. Fix it and /reload.`);
		}
	});

	pi.on("agent_start", () => {
		running = true;
		outcome = "completed";
		questionCalls.clear();
	});

	// The final outcome is known here. agent_end can come before a retry or an automatic continuation.
	pi.on("agent_before_settle", (event) => {
		outcome = event.outcome;
	});

	pi.on("agent_settled", (event, ctx) => {
		const alert = running && !event.aborted && outcome !== "aborted";
		running = false;
		questionCalls.clear();
		if (alert) void notify(outcome === "error" ? "error" : "done", ctx);
	});

	pi.on("tool_call", (event, ctx) => {
		if (!running || !QUESTION_TOOL.test(event.toolName) || questionCalls.has(event.toolCallId)) return;
		questionCalls.add(event.toolCallId);
		void notify("question", ctx);
	});

	pi.on("tool_result", (event) => {
		questionCalls.delete(event.toolCallId);
	});

	pi.on("ui_prompt_start", (event, ctx) => {
		// Dialogs at startup, on /reload, or from a command you ran yourself need no alert.
		if (!running) return;
		if (event.kind === "confirm") return void notify("permission", ctx);
		if (questionCalls.size === 0) void notify("question", ctx);
	});

	pi.on("session_shutdown", () => {
		stopped = true;
		running = false;
		questionCalls.clear();
	});

	pi.registerCommand("notify", {
		description: "Desktop notifications: status, on, off, test [done|error|permission|question]",
		getArgumentCompletions: (prefix) => {
			const options = ["status", "on", "off", "test", ...KINDS.map((kind) => `test ${kind}`)];
			const items = options.filter((option) => option.startsWith(prefix)).map((value) => ({ value, label: value }));
			return items.length > 0 ? items : null;
		},
		handler: async (args, ctx) => {
			const [action = "status", ...rest] = args.trim().split(/\s+/).filter(Boolean);
			const kind = KINDS.find((k) => k === (rest[0] ?? "done"));
			if (deps.platform !== "darwin") {
				ctx.ui.notify("notify: macOS only.", "warning");
			} else if ((action === "on" || action === "off") && rest.length === 0) {
				config.enabled = action === "on";
				ctx.ui.notify(`notify: ${action} until /reload`, "info");
			} else if (action === "status" && rest.length === 0) {
				const state = !config.enabled ? "off" : isQuiet(config, deps.now()) ? "on, quiet hours now" : "on";
				ctx.ui.notify(`notify: ${state} · ${basename(ctx.cwd)} · config ${configPath()}`, "info");
			} else if (action === "test" && kind && rest.length <= 1) {
				await notify(kind, ctx, true);
			} else {
				ctx.ui.notify(USAGE, "warning");
			}
		},
	});
}

export default function (pi: ExtensionAPI): void {
	registerNotify(pi);
}
