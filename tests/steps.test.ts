import { afterEach, describe, expect, it } from "vitest";
import { TFile, moment } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/settings";
import {
	authUrl,
	codeFrom,
	daysToCheck,
	mayWrite,
	stepsFrom,
	stepsRequestBody,
} from "../src/health/logic";
import { HealthSignInError, setHealthRequest, syncSteps } from "../src/health/steps";

describe("steps logic", () => {
	it("asks Google for offline read access to activity data", () => {
		const url = new URL(authUrl(" abc.apps.googleusercontent.com "));
		expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
		expect(url.searchParams.get("client_id")).toBe("abc.apps.googleusercontent.com");
		expect(url.searchParams.get("redirect_uri")).toBe("https://www.google.com");
		expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly");
		expect(url.searchParams.get("access_type")).toBe("offline");
		expect(url.searchParams.get("prompt")).toBe("consent");
	});

	it("finds the code in what you paste", () => {
		expect(codeFrom("https://www.google.com/?code=4/0AbCD-ef_gh&scope=https://x")).toEqual({ code: "4/0AbCD-ef_gh" });
		expect(codeFrom("  https://www.google.com/?state=&code=4%2F0Ab123456#x ")).toEqual({ code: "4/0Ab123456" });
		expect(codeFrom("4/0AbCDefghijk")).toEqual({ code: "4/0AbCDefghijk" });
		expect(codeFrom("https://www.google.com/?error=access_denied")).toEqual({ error: "access_denied" });
		expect(codeFrom("https://www.google.com/")).toBeNull();
		expect(codeFrom("")).toBeNull();
	});

	it("asks for one civil day, midnight to midnight", () => {
		const body = JSON.parse(stepsRequestBody("2026-12-31"));
		expect(body.windowSizeDays).toBe(1);
		expect(body.range.start.date).toEqual({ year: 2026, month: 12, day: 31 });
		expect(body.range.end.date).toEqual({ year: 2027, month: 1, day: 1 });
		expect(body.range.end.time).toEqual({ hours: 0, minutes: 0, seconds: 0, nanos: 0 });
	});

	it("reads the total; no data is null, a real zero is 0", () => {
		expect(stepsFrom({ rollupDataPoints: [{ steps: { countSum: "3822" } }] })).toBe(3822);
		expect(stepsFrom({ rollupDataPoints: [{ steps: { countSum: "0" } }] })).toBe(0);
		expect(stepsFrom({ rollupDataPoints: [{ civilStartTime: {} }] })).toBeNull();
		expect(stepsFrom({})).toBeNull();
		expect(stepsFrom(null)).toBeNull();
	});

	it("writes into an empty Steps or its own number, never over yours", () => {
		expect(mayWrite(undefined, undefined)).toBe(true);
		expect(mayWrite(null, undefined)).toBe(true);
		expect(mayWrite("", undefined)).toBe(true);
		expect(mayWrite(5000, undefined)).toBe(false);
		expect(mayWrite(5000, 5000)).toBe(true);
		expect(mayWrite("5000", 5000)).toBe(true);
		expect(mayWrite(6000, 5000)).toBe(false);
	});

	it("checks today only at 11:59 pm, the past week, and its own totals only for 2 days", () => {
		expect(daysToCheck("2026-12-15", 12 * 60, {})).toEqual([
			"2026-12-14", "2026-12-13", "2026-12-12", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08",
		]);
		expect(daysToCheck("2026-12-15", 23 * 60 + 59, {})[0]).toBe("2026-12-15");
		const written = { "2026-12-14": 1, "2026-12-12": 1 };
		expect(daysToCheck("2026-12-15", 0, written)).not.toContain("2026-12-12");
		expect(daysToCheck("2026-12-15", 0, written)).toContain("2026-12-14");
	});
});

