// @vitest-environment jsdom
import "./dom";
import { describe, expect, it } from "vitest";
import { visibleText } from "./dom";
import { TFile, moment } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/settings";
import { JournalModal } from "../src/journal/checkin-modal";
import { QuickCheck } from "../src/journal/quick-check";

const TODAY = moment().format("YYYY-MM-DD");

function setup(fm: Record<string, unknown>, extra: Partial<typeof DEFAULT_SETTINGS> = {}) {
	const path = `Daily/${TODAY}.md`;
	const notes: Record<string, Record<string, unknown>> = { [path]: fm };
	const file = Object.assign(new TFile(), { path, basename: TODAY });
	const app = {
		vault: {
			getAbstractFileByPath: (p: string) => (p === path ? file : null),
			getFileByPath: (p: string) => (p === path ? file : null),
			getMarkdownFiles: () => [file],
			getConfig: () => undefined,
		},
		internalPlugins: { getPluginById: () => null },
		plugins: { getPlugin: () => null },
		metadataCache: { getFileCache: (f: TFile) => ({ frontmatter: notes[f.path] }) },
		fileManager: {
			processFrontMatter: async (f: TFile, fn: (d: Record<string, unknown>) => void) => fn(notes[f.path]!),
		},
	};
	let saves = 0;
	const settings = {
		...structuredClone(DEFAULT_SETTINGS),
		dailyFolder: "Daily",
		dailyFormat: "YYYY-MM-DD",
		moodOptions: ["great", "good", "okay", "meh", "bad"],
		...extra,
	};
	const start = moment().hours(10).minutes(0).toDate();
	const plugin = {
		app,
		settings,
		manager: { eventsOn: () => [{ title: "Dentist", start, end: start, allDay: false }] },
		saveSettings: async () => void saves++,
		recordProblem: (_w: string, e: unknown) => {
			throw e;
		},
	};
	return { plugin, note: notes[path]!, saves: () => saves };
}

function button(el: HTMLElement, text: string): HTMLButtonElement {
	const b = Array.from(el.querySelectorAll("button")).find((x) => x.textContent === text);
	if (!b) throw new Error(`no button "${text}" in: ${visibleText(el)}`);
	return b;
}

