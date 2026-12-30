// @vitest-environment jsdom
import "./dom";
import { describe, expect, it } from "vitest";
import { visibleText } from "./dom";
import { normalizeSettings } from "../src/settings";
import { BetterCalendarsSettingTab } from "../src/settings-tab";

function tab(raw: Record<string, unknown>, background = false) {
	const settings = normalizeSettings(raw);
	const app = {
		vault: { getAllLoadedFiles: () => [], getMarkdownFiles: () => [], getAbstractFileByPath: () => null },
		metadataCache: { getFirstLinkpathDest: () => null },
		internalPlugins: { getPluginById: () => null },
		plugins: { getPlugin: () => null },
		stored: {} as Record<string, unknown>,
		loadLocalStorage(k: string) {
			return this.stored[k] ?? null;
		},
		saveLocalStorage(k: string, v: unknown) {
			this.stored[k] = v;
		},
	};
	const plugin = {
		app,
		settings,
		manager: { getStatus: () => ({ kind: "idle" }) },
		settle: { describe: () => "sync has settled" },
		backgroundOnThisDevice: () => background,
		lastBackgroundRun: () => 0,
		lastLocation: () => null,
		problems: [] as string[],
		recordProblem(where: string, e: unknown) {
			this.problems.push(`${where}: ${e instanceof Error ? e.message : String(e)}`);
		},
		noteSettingsOpened: () => {},
		saveSettings: async () => {},
		refreshViews: () => {},
	};
	const t = new BetterCalendarsSettingTab(app as never, plugin as never);
	return Object.assign(t, { fake: plugin });
}

