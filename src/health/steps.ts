import { moment, requestUrl, type RequestUrlParam } from "obsidian";
import type BetterCalendarsPlugin from "../main";
import { dailyNoteConfig, getDailyNote } from "../daily/daily-notes";
import { markOwnWrite } from "../sync/settle";
import {
	STEPS_URL,
	TOKEN_URL,
	codeExchangeBody,
	daysToCheck,
	mayWrite,
	refreshBody,
	stepsFrom,
	stepsRequestBody,
} from "./logic";

/** Google said the sign-in is no longer valid: you need to connect again. */
export class HealthSignInError extends Error {}

/** The access token for this session (never saved; refreshed when it expires). */
let access: { token: string; until: number; for: string } | null = null;
/** When each day was last asked about on this device, so background runs don't ask every time. */
const askedAt = new Map<string, number>();
const ASK_AGAIN_MS = 3 * 60 * 60 * 1000;

type Request = (p: RequestUrlParam) => Promise<{ status: number; json: unknown; text: string }>;
let request: Request = (p) => requestUrl({ ...p, throw: false });
/** Tests replace the network. */
export function setHealthRequest(r: Request | null): void {
	request = r ?? ((p) => requestUrl({ ...p, throw: false }));
	access = null;
	askedAt.clear();
}

function googleError(json: unknown, text: string, status: number): string {
	const j = json as { error?: unknown; error_description?: string } | null;
	const e = j?.error;
	if (typeof e === "string") return j?.error_description ? `${e}: ${j.error_description}` : e;
	if (e && typeof e === "object") {
		const m = (e as { message?: string; status?: string }).message;
		if (m) return m;
	}
	return `HTTP ${status}${text ? `: ${text.slice(0, 200)}` : ""}`;
}

function jsonOf(res: { json: unknown; text: string }): unknown {
	try {
		return res.json;
	} catch {
		return null;
	}
}

/** Trade the pasted code for a refresh token. */
export async function connectHealth(plugin: BetterCalendarsPlugin, code: string): Promise<void> {
	const s = plugin.settings;
	const res = await request({
		url: TOKEN_URL,
		method: "POST",
		contentType: "application/x-www-form-urlencoded",
		body: codeExchangeBody(code, s.healthClientId, s.healthClientSecret),
	});
	const json = jsonOf(res) as { refresh_token?: string; access_token?: string; expires_in?: number } | null;
	if (res.status !== 200 || !json?.access_token) {
		throw new Error(googleError(json, res.text, res.status));
	}
	if (!json.refresh_token) {
		throw new Error("Google didn't send a refresh token. Remove the app's access in your Google account, then connect again.");
	}
	s.healthRefreshToken = json.refresh_token;
	s.healthProblem = "";
	access = {
		token: json.access_token,
		until: Date.now() + Math.max(60, (json.expires_in ?? 3600) - 60) * 1000,
		for: json.refresh_token,
	};
	await plugin.saveSettings();
}

async function accessToken(plugin: BetterCalendarsPlugin): Promise<string> {
	const s = plugin.settings;
	if (!s.healthRefreshToken) throw new HealthSignInError("Not connected to Google Health.");
	if (access && access.for === s.healthRefreshToken && access.until > Date.now()) return access.token;
	const res = await request({
		url: TOKEN_URL,
		method: "POST",
		contentType: "application/x-www-form-urlencoded",
		body: refreshBody(s.healthRefreshToken, s.healthClientId, s.healthClientSecret),
	});
	const json = jsonOf(res) as { access_token?: string; expires_in?: number; error?: string } | null;
	if (res.status !== 200 || !json?.access_token) {
		const msg = googleError(json, res.text, res.status);
		// invalid_grant: revoked, expired (7 days in Google's "Testing" mode) or a changed password.
		if (json?.error === "invalid_grant" || json?.error === "invalid_client" || json?.error === "unauthorized_client") {
			throw new HealthSignInError(msg);
		}
		throw new Error(msg);
	}
	access = {
		token: json.access_token,
		until: Date.now() + Math.max(60, (json.expires_in ?? 3600) - 60) * 1000,
		for: s.healthRefreshToken,
	};
	return access.token;
}

