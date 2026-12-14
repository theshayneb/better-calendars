import { describe, expect, it } from "vitest";
import { TFile, TFolder } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/settings";
import { EventImporter } from "../src/events/importer";
import type { CalEvent, CalendarSource } from "../src/types";

const calendar: CalendarSource = {
	id: "c1",
	name: "Personal",
	url: "x",
	color: "#000",
	enabled: true,
	autoImport: true,
	folder: "",
	template: "",
	titlePattern: "",
	excludeAllDay: false,
};

function setup(notePath: string) {
	const folders = new Set<string>(["Calendar", "Calendar/2026", "Elsewhere"]);
	const note = Object.assign(new TFile(), {
		path: notePath,
		name: notePath.split("/").pop()!,
		basename: notePath.split("/").pop()!.replace(/\.md$/, ""),
		parent: { path: notePath.slice(0, notePath.lastIndexOf("/")) },
	});
	const moves: string[] = [];
	const app = {
		vault: {
			getAbstractFileByPath: (p: string) => (folders.has(p) ? new TFolder() : p === note.path ? note : null),
			createFolder: async (p: string) => void folders.add(p),
		},
		fileManager: {
			renameFile: async (f: TFile, to: string) => {
				moves.push(`${f.path} -> ${to}`);
				f.path = to;
			},
		},
	};
	const settings = {
		...DEFAULT_SETTINGS,
		calendars: [calendar],
		eventFolder: "Calendar",
		eventTitlePattern: "{{date:YYYY}}/{{title}} ({{date}})",
	};
	const importer = new EventImporter({ app, settings } as never, {} as never);
	return { importer, note, moves, folders };
}

const event: CalEvent = {
	id: "e1",
	uid: "e1",
	recurring: false,
	calendarId: "c1",
	title: "Party",
	start: new Date(2027, 0, 2, 20, 0),
	end: new Date(2027, 0, 2, 23, 0),
	allDay: false,
	location: "",
	description: "",
	organizer: "",
	attendees: [],
	meetingUrl: "",
};

const follow = (importer: EventImporter, note: TFile, oldDate: string) =>
	(importer as unknown as { pwFollowFolder: (n: TFile, e: CalEvent, d: string) => Promise<void> }).pwFollowFolder(
		note,
		event,
		oldDate
	);

describe("year folders", () => {
	it("moves a note to the new year's folder when its event moves to another year", async () => {
		const { importer, note, moves, folders } = setup("Calendar/2026/Party (2027-01-02).md");
		await follow(importer, note, "2026-12-31");
		expect(moves).toEqual(["Calendar/2026/Party (2027-01-02).md -> Calendar/2027/Party (2027-01-02).md"]);
		expect(folders.has("Calendar/2027")).toBe(true);
	});

	it("leaves a note you moved yourself, and one whose year didn't change", async () => {
		const mine = setup("Elsewhere/Party (2027-01-02).md");
		await follow(mine.importer, mine.note, "2026-12-31");
		expect(mine.moves).toEqual([]);
		const sameYear = setup("Calendar/2027/Party (2027-01-02).md");
		await follow(sameYear.importer, sameYear.note, "2027-01-01");
		expect(sameYear.moves).toEqual([]);
	});
});
