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

describe("moving notes made before the year folders", () => {
	function vault(notes: Record<string, Record<string, unknown>>, calendars: CalendarSource[] = [calendar]) {
		const files = Object.keys(notes).map((path) =>
			Object.assign(new TFile(), {
				path,
				name: path.split("/").pop()!,
				basename: path.split("/").pop()!.replace(/\.md$/, ""),
				parent: { path: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/" },
			})
		);
		const folders = new Set<string>(["Calendar"]);
		const moves: string[] = [];
		const app = {
			vault: {
				getMarkdownFiles: () => files,
				getFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
				getAbstractFileByPath: (p: string) => (folders.has(p) ? new TFolder() : (files.find((f) => f.path === p) ?? null)),
				createFolder: async (p: string) => void folders.add(p),
			},
			metadataCache: { getFileCache: (f: TFile) => ({ frontmatter: notes[f.path] }) },
			fileManager: {
				renameFile: async (f: TFile, to: string) => {
					moves.push(`${f.path} -> ${to}`);
					f.path = to;
				},
			},
		};
		const settings = {
			...DEFAULT_SETTINGS,
			calendars,
			eventFolder: "Calendar",
			eventTitlePattern: "{{date:YYYY}}/{{title}} ({{date}})",
		};
		const plugin = { app, settings, manager: { allEvents: () => [] } };
		return { importer: new EventImporter(plugin as never, {} as never), moves, folders };
	}

	it("proposes event notes in the plain folder, each to its own year; leaves others alone", async () => {
		const { importer, moves, folders } = vault({
			"Calendar/Indy Book Club January 2027 (2027-01-25).md": { event_id: "a", Date: "2027-01-25T18:30" },
			"Calendar/Dinner (2026-11-02).md": { event_id: "b", Date: "2026-11-02" },
			"Calendar/2026/Already (2026-03-01).md": { event_id: "c", Date: "2026-03-01" },
			"Elsewhere/Moved by me (2026-04-01).md": { event_id: "d", Date: "2026-04-01" },
			"Calendar/Not an event.md": { Date: "2026-04-01" },
			"Calendar/No date.md": { event_id: "e" },
		});
		const proposals = importer.findFolderMoves();
		expect(proposals).toEqual([
			{ path: "Calendar/Dinner (2026-11-02).md", to: "Calendar/2026" },
			{ path: "Calendar/Indy Book Club January 2027 (2027-01-25).md", to: "Calendar/2027" },
		]);
		expect(await importer.applyFolderMoves([proposals[1]!])).toBe(1);
		expect(moves).toEqual([
			"Calendar/Indy Book Club January 2027 (2027-01-25).md -> Calendar/2027/Indy Book Club January 2027 (2027-01-25).md",
		]);
		expect(folders.has("Calendar/2027")).toBe(true);
	});

	it("leaves notes of a calendar with its own flat file name where they are", () => {
		const { importer } = vault({ "Calendar/Dinner.md": { event_id: "b", Date: "2026-11-02" } }, [
			{ ...calendar, titlePattern: "{{title}} ({{date}})" },
		]);
		// The note is in that calendar's folder and its own file name has no
		// folders, so that's already where a new note would go.
		expect(importer.findFolderMoves().map((p) => p.to)).toEqual([]);
	});
});
