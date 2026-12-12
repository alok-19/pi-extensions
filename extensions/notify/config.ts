import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export type Kind = "done" | "error" | "permission" | "question";
export const KINDS: readonly Kind[] = ["done", "error", "permission", "question"];

/** A macOS system sound name (see /System/Library/Sounds), an absolute file path, or false for silence. */
export type Sound = string | false;

export interface Config {
	enabled: boolean;
	suppressWhenFocused: boolean;
	sounds: Record<Kind, Sound>;
	quietHours: { enabled: boolean; start: string; end: string };
}

export function defaults(): Config {
	return {
		enabled: true,
		suppressWhenFocused: true,
		sounds: { done: "Glass", error: "Basso", permission: "Funk", question: "Ping" },
		quietHours: { enabled: false, start: "22:00", end: "08:00" },
	};
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function checkKeys(where: string, value: Record<string, unknown>, allowed: readonly string[]) {
	const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
	if (unknown.length > 0) throw new Error(`${where}unknown key ${unknown.map((key) => `"${key}"`).join(", ")}`);
}

/** Reads a config object. Missing keys keep their defaults; anything wrong throws. */
export function parseConfig(value: unknown): Config {
	if (!isObject(value)) throw new Error("expected a JSON object");
	checkKeys("", value, ["enabled", "suppressWhenFocused", "sounds", "quietHours"]);
	const config = defaults();
	for (const key of ["enabled", "suppressWhenFocused"] as const) {
		const v = value[key];
		if (v === undefined) continue;
		if (typeof v !== "boolean") throw new Error(`${key} must be true or false`);
		config[key] = v;
	}
	if (value.sounds !== undefined) {
		if (!isObject(value.sounds)) throw new Error("sounds must be an object");
		checkKeys("sounds: ", value.sounds, KINDS);
		for (const kind of KINDS) {
			const sound = value.sounds[kind];
			if (sound === undefined) continue;
			if (sound !== false && (typeof sound !== "string" || !sound.trim())) {
				throw new Error(`sounds.${kind} must be a sound name, an absolute path, or false`);
			}
			config.sounds[kind] = sound;
		}
	}
	if (value.quietHours !== undefined) {
		const quiet = value.quietHours;
		if (!isObject(quiet)) throw new Error("quietHours must be an object");
		checkKeys("quietHours: ", quiet, ["enabled", "start", "end"]);
		if (quiet.enabled !== undefined) {
			if (typeof quiet.enabled !== "boolean") throw new Error("quietHours.enabled must be true or false");
			config.quietHours.enabled = quiet.enabled;
		}
		for (const key of ["start", "end"] as const) {
			const v = quiet[key];
			if (v === undefined) continue;
			if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Error(`quietHours.${key} must be HH:MM`);
			config.quietHours[key] = v;
		}
	}
	return config;
}

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
	return env.PI_NOTIFY_CONFIG || join(homedir(), ".pi", "agent", "pi-notify.json");
}

/** A missing file gives the defaults. A file that is not valid JSON or has a wrong value throws. */
export async function loadConfig(path = configPath()): Promise<Config> {
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults();
		throw error;
	}
	return parseConfig(JSON.parse(text));
}

/** Local time. The window includes start, excludes end, and may cross midnight. Equal start and end is never quiet. */
export function isQuiet(config: Config, now = new Date()): boolean {
	if (!config.quietHours.enabled) return false;
	const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
	const start = minutes(config.quietHours.start);
	const end = minutes(config.quietHours.end);
	const current = now.getHours() * 60 + now.getMinutes();
	return start > end ? current >= start || current < end : current >= start && current < end;
}