/** The step total for one day ("YYYY-MM-DD"), or null when there's no step data. */
export async function fetchSteps(plugin: BetterCalendarsPlugin, day: string): Promise<number | null> {
	const token = await accessToken(plugin);
	const res = await request({
		url: STEPS_URL,
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
		contentType: "application/json",
		body: stepsRequestBody(day),
	});
	const json = jsonOf(res);
	if (res.status === 401) {
		access = null;
		throw new HealthSignInError(googleError(json, res.text, res.status));
	}
	if (res.status !== 200) throw new Error(googleError(json, res.text, res.status));
	return stepsFrom(json);
}

export interface StepsResult {
	written: { day: string; steps: number }[];
	/** Days with a daily note whose Steps could be filled, but Google had no step data. */
	noData: string[];
}

/**
 * Write step totals into daily notes. `days` defaults to the background
 * choice (today at 11:59 pm or later, plus catch-up of past days). Only
 * existing daily notes; only an empty Steps or one still holding the number
 * the plugin wrote. `force` asks Google again even if a day was asked
 * recently (the manual button).
 */
export async function syncSteps(
	plugin: BetterCalendarsPlugin,
	opts: { days?: string[]; force?: boolean } = {}
): Promise<StepsResult> {
	const s = plugin.settings;
	const result: StepsResult = { written: [], noData: [] };
	const prop = s.stepsProperty.trim();
	if (!s.stepsEnabled || !prop || !s.healthRefreshToken) return result;
	const now = moment();
	const today = now.format("YYYY-MM-DD");
	const days = opts.days ?? daysToCheck(today, now.hours() * 60 + now.minutes(), s.stepsWritten);
	const config = dailyNoteConfig(plugin.app, s);
	let changed = false;
	try {
		for (const day of days) {
			const note = getDailyNote(plugin.app, config, moment(day, "YYYY-MM-DD"));
			if (!note) continue;
			const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter ?? {};
			const key = Object.keys(fm).find((k) => k.toLowerCase() === prop.toLowerCase()) ?? prop;
			if (!mayWrite(fm[key], s.stepsWritten[day])) continue;
			// Past days are asked at most every 3 hours per device (background
			// runs come every 30 minutes); today is only in the list at 11:59 pm
			// or when you ask.
			if (day !== today) {
				if (!opts.force && Date.now() - (askedAt.get(day) ?? 0) < ASK_AGAIN_MS) continue;
				askedAt.set(day, Date.now());
			}
			const steps = await fetchSteps(plugin, day);
			if (steps === null) {
				result.noData.push(day);
				continue;
			}
			if (s.stepsWritten[day] === steps && fm[key] === steps) continue;
			markOwnWrite(note.path);
			let wrote = false;
			await plugin.app.fileManager.processFrontMatter(note, (data: Record<string, unknown>) => {
				// Look again: you may have typed a number since the cache was read.
				if (!mayWrite(data[key], s.stepsWritten[day])) return;
				data[key] = steps;
				wrote = true;
			});
			if (!wrote) continue;
			s.stepsWritten[day] = steps;
			changed = true;
			result.written.push({ day, steps });
		}
		if (s.healthProblem) {
			s.healthProblem = "";
			changed = true;
		}
	} catch (e) {
		if (e instanceof HealthSignInError) {
			const msg = `Google Health sign-in stopped working (${e.message}). Connect again in the settings.`;
			if (s.healthProblem !== msg) {
				s.healthProblem = msg;
				changed = true;
			}
		}
		throw e;
	} finally {
		if (changed) await plugin.saveSettings();
	}
	return result;
}
