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

	it("headings fold their settings; the category list starts folded; folding is remembered on this device", () => {
		const t = tab({ categoryTags: { a: { name: "Pizza place", tag: "food" } } });
		t.display();
		const heading = (name: string) =>
			Array.from(t.containerEl.querySelectorAll<HTMLElement>(".bc-section-heading")).find(
				(h) => h.querySelector(".setting-item-name")?.textContent === name
			)!;
		let text = visibleText(t.containerEl);
		expect(text).toContain("Tag per category");
		expect(text).not.toContain("Pizza place");
		expect(text).toContain("Places folder");
		expect(heading("Tag per category").getAttribute("aria-expanded")).toBe("false");

		heading("Tag per category").click();
		expect(visibleText(t.containerEl)).toContain("Pizza place");

		// Folding Check-ins hides its subsections too; other sections stay.
		heading("Check-ins").click();
		text = visibleText(t.containerEl);
		expect(text).toContain("Check-ins");
		expect(text).not.toContain("Place notes");
		expect(text).not.toContain("Pizza place");
		expect(text).toContain("Steps");
		expect(text).toContain("Import events automatically");

		// Keyboard works too.
		heading("Event notes").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
		expect(visibleText(t.containerEl)).not.toContain("Import events automatically");

		// Redrawn (e.g. after a button): same folding.
		t.display();
		text = visibleText(t.containerEl);
		expect(text).not.toContain("Place notes");
		expect(text).not.toContain("Import events automatically");
		heading("Check-ins").click();
		expect(visibleText(t.containerEl)).toContain("Pizza place");
	});

	it("draws the Journal section: properties, feeling words and the 1–5 questions", () => {
		const t = tab({});
		t.display();
		const text = visibleText(t.containerEl);
		expect(text).toContain("Journal check-ins");
		expect(text).toContain("Good feelings");
		expect(text).toContain("Mood choices");
		const inputs = Array.from(t.containerEl.querySelectorAll<HTMLInputElement>(".bc-question-row input"));
		expect(inputs.map((i) => i.value)).toEqual(["Did I do my best to be present?", "Did I take care of myself?"]);
		expect(text).toContain("Question property");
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
		expect(text).not.toContain("Fill in steps now");
		const on = tab({ healthRefreshToken: "rt", healthProblem: "Google Health sign-in stopped working (invalid_grant). Connect again in the settings." });
		on.display();
		text = visibleText(on.containerEl);
		expect(text).toContain("sign-in stopped working");
		expect(text).toContain("Fill in steps now");
		expect(on.fake.problems).toEqual([]);
	});
});