const pressed = (el: HTMLElement, text: string) => button(el, text).getAttribute("aria-pressed") === "true";
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("the evening check-in", () => {
	it("goes through feelings and Mood, the day, and one good thing, then saves it all to the note", async () => {
		const { plugin, note, saves } = setup({
			Feelings: ["scattered", "tired"],
			Places: ["[[Travel/Joe's Pizza]]"],
			Steps: 8412,
			Notes: ["11:02am: something I wrote"],
			tags: ["daily"],
		});
		const modal = new JournalModal(plugin as never);
		modal.open();
		const el = (modal as unknown as { contentEl: HTMLElement }).contentEl;

		// 1: the quick checks' words are ticked, and a Mood is suggested from them.
		expect(visibleText(el)).toContain("How did today feel?");
		expect(visibleText(el)).toContain("Ticked from earlier today: scattered, tired");
		expect(pressed(el, "scattered")).toBe(true);
		expect(pressed(el, "happy")).toBe(false);
		const mood = () => el.querySelector<HTMLElement>(".bc-jr-mood")!;
		expect(pressed(mood(), "okay")).toBe(true);
		button(el, "happy").click();
		expect(pressed(mood(), "good")).toBe(true);
		expect(visibleText(el)).not.toContain("Energy");
		button(el, "Next").click();

		// 2: the day, with a question about a place (not about what you watched).
		const text = visibleText(el);
		expect(text).toContain("Your day");
		expect(text).toContain("Dentist");
		expect(text).toContain("8,412");
		expect(text).toContain("You went to Joe's Pizza. How was it?");
		const area = el.querySelector("textarea")!;
		area.value = "Good! Sam's moving to Philly";
		area.dispatchEvent(new Event("input"));
		button(el, "Next").click();

		// 3: one good thing and the 1–5 questions.
		expect(visibleText(el)).toContain("One good thing");
		expect(el.querySelectorAll(".bc-jr-scale")).toHaveLength(1);
		expect(el.querySelectorAll(".bc-jr-scale")[0]!.querySelectorAll("button")).toHaveLength(5);
		const asked = el.querySelector(".bc-jr-question > div")!.textContent;
		expect(["Did I do my best to be present?", "Did I take care of myself?"]).toContain(asked);
		const good = el.querySelector("textarea")!;
		good.value = "Booked the car inspection";
		good.dispatchEvent(new Event("input"));
		button(el.querySelectorAll<HTMLElement>(".bc-jr-scale")[0]!, "4").click();
		button(el, "Save").click();
		await tick();
		await tick();

		expect(note.Feelings).toEqual(["scattered", "tired", "happy"]);
		expect(note.Mood).toBe("good");
		expect(note.Daily_Question).toBe(asked);
		expect(note.Rating).toBe(4);
		expect(note.Present).toBeUndefined();
		expect(note.tags).toEqual(["daily", "good_thing"]);
		const entries = note.Notes as string[];
		expect(entries[0]).toBe("11:02am: something I wrote");
		expect(entries[1]).toMatch(/^\d\d:\d\d[ap]m: Joe's Pizza: Good! Sam's moving to Philly$/);
		expect(entries[2]).toMatch(/^\d\d:\d\d[ap]m: Good thing: Booked the car inspection$/);
		expect(plugin.settings.journalDone[TODAY]).toBeGreaterThan(0);
		expect(saves()).toBe(1);
	});

	it("keeps your own Mood unless you pick another, and Later writes nothing", async () => {
		const { plugin, note } = setup({ Mood: "Great", Notes: "one entry" });
		const modal = new JournalModal(plugin as never);
		modal.open();
		const el = (modal as unknown as { contentEl: HTMLElement }).contentEl;
		expect(pressed(el, "Great")).toBe(true);
		expect(visibleText(el)).toContain("Your Mood for the day");
		button(el, "Later").click();
		expect(note).toEqual({ Mood: "Great", Notes: "one entry" });

		const again = new JournalModal(plugin as never);
		again.open();
		const el2 = (again as unknown as { contentEl: HTMLElement }).contentEl;
		button(el2, "calm").click();
		button(el2, "Skip").click();
		button(el2, "Skip").click();
		button(el2, "Save").click();
		await tick();
		await tick();
		expect(note.Mood).toBe("Great");
		expect(note.Feelings).toEqual(["calm"]);
		// Nothing typed: no entries added, the old one kept as it was.
		expect(note.Notes).toBe("one entry");
		expect(note.tags).toBeUndefined();
	});

	it("asks one of your 1–5 questions a day, and can swap it for another", () => {
		const questions = Array.from({ length: 10 }, (_, i) => ({ text: `Question ${i + 1}?`, property: `Q${i + 1}` }));
		const { plugin } = setup({}, { journalQuestions: questions });
		const modal = new JournalModal(plugin as never);
		// (one of ten, by the day)
		modal.open();
		const el = (modal as unknown as { contentEl: HTMLElement }).contentEl;
		button(el, "Skip").click();
		button(el, "Skip").click();
		expect(el.querySelectorAll(".bc-jr-scale")).toHaveLength(1);
		const first = el.querySelector(".bc-jr-question")!.textContent;
		button(el, "Ask me a different one").click();
		expect(el.querySelectorAll(".bc-jr-scale")).toHaveLength(1);
		expect(el.querySelector(".bc-jr-question")!.textContent).not.toBe(first);
	});

	it("shows the question the note already answered, with its rating", () => {
		const { plugin } = setup({ Daily_Question: "Did I rest?", Rating: 3 });
		const modal = new JournalModal(plugin as never);
		modal.open();
		const el = (modal as unknown as { contentEl: HTMLElement }).contentEl;
		button(el, "Skip").click();
		button(el, "Skip").click();
		expect(el.querySelector(".bc-jr-question > div")!.textContent).toBe("Did I rest?");
		expect(pressed(el.querySelector(".bc-jr-scale") as HTMLElement, "3")).toBe(true);
		expect(visibleText(el)).not.toContain("Ask me a different one");
	});

	it("keeps words in the note that aren't in the lists any more", () => {
		const { plugin } = setup({ Feelings: ["hopeful"] });
		const modal = new JournalModal(plugin as never);
		modal.open();
		const el = (modal as unknown as { contentEl: HTMLElement }).contentEl;
		expect(visibleText(el)).toContain("Also");
		expect(pressed(el, "hopeful")).toBe(true);
	});
});

describe("the quick mood check", () => {
	it("is a small card: tap words, Save adds them to Feelings and one entry to Notes", async () => {
		const { plugin, note } = setup({ Feelings: ["happy"] });
		const quick = new QuickCheck(plugin as never);
		quick.show();
		const card = document.body.querySelector<HTMLElement>(".bc-quick")!;
		expect(card).not.toBeNull();
		expect(card.classList.contains("is-phone")).toBe(false);
		expect(visibleText(card)).toContain("How are you right now?");
		expect(button(card, "Save").disabled).toBe(true);
		button(card, "tired").click();
		button(card, "scattered").click();
		expect(pressed(card, "tired")).toBe(true);
		button(card, "Save").click();
		await tick();
		await tick();
		expect(note.Feelings).toEqual(["happy", "tired", "scattered"]);
		expect((note.Notes as string[])[0]).toMatch(/^\d\d:\d\d[ap]m: Feeling tired, scattered$/);
		expect(document.body.querySelector(".bc-quick")).toBeNull();
	});

	it("Not now closes it without writing", () => {
		const { plugin, note } = setup({});
		const quick = new QuickCheck(plugin as never);
		quick.show();
		const card = document.body.querySelector<HTMLElement>(".bc-quick")!;
		button(card, "Not now").click();
		expect(document.body.querySelector(".bc-quick")).toBeNull();
		expect(note).toEqual({});
		expect(quick.pwShowing).toBe(false);
	});
});
