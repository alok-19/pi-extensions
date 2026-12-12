import { execFile } from "node:child_process";
import { basename, isAbsolute } from "node:path";
import type { Kind, Sound } from "./config.ts";

/** Runs a program without a shell and returns its trimmed stdout. Gives up after five seconds. */
export type Run = (command: string, args: string[]) => Promise<string>;

export const run: Run = (command, args) =>
	new Promise((resolve, reject) => {
		execFile(command, args, { timeout: 5000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
			if (error) reject(new Error(`${command} failed (${(error as NodeJS.ErrnoException).code ?? "unknown"})`));
			else resolve(stdout.trim());
		});
	});

export const TITLES: Record<Kind, string> = {
	done: "Ready for review",
	error: "Something went wrong",
	permission: "Waiting for you",
	question: "Question for you",
};

const BODIES: Record<Kind, string> = {
	done: "Task finished",
	error: "The agent stopped with an error",
	permission: "Pi needs your approval",
	question: "Pi needs your input",
};

/** Only the folder name and fixed text, never prompts, tool arguments or error details: banners show on the lock screen. */
export function message(kind: Kind, cwd: string): { title: string; body: string } {
	return { title: `Pi · ${TITLES[kind]}`, body: `${basename(cwd) || "Pi"}: ${BODIES[kind]}` };
}

/** An AppleScript string literal. The text is passed to osascript as an argument, never through a shell. */
export function appleString(value: string): string {
	return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;
}

/** The file afplay plays: an absolute path as given, or a macOS system sound by name. */
export function soundFile(sound: Sound): string | undefined {
	if (sound === false) return undefined;
	return isAbsolute(sound) ? sound : `/System/Library/Sounds/${sound}.aiff`;
}

/** Shows a macOS banner and plays the sound at the same time. */
export async function sendDesktop(kind: Kind, sound: Sound, cwd: string, execute: Run = run): Promise<void> {
	const { title, body } = message(kind, cwd);
	const file = soundFile(sound);
	await Promise.all([
		execute("osascript", ["-e", `display notification ${appleString(body)} with title ${appleString(title)}`]),
		file ? execute("afplay", [file]) : undefined,
	]);
}

const FRONT_APP = 'tell application "System Events" to get name of first application process whose frontmost is true';

/** Terminal apps by TERM_PROGRAM, for the app-level check outside Rex. */
const TERMINALS: Record<string, string> = {
	Apple_Terminal: "Terminal",
	"iTerm.app": "iTerm2",
	ghostty: "Ghostty",
	WezTerm: "WezTerm",
	vscode: "Code",
	WarpTerminal: "Warp",
};

/**
 * Whether the user is looking at this Pi right now.
 * In Rex: Rex is the front app, and Pi's pane is the focused pane of its session's active window.
 * Elsewhere: the terminal app is the front app. Unknown terminals count as not focused.
 */
export async function isFocused(env: NodeJS.ProcessEnv = process.env, execute: Run = run): Promise<boolean> {
	const block = env.REX_BLOCK;
	const app = block ? "Rex" : TERMINALS[env.TERM_PROGRAM ?? ""];
	if (!app) return false;
	const front = await execute("osascript", ["-e", FRONT_APP]);
	if (front.toLowerCase() !== app.toLowerCase()) return false;
	if (!block) return true;
	const inspected = JSON.parse(await execute("rex", ["block", "inspect", "--json", block])) as {
		session_id?: string;
		block?: { window_id?: string };
	};
	const windowId = inspected.block?.window_id;
	if (!inspected.session_id || !windowId) return false;
	const view = JSON.parse(
		await execute("rex", ["api", "call", "session.view", JSON.stringify({ session_id: inspected.session_id })]),
	) as { active_window_id?: string | null; windows?: { window_id?: string; focused_block_id?: string }[] };
	if (view.active_window_id !== windowId) return false;
	return view.windows?.find((w) => w.window_id === windowId)?.focused_block_id === block;
}