describe("syncSteps", () => {
	afterEach(() => setHealthRequest(null));

	function setup(notes: Record<string, Record<string, unknown>>, google: Record<string, number | null>) {
		const files = new Map(
			Object.keys(notes).map((path) => [path, Object.assign(new TFile(), { path, basename: path.split("/").pop()!.replace(/\.md$/, "") })])
		);
		const calls: string[] = [];
		setHealthRequest(async (p) => {
			if (p.url.includes("oauth2.googleapis.com/token")) {
				calls.push("token");
				return { status: 200, json: { access_token: "at", expires_in: 3600 }, text: "" };
			}
			const body = JSON.parse(String(p.body));
			const d = body.range.start.date;
			const day = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
			calls.push(day);
			const n = google[day];
			return {
				status: 200,
				json: { rollupDataPoints: [n === null || n === undefined ? {} : { steps: { countSum: String(n) } }] },
				text: "",
			};
		});
		let saves = 0;
		const app = {
			vault: {
				getAbstractFileByPath: (p: string) => files.get(p) ?? null,
				getFileByPath: (p: string) => files.get(p) ?? null,
				getMarkdownFiles: () => [...files.values()],
				getConfig: () => undefined,
			},
			internalPlugins: { getPluginById: () => null },
			plugins: { getPlugin: () => null },
			metadataCache: { getFileCache: (f: TFile) => ({ frontmatter: notes[f.path] }) },
			fileManager: {
				processFrontMatter: async (f: TFile, fn: (d: Record<string, unknown>) => void) => fn(notes[f.path]!),
			},
		};
		const settings = {
			...DEFAULT_SETTINGS,
			dailyFolder: "Daily",
			dailyFormat: "YYYY-MM-DD",
			stepsEnabled: true,
			healthClientId: "id",
			healthClientSecret: "secret",
			healthRefreshToken: "rt",
			stepsWritten: {} as Record<string, number>,
		};
		const plugin = { app, settings, saveSettings: async () => void saves++ };
		return { plugin, calls, notes, saves: () => saves };
	}

	const day = (n: number) => moment().subtract(n, "days").format("YYYY-MM-DD");

	it("fills empty Steps, keeps yours, skips days without a note or data", async () => {
		const { plugin, notes, calls } = setup(
			{
				[`Daily/${day(1)}.md`]: { Steps: null },
				[`Daily/${day(2)}.md`]: { Steps: 1234 },
				[`Daily/${day(3)}.md`]: { mood: "ok" },
			},
			{ [day(1)]: 8000, [day(2)]: 9000, [day(3)]: null }
		);
		const r = await syncSteps(plugin as never, { days: [day(1), day(2), day(3), day(4)] });
		expect(r.written).toEqual([{ day: day(1), steps: 8000 }]);
		expect(r.noData).toEqual([day(3)]);
		expect(notes[`Daily/${day(1)}.md`]!.Steps).toBe(8000);
		expect(notes[`Daily/${day(2)}.md`]!.Steps).toBe(1234);
		expect("Steps" in notes[`Daily/${day(3)}.md`]!).toBe(false);
		expect(calls).not.toContain(day(2)); // yours: not even asked
		expect(plugin.settings.stepsWritten).toEqual({ [day(1)]: 8000 });
	});

	it("updates its own number when more steps synced later, but not one you changed", async () => {
		const { plugin, notes } = setup(
			{ [`Daily/${day(1)}.md`]: { Steps: 8000 }, [`Daily/${day(2)}.md`]: { Steps: 7777 } },
			{ [day(1)]: 8450, [day(2)]: 9000 }
		);
		plugin.settings.stepsWritten = { [day(1)]: 8000, [day(2)]: 7000 };
		await syncSteps(plugin as never, { days: [day(1), day(2)], force: true });
		expect(notes[`Daily/${day(1)}.md`]!.Steps).toBe(8450);
		expect(notes[`Daily/${day(2)}.md`]!.Steps).toBe(7777);
	});

	it("an expired sign-in is reported in the settings and stops the run", async () => {
		const { plugin } = setup({ [`Daily/${day(1)}.md`]: {} }, {});
		setHealthRequest(async () => ({ status: 400, json: { error: "invalid_grant", error_description: "Token has been expired or revoked." }, text: "" }));
		await expect(syncSteps(plugin as never, { days: [day(1)] })).rejects.toBeInstanceOf(HealthSignInError);
		expect(plugin.settings.healthProblem).toContain("Connect again");
	});

	it("does nothing when turned off or not connected", async () => {
		const { plugin, calls } = setup({ [`Daily/${day(1)}.md`]: {} }, { [day(1)]: 1 });
		plugin.settings.stepsEnabled = false;
		await syncSteps(plugin as never, { days: [day(1)] });
		expect(calls).toEqual([]);
	});
});
