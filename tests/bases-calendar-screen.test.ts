// @vitest-environment jsdom
import "./dom";
import { describe, expect, it } from "vitest";
import { visibleText } from "./dom";
import { TFile, moment } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/settings";
import { BasesCalendarView } from "../src/bases/calendar-view";

const today = moment().format("YYYY-MM-DD");
const thisMonth = moment().format("YYYY-MM");

type Note = { frontmatter: Record<string, unknown>; tags?: string[] };

function screen(notes: Record<string, Note>, config: Record<string, unknown> = {}) {
	const files = Object.keys(notes).map((path) =>
		Object.assign(new TFile(), {
			path,
			basename: path.split("/").pop()!.replace(/\.md$/, ""),
			parent: { path: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/" },
		})
	);
	const opened: { path: string; newTab: boolean }[] = [];
	const app = {
		metadataCache: {
			getFileCache: (f: TFile) => ({ frontmatter: notes[f.path]!.frontmatter, tags: (notes[f.path]!.tags ?? []).map((t) => ({ tag: `#${t}` })) }),
		},
		workspace: { openLinkText: async (path: string, _src: string, newTab: boolean) => void opened.push({ path, newTab }) },
		vault: { getConfig: () => undefined },
		internalPlugins: { getPluginById: () => null },
		plugins: { getPlugin: () => null },
	};
	const problems: string[] = [];
	const plugin = {
		app,
		settings: { ...DEFAULT_SETTINGS, weekStart: "sunday" },
		recordProblem: (where: string) => problems.push(where),
	};
	const container = document.createElement("div");
	document.body.appendChild(container);
	const controller = {
		app,
		config: { get: (k: string) => config[k] },
		data: { data: files.map((file) => ({ file })) },
	};
	const view = new BasesCalendarView(controller as never, container, plugin as never);
	view.onDataUpdated();
	return { container, opened, problems, view };
}

const cell = (root: HTMLElement, day: string) => {
	const cells = Array.from(root.querySelectorAll<HTMLElement>(".bc-bases-day:not(.bc-other-month)"));
	return cells[Number(day.slice(8)) - 1]!;
};

describe("Bases calendar view", () => {
	const notes: Record<string, Note> = {
		[`Events/${today} Dinner with Ana.md`]: { frontmatter: { event_id: "e1", Date: `${today}T19:00` } },
		"Places/Prince Tea House.md": { frontmatter: { Visits: [`${today} 12:30 · Lunch with Sam`] }, tags: ["place"] },
		"Outfits/Green coat.md": { frontmatter: { Dates: [`[[${today}]]`] }, tags: ["outfit"] },
		"Work/Launch plan.md": { frontmatter: { Date: today }, tags: ["work"] },
	};

	it("shows events, place visits and outfits on today, each marked with its kind", () => {
		const { container } = screen(notes);
		const day = cell(container, today);
		expect(day.classList.contains("bc-today")).toBe(true);
		const chips = Array.from(day.querySelectorAll(".bc-bases-chip")).map((c) => [c.className.split("bc-kind-")[1], c.textContent]);
		expect(chips).toEqual([
			["place", "Prince Tea House"],
			["event", "Dinner with Ana"],
			["outfit", "Green coat"],
		]);
		const agenda = visibleText(container.querySelector(".bc-bases-agenda")!);
		expect(agenda).toContain("12:30");
		expect(agenda).toContain("Visit · Lunch with Sam");
		expect(agenda).toContain("19:00");
		expect(agenda).not.toContain("Launch plan");
	});

	it("shows other dated notes when turned on, labelled by folder or tag", () => {
		expect(visibleText(screen(notes, { other: true }).container)).toContain("Launch plan");
		const byTag = screen(notes, { other: true, otherLabel: "tag" }).container;
		const row = Array.from(byTag.querySelectorAll(".bc-bases-item.bc-kind-other"))[0]!;
		expect(visibleText(row)).toContain("work");
	});

	it("filters kinds and navigates months without touching the .base file", () => {
		const { container } = screen(notes);
		const filter = Array.from(container.querySelectorAll<HTMLElement>(".bc-bases-filter")).find((b) => b.textContent === "Places")!;
		filter.click();
		expect(container.querySelectorAll(".bc-bases-agenda .bc-kind-place").length).toBe(0);
		expect(container.querySelector(".bc-bases-filter.is-off")?.textContent).toBe("Places");
		container.querySelector<HTMLElement>('[aria-label="Next month"]')!.click();
		expect(container.querySelector(".bc-month")!.textContent).toBe(moment().add(1, "month").format("MMMM"));
		container.querySelector<HTMLElement>('[aria-label="Go to today"]')!.click();
		expect(container.querySelector(".bc-month")!.textContent).toBe(moment().format("MMMM"));
		expect(thisMonth).toBe(today.slice(0, 7));
	});

	it("opens the note when an agenda row is clicked", () => {
		const { container, opened } = screen(notes);
		container.querySelector<HTMLElement>(".bc-bases-item.bc-kind-outfit")!.click();
		expect(opened).toEqual([{ path: "Outfits/Green coat.md", newTab: false }]);
	});

	it("draws an empty month without errors", () => {
		const { container, problems } = screen({});
		expect(visibleText(container)).toContain("Nothing on this day.");
		expect(container.querySelectorAll(".bc-bases-filter").length).toBe(0);
		expect(problems).toEqual([]);
	});
});