describe("settings screen", () => {
	it("draws, with the background switch and its status", () => {
		const t = tab({});
		t.display();
		const text = visibleText(t.containerEl);
		expect(text).toContain("Run background tasks on this device");
		expect(text).toContain("Off: this device only shows the calendar");
	});

	it("isn't redrawn when settings arrive from another device; it says so once", () => {
		const t = tab({});
		document.body.appendChild(t.containerEl);
		t.display();
		const before = t.containerEl.querySelectorAll(".setting-item").length;
		t.pwChangedElsewhere();
		t.pwChangedElsewhere();
		expect(t.containerEl.querySelectorAll(".setting-item").length).toBe(before);
		expect(visibleText(t.containerEl).match(/changed on another device/g)).toHaveLength(1);
		// Reopened: drawn fresh, without the note.
		t.display();
		expect(visibleText(t.containerEl)).not.toContain("changed on another device");
		t.containerEl.remove();
	});

	it("closing saves pending changes and lets Obsidian clean up", () => {
		const t = tab({});
		t.hide();
		expect((t as unknown as { hidden: number }).hidden).toBe(1);
	});

	it("opens with odd settings data from older versions", () => {
		const t = tab({
			categoryTags: { a: { tag: "food" }, b: null, c: { name: "Café", tag: "tea" } },
			impliedTags: { pizza: "food" },
		});
		t.display();
		const text = visibleText(t.containerEl);
		// The category list starts folded.
		expect(t.containerEl.textContent).toContain("Café");
		expect(text).toContain("Run background tasks on this device");
		expect(t.fake.problems).toEqual([]);
	});

	it("a part that fails shows its error and the rest of the page still opens", () => {
		const t = tab({});
		t.fake.manager.getStatus = () => {
			throw new Error("boom");
		};
		t.fake.settings.calendars.push({ id: "1", name: "Work", url: "", color: "#000", enabled: true, autoImport: true, folder: "", template: "", titlePattern: "", excludeAllDay: true });
		t.display();
		const text = visibleText(t.containerEl);
		expect(text).toContain("Calendars: couldn't be shown");
		expect(text).toContain("boom");
		expect(text).toContain("Run background tasks on this device");
		expect(text).toContain("Check-ins");
		expect(t.fake.problems).toEqual(["Settings, Calendars: boom"]);
	});

	const heading = (t: { containerEl: HTMLElement }, name: string) =>
		Array.from(t.containerEl.querySelectorAll<HTMLElement>(".bc-section-heading")).find(
			(h) => h.querySelector(".setting-item-name")?.textContent === name
		)!;
	/** What a heading folds: the element right after it. */
	const under = (t: { containerEl: HTMLElement }, name: string) => heading(t, name).nextElementSibling as HTMLElement;

	it("every heading folds what's under it; folding is remembered on this device", () => {
		const t = tab({ categoryTags: { a: { name: "Pizza place", tag: "food" } } });
		document.body.appendChild(t.containerEl);
		t.display();
		const headings = Array.from(t.containerEl.querySelectorAll<HTMLElement>(".setting-item-heading"));
		expect(headings).toHaveLength(20);
		for (const h of headings) {
			const body = h.nextElementSibling as HTMLElement;
			expect(body.classList.contains("bc-section-body")).toBe(true);
			const was = h.getAttribute("aria-expanded");
			h.click();
			expect(h.getAttribute("aria-expanded")).toBe(was === "true" ? "false" : "true");
			expect(body.style.display === "none").toBe(was === "true");
			h.click();
			expect(h.getAttribute("aria-expanded")).toBe(was);
		}

		// Lists, sign-in details and Advanced's groups start folded; the rest is open.
		const closed = headings.filter((h) => h.getAttribute("aria-expanded") === "false").map((h) => h.querySelector(".setting-item-name")!.textContent);
		expect(closed).toEqual(["Google Health", "Swarm", "Place search", "More", "Questions", "More", "More", "Tag per category", "More", "Daily notes", "Maintenance"]);

		// Folding a heading hides the groups inside it too.
		(under(t, "Check-ins").querySelector(".bc-section-heading") as HTMLElement).click();
		heading(t, "Tag per category").click();
		expect(visibleText(t.containerEl)).toContain("Pizza place");
		heading(t, "Check-ins").click();
		expect(visibleText(t.containerEl)).not.toContain("Pizza place");
		expect(visibleText(t.containerEl)).toContain("Steps");

		// Keyboard works too.
		heading(t, "Event notes").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
		expect(visibleText(t.containerEl)).not.toContain("Import events automatically");

		// Redrawn (e.g. after a button): same folding.
		t.display();
		expect(visibleText(t.containerEl)).not.toContain("Import events automatically");
		heading(t, "Check-ins").click();
		expect(visibleText(t.containerEl)).toContain("Pizza place");

		const [expand, collapse] = Array.from(t.containerEl.querySelectorAll<HTMLElement>(".bc-settings-buttons button"));
		const states = () => new Set(Array.from(t.containerEl.querySelectorAll(".bc-section-heading")).map((h) => h.getAttribute("aria-expanded")));
		expand.click();
		expect(states()).toEqual(new Set(["true"]));
		collapse.click();
		expect(states()).toEqual(new Set(["false"]));
		t.containerEl.remove();
	});

	it("has every setting, each in its group", () => {
		const t = tab({
			calendars: [{ id: "1", name: "Work", url: "x" }],
			healthRefreshToken: "t",
			swarmToken: "t",
			swarmQueue: [{ placeName: "Cafe", lastError: "" }],
			categoryTags: { a: { name: "Pizza place", tag: "food" } },
		});
		t.display();
		expect(t.fake.problems).toEqual([]);
		const rows: Record<string, string[]> = {};
		for (const row of Array.from(t.containerEl.querySelectorAll(".setting-item:not(.setting-item-heading)"))) {
			const name = row.querySelector(".setting-item-name")!.textContent!;
			const headingOf = (body: Element) => body.previousElementSibling!.querySelector(".setting-item-name")!.textContent!;
			const body = row.closest(".bc-section-body")!;
			const group = headingOf(body) === "More" ? `${headingOf(body.parentElement!.closest(".bc-section-body")!)}: more` : headingOf(body);
			(rows[group] ??= []).push(name || row.querySelector("button")!.textContent!);
		}
		expect(rows).toEqual({
			"This device": ["Run background tasks on this device"],
			"Google Health": ["Client ID", "Client secret", "Google account", "Finish signing in"],
			Swarm: ["Swarm account", "Client ID", "Client secret"],
			"Place search": ["Service API key"],
			Calendars: ["Work", "Add calendar"],
			"Event notes": [
				"Import events automatically", "Days ahead", "Folder for event notes", "Template for event notes", "File name for event notes",
				"Keep people up to date", "Attendees", "Link guests without a note", "Run Templater on new notes", "Import now",
			],
			"Calendar view": ["Start week on", "Show week numbers", "Open calendar on startup", "Confirm before creating a daily note", "Create daily notes ahead"],
			Journal: ["Journal check-ins", "Quick mood check"],
			Questions: ["", "", "Add question"],
			"Check-ins": ["Places folder"],
			Steps: ["Write steps into daily notes"],
			"Event notes: more": [
				"Days back", "Refresh every (minutes)", "Event date", "Fill empty properties", "Include times", "People", "Event end date", "Hide event_id property",
				"Show guests without a note as", "People folder", "Leave out attendees",
			],
			"Journal: more": [
				"Journal", "Feelings", "Mood", "Good thing tag",
				"Good feelings", "In-between feelings", "Hard feelings", "Quick check words", "Mood choices", "Question", "Rating",
			],
			"Check-ins: more": ["Coordinates", "Places in daily notes", "Hide fsq property", "Your tags", "Rating choices", "Always add", "Tags that add another tag"],
			"Steps: more": ["Steps"],
			"Tag per category": ["Pizza place"],
			"Daily notes": ["Daily note date format", "Daily note folder", "Daily note template"],
			Maintenance: ["Move existing event notes", "Link existing notes", "Forget import history", "Swarm history", "Waiting for Swarm", "Fill in steps now"],
		});
	});

	it("the account headings say whether you're connected, without opening them", () => {
		const off = tab({});
		off.display();
		expect(visibleText(heading(off, "Swarm"))).toContain("Not connected");
		expect(visibleText(heading(off, "Place search"))).toContain("No key yet");
		const on = tab({ swarmToken: "t", swarmUser: "Sam", fsqApiKey: "k", healthRefreshToken: "t" });
		on.display();
		expect(visibleText(heading(on, "Swarm"))).toContain("Connected as Sam");
		expect(visibleText(heading(on, "Place search"))).toContain("Key saved");
		expect(visibleText(heading(on, "Google Health"))).toContain("Connected.");
	});

	it("the journal questions are editable under Questions", () => {
		const t = tab({});
		t.display();
		const inputs = Array.from(under(t, "Questions").querySelectorAll<HTMLInputElement>(".bc-question-row input"));
		expect(inputs.map((i) => i.value)).toEqual(["Did I do my best to be present?", "Did I take care of myself?"]);
	});

	it("draws quickly with a big history", () => {
		const t = tab({
			calendars: [{ id: "1", name: "Work", url: "x" }],
			swarmToken: "t",
			swarmReviewed: Array.from({ length: 40000 }, (_, i) => `c${i}`),
			categoryTags: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`k${i}`, { name: `Cat ${i}`, tag: "food" }])),
			imported: Object.fromEntries(Array.from({ length: 800 }, (_, i) => [`e${i}`, i])),
		}, true);
		const start = performance.now();
		t.display();
		// About 0.2 s in jsdom; generous, so a slow test machine doesn't fail a release.
		expect(performance.now() - start).toBeLessThan(5000);
	});

	it("Days ahead takes 180 typed digit by digit, and a too-big number becomes the maximum", () => {
		const t = tab({});
		document.body.appendChild(t.containerEl);
		t.display();
		const row = Array.from(t.containerEl.querySelectorAll(".setting-item")).find((r) =>
			r.querySelector(".setting-item-name")?.textContent === "Days ahead"
		)!;
		const box = row.querySelector("input")!;
		const type = (text: string) => {
			box.value = text;
			box.dispatchEvent(new Event("input"));
		};
		type("1");
		type("18");
		type("180");
		box.dispatchEvent(new Event("blur"));
		expect(t.fake.settings.importDaysAhead).toBe(180);
		expect(box.value).toBe("180");
		type("99999");
		box.dispatchEvent(new Event("blur"));
		expect(t.fake.settings.importDaysAhead).toBe(3650);
		expect(box.value).toBe("3650");
		type("");
		box.dispatchEvent(new Event("blur"));
		expect(t.fake.settings.importDaysAhead).toBe(3650);
		expect(box.value).toBe("3650");
		t.containerEl.remove();
	});

	it("draws the Steps section: sign-in steps, a sign-in problem, and Fill in once connected", () => {
		const off = tab({});
		off.display();
		let text = visibleText(off.containerEl);
		expect(text).toContain("Write steps into daily notes");
		expect(text).toContain("Not connected.");
		expect(off.containerEl.textContent).not.toContain("Fill in steps now");
		const on = tab({ healthRefreshToken: "rt", healthProblem: "Google Health sign-in stopped working (invalid_grant). Connect again in the settings." });
		on.display();
		text = visibleText(on.containerEl);
		// The problem shows on the folded heading.
		expect(text).toContain("sign-in stopped working");
		expect(on.containerEl.textContent).toContain("Fill in steps now");
		expect(on.fake.problems).toEqual([]);
	});
});

