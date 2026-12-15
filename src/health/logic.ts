/**
 * Steps from the Google Health API into daily notes: the pure parts
 * (sign-in addresses, the request body, reading the answer, deciding what to
 * write). No Obsidian or network calls, so they are unit-tested.
 */

export const HEALTH_SCOPE = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
/** Google's own setup guide uses this redirect for a "Web" OAuth client. */
export const HEALTH_REDIRECT = "https://www.google.com";
export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const STEPS_URL = "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp";
/** How many past days are checked for a missing or newer total. */
export const CATCH_UP_DAYS = 7;
/** Past days whose total the plugin wrote are re-checked this long (late watch syncs). */
export const RECHECK_DAYS = 2;

/** The Google sign-in page. `offline` + `consent` so Google returns a refresh token. */
export function authUrl(clientId: string): string {
	const p = new URLSearchParams({
		client_id: clientId.trim(),
		redirect_uri: HEALTH_REDIRECT,
		response_type: "code",
		scope: HEALTH_SCOPE,
		access_type: "offline",
		prompt: "consent",
	});
	return `${AUTH_URL}?${p.toString()}`;
}

/**
 * The one-time code from what you pasted: the whole address Google sent you
 * to ("https://www.google.com/?code=4/0Ab...&scope=..."), or just the code.
 * Returns null for an address without a code, or an error from Google.
 */
export function codeFrom(pasted: string): { code: string } | { error: string } | null {
	const text = pasted.trim();
	if (!text) return null;
	if (/^https?:\/\//i.test(text) || text.includes("code=") || text.includes("error=")) {
		let query = text.includes("?") ? text.slice(text.indexOf("?") + 1) : text;
		query = query.split("#")[0] ?? "";
		const p = new URLSearchParams(query);
		const error = p.get("error");
		if (error) return { error };
		const code = p.get("code");
		return code ? { code } : null;
	}
	// Just the code (Google's codes look like "4/0Ab..."), no spaces.
	return /^\S{10,}$/.test(text) ? { code: text } : null;
}

/** The form body that trades the code for tokens. */
export function codeExchangeBody(code: string, clientId: string, clientSecret: string): string {
	return new URLSearchParams({
		code,
		client_id: clientId.trim(),
		client_secret: clientSecret.trim(),
		redirect_uri: HEALTH_REDIRECT,
		grant_type: "authorization_code",
	}).toString();
}

/** The form body that gets a fresh access token. */
export function refreshBody(refreshToken: string, clientId: string, clientSecret: string): string {
	return new URLSearchParams({
		refresh_token: refreshToken,
		client_id: clientId.trim(),
		client_secret: clientSecret.trim(),
		grant_type: "refresh_token",
	}).toString();
}

function civil(day: string) {
	const [year, month, d] = day.split("-").map(Number);
	return { date: { year, month, day: d }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } };
}

/** "YYYY-MM-DD" + n days. */
export function addDays(day: string, n: number): string {
	const d = new Date(`${day}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/** dailyRollUp body for one civil day: [day 00:00, next day 00:00) in your own time. */
export function stepsRequestBody(day: string): string {
	return JSON.stringify({
		range: { start: civil(day), end: civil(addDays(day, 1)) },
		windowSizeDays: 1,
	});
}

/**
 * The day's step total from a dailyRollUp answer, or null when there's no
 * step data for it (nothing worn, nothing counted): then nothing is written.
 * A real zero ("countSum": "0") is 0.
 */
export function stepsFrom(json: unknown): number | null {
	const points = (json as { rollupDataPoints?: unknown[] } | null)?.rollupDataPoints;
	if (!Array.isArray(points)) return null;
	let total: number | null = null;
	for (const p of points) {
		const sum = (p as { steps?: { countSum?: unknown } } | null)?.steps?.countSum;
		const n = typeof sum === "number" ? sum : typeof sum === "string" ? Number(sum) : NaN;
		if (Number.isFinite(n)) total = (total ?? 0) + n;
	}
	return total;
}

/**
 * Whether the plugin may write a total into a daily note's Steps: when it's
 * empty, or still holds the number the plugin wrote (so a later, higher total
 * can replace it). A number you typed is never replaced.
 */
export function mayWrite(current: unknown, written: number | undefined): boolean {
	if (current === undefined || current === null) return true;
	if (typeof current === "string" && current.trim() === "") return true;
	if (Array.isArray(current) && current.length === 0) return true;
	if (written === undefined) return false;
	const n = typeof current === "number" ? current : typeof current === "string" ? Number(current.trim()) : NaN;
	return n === written;
}

/**
 * The days to look at on a background run, newest first: today only at
 * 11:59 pm or later, then the past CATCH_UP_DAYS days. Past days the plugin
 * already wrote are re-checked only for RECHECK_DAYS (late syncs settle by
 * then); older ones are left alone.
 */
export function daysToCheck(
	today: string,
	minutesIntoDay: number,
	written: Record<string, number>
): string[] {
	const out: string[] = [];
	if (minutesIntoDay >= 23 * 60 + 59) out.push(today);
	for (let i = 1; i <= CATCH_UP_DAYS; i++) {
		const day = addDays(today, -i);
		if (day in written && i > RECHECK_DAYS) continue;
		out.push(day);
	}
	return out;
}
