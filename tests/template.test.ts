import { describe, expect, it } from "vitest";
import moment from "moment";
import { eventNotePath, renderDailyTemplate, renderEventTemplate, sanitizeFilename } from "../src/util/template";
import {
	fillEmptyProperties,
	findIsoDate,
	movedValue,
	withEventFrontmatter,
} from "../src/events/with-frontmatter";
import { CalEvent } from "../src/types";
import { buildPeopleIndex, emailsIn, linkEmailEntries, personKey, selectAttendees, syncPeople } from "../src/util/attendees";

describe("renderDailyTemplate", () => {
	const date = moment("2026-12-24", "YYYY-MM-DD");

	it("uses the note's own date, not today", () => {
		expect(renderDailyTemplate("# {{date}}", date, "YYYY-MM-DD", "2026-12-24")).toBe(
			"# 2026-12-24"
		);
		expect(renderDailyTemplate("{{date:dddd, MMMM D}}", date, "YYYY-MM-DD", "t")).toBe(
			"Thursday, December 24"
		);
	});

	it("handles title, offsets, yesterday and tomorrow", () => {
		const out = renderDailyTemplate(
			"{{title}}|{{yesterday}}|{{tomorrow}}|{{date+1w:YYYY-MM-DD}}|{{date-1M:YYYY-MM}}",
			date,
			"YYYY-MM-DD",
			"My title"
		);
		expect(out).toBe("My title|2026-12-23|2026-12-25|2026-12-31|2026-11");
	});

	it("formats {{time}} as HH:mm", () => {
		expect(renderDailyTemplate("{{time}}", date, "YYYY-MM-DD", "t")).toMatch(/^\d\d:\d\d$/);
	});
});

describe("renderEventTemplate", () => {
	const event: CalEvent = {
		id: "abc",
		uid: "abc",
		recurring: false,
		calendarId: "c1",
		title: "Team sync",
		start: new Date(2026, 9, 12, 9, 30),
		end: new Date(2026, 9, 12, 10, 15),
		allDay: false,
		location: "Room 1",
		description: "Agenda",
		organizer: "a@b.c",
		attendees: [
			{ name: "Ann", email: "ann@x.com", status: "accepted" },
			{ name: "Bob", email: "bob@x.com", status: "accepted" },
		],
		meetingUrl: "https://meet.google.com/xyz",
	};
	const ctx = { event, calendarName: "Work", attendees: [
			{ text: "Ann", link: "[[Ann]]" },
			{ text: "bob@x.com", link: "bob@x.com" },
		],
		dailyNoteLink: "[[2026-10-12]]" };

	it("files notes in year folders: '/' in the file name makes folders, variables work in the folder", () => {
		const folder = "Planning & Productivity/Calendar";
		expect(eventNotePath(folder, "{{date:YYYY}}/{{title}} ({{date}})", ctx)).toEqual({
			folder: "Planning & Productivity/Calendar/2026",
			name: "Team sync (2026-10-12)",
		});
		expect(eventNotePath(`${folder}/{{date:YYYY}}`, "{{title}} ({{date}})", ctx)).toEqual({
			folder: "Planning & Productivity/Calendar/2026",
			name: "Team sync (2026-10-12)",
		});
		expect(eventNotePath("", "{{date:YYYY}}/{{date:MM}}/{{title}}", ctx)).toEqual({
			folder: "2026/10",
			name: "Team sync",
		});
		// A "/" in the title doesn't make a folder.
		const slashed = { ...ctx, event: { ...event, title: "Q4/Q1 review" } };
		expect(eventNotePath("Events", "{{title}}", slashed)).toEqual({ folder: "Events", name: "Q4 Q1 review" });
		// No pattern change: same as before.
		expect(eventNotePath("Events", "{{date}} {{title}}", ctx)).toEqual({ folder: "Events", name: "2026-10-12 Team sync" });
	});

	it("fills the variables", () => {
		expect(
			renderEventTemplate(
				"{{date}} {{title}} {{start}}-{{end}} {{duration}} {{calendar}} {{daily_note}} {{attendees_wikilinks}} {{start:h:mm A}}",
				ctx
			)
		).toBe("2026-10-12 Team sync 09:30-10:15 45 Work [[2026-10-12]] [[Ann]], bob@x.com 9:30 AM");
	});

	it("gives the inclusive end date, also for all-day events", () => {
		expect(renderEventTemplate("{{end_date}}", ctx)).toBe("2026-10-12");
		const allDay = {
			...event,
			allDay: true,
			start: new Date(2026, 9, 12),
			end: new Date(2026, 9, 15),
		};
		expect(renderEventTemplate("{{end_date}} {{end_date:D MMM}}", { ...ctx, event: allDay })).toBe(
			"2026-10-14 14 Oct"
		);
		expect(
			renderEventTemplate("{{end_date}}", {
				...ctx,
				event: { ...allDay, end: new Date(2026, 9, 13) },
			})
		).toBe("2026-10-12");
	});

	it("writes attendees as a list property", () => {
		expect(renderEventTemplate("Attendees: {{attendees_property}}", ctx)).toBe(
			'Attendees: ["[[Ann]]", "bob@x.com"]'
		);
		expect(renderEventTemplate("{{attendees_property}}", { ...ctx, attendees: [] })).toBe("[]");
	});

	it("leaves unknown variables alone (e.g. for other plugins)", () => {
		expect(renderEventTemplate("{{nope}} {{title}}", ctx)).toBe("{{nope}} Team sync");
	});
});

describe("sanitizeFilename", () => {
	it("removes characters that are not allowed in note names", () => {
		expect(sanitizeFilename('2026-10-12 a/b: "c" [d] #e')).toBe("2026-10-12 a b c d e");
	});
});

describe("withEventFrontmatter", () => {
	it("adds the id and keeps the template's own Date", () => {
		expect(withEventFrontmatter("---\nDate: 2026-10-12\n---\nbody", "u::1", "Date", "2026-10-12")).toBe(
			'---\nevent_id: "u::1"\nDate: 2026-10-12\n---\nbody'
		);
	});

	it("adds the date property when the template has none", () => {
		expect(withEventFrontmatter("---\ntags: x\n---\nbody", "u", "Date", "2026-10-12")).toBe(
			'---\nevent_id: "u"\nDate: 2026-10-12\ntags: x\n---\nbody'
		);
	});

	it("creates frontmatter when there is none", () => {
		expect(withEventFrontmatter("# Hi\n", "u", "Date", "2026-10-12")).toBe(
			'---\nevent_id: "u"\nDate: 2026-10-12\n---\n# Hi\n'
		);
	});

	it("does not treat a lone horizontal rule as frontmatter", () => {
		expect(withEventFrontmatter("---\nno end", "u", "", "2026-10-12")).toBe(
			'---\nevent_id: "u"\n---\n---\nno end'
		);
	});
});

describe("findIsoDate", () => {
	it("finds the date in plain and linked values", () => {
		expect(findIsoDate("2026-10-12")).toBe("2026-10-12");
		expect(findIsoDate("[[2026-10-12]]")).toBe("2026-10-12");
		expect(findIsoDate(undefined)).toBeNull();
	});
});

describe("selectAttendees", () => {
	const list = [
		{ name: "Ann Lee", email: "ann@x.com", status: "accepted" as const },
		{ name: "", email: "bob@x.com", status: "accepted" as const },
		{ name: "Cat", email: "cat@x.com", status: "tentative" as const },
		{ name: "Dan", email: "dan@x.com", status: "declined" as const },
		{ name: "Me", email: "me@x.com", status: "needs-action" as const },
	];
	const opts = { filter: "accepted" as const, format: "name" as const, exclude: "", linkUnmatched: false };

	it("keeps accepted guests as plain text without person notes", () => {
		expect(selectAttendees(list, opts, null)).toEqual([
			{ text: "Ann Lee", link: "Ann Lee" },
			{ text: "bob@x.com", link: "bob@x.com" },
		]);
	});

	it("links guests to person notes by email, name or alias", () => {
		const people = buildPeopleIndex([
			{ linktext: "Ann", basename: "Ann", aliases: ["Ann Lee"], emails: [] },
			{ linktext: "People/Robert", basename: "Robert", aliases: [], emails: ["BOB@x.com"] },
			{ linktext: "Cat", basename: "Cat", aliases: [], emails: [] },
		]);
		expect(selectAttendees(list, { ...opts, filter: "accepted-maybe" }, people)).toEqual([
			{ text: "Ann", link: "[[Ann]]" },
			{ text: "Robert", link: "[[People/Robert]]" },
			{ text: "Cat", link: "[[Cat]]" },
		]);
	});

	it("matches by Email in any folder, but by name only in the People folder", () => {
		const people = buildPeopleIndex([
			{ linktext: "Contacts/Robert Smith", basename: "Robert Smith", aliases: [], emails: ["bob@x.com"], inFolder: false },
			{ linktext: "Projects/Ann Lee", basename: "Ann Lee", aliases: [], emails: [], inFolder: false },
		]);
		expect(selectAttendees(list, { ...opts, filter: "accepted" }, people).map((a) => a.link)).toEqual([
			"Ann Lee",
			"[[Contacts/Robert Smith]]",
		]);
		// A People-folder note wins over another note with the same email.
		const both = buildPeopleIndex([
			{ linktext: "Old/Bob", basename: "Bob", aliases: [], emails: ["bob@x.com"], inFolder: false },
			{ linktext: "People/Robert", basename: "Robert", aliases: [], emails: ["bob@x.com"], inFolder: true },
		]);
		expect(selectAttendees(list, { ...opts, filter: "accepted" }, both).map((a) => a.link)).toContain("[[People/Robert]]");
	});

	it("reads emails however they're written in the Email property", () => {
		expect(emailsIn({ Email: "Ann@X.com" })).toEqual(["ann@x.com"]);
		expect(emailsIn({ email: ["a@x.com", "mailto:b@y.org"], "E-mail": "Bob Lee <bob@z.co.uk>" })).toEqual([
			"a@x.com",
			"b@y.org",
			"bob@z.co.uk",
		]);
		expect(emailsIn({ EMAILS: "[c@x.com](mailto:c@x.com)" })).toEqual(["c@x.com"]);
		expect(emailsIn({ Email: "", Emails: null, Phone: "d@x.com" })).toEqual([]);
	});

	it("filters by reply, leaves out excluded people, can link unmatched guests", () => {
		expect(
			selectAttendees(
				list,
				{ ...opts, filter: "not-declined", format: "email", exclude: "ME@x.com, Cat", linkUnmatched: true },
				null
			).map((a) => a.link)
		).toEqual(["[[ann@x.com]]", "[[bob@x.com]]"]);
		expect(selectAttendees(list, { ...opts, filter: "all" }, null)).toHaveLength(5);
	});
});

describe("syncPeople upgrades plain emails", () => {
	it("replaces an email the plugin wrote with the person note's link", () => {
		const r = syncPeople(["bob@x.com", "[[Ann]]"], ["[[Ann]]", "[[People/Robert]]"], ["bob@x.com", "[[Ann]]"]);
		expect(r.list).toEqual(["[[Ann]]", "[[People/Robert]]"]);
		expect(r.added).toEqual(["[[Ann]]", "[[People/Robert]]"]);
	});
});

describe("linkEmailEntries", () => {
	const people = buildPeopleIndex([
		{ linktext: "Reference/People/Robert", basename: "Robert", aliases: [], emails: ["bob@x.com"], inFolder: false },
		{ linktext: "Ann", basename: "Ann", aliases: [], emails: ["ann@x.com"], inFolder: false },
	]);

	it("turns guest emails into links, however they're written, and leaves the rest", () => {
		const r = linkEmailEntries(["bob@x.com", "[[Cat]]", "Ann <ANN@x.com>", "dan@x.com", "Just text"], people);
		expect(r.list).toEqual(["[[Reference/People/Robert]]", "[[Cat]]", "[[Ann]]", "dan@x.com", "Just text"]);
		expect([...r.replaced]).toEqual([
			["bob@x.com", "[[Reference/People/Robert]]"],
			["Ann <ANN@x.com>", "[[Ann]]"],
		]);
	});

	it("doesn't duplicate a person already linked, and makes only approved changes", () => {
		expect(linkEmailEntries(["[[Robert]]", "[[bob@x.com]]"], people).list).toEqual(["[[Robert]]"]);
		const approved = new Map([["ann@x.com", "[[Ann]]"]]);
		expect(linkEmailEntries(["bob@x.com", "ann@x.com"], people, approved).list).toEqual(["bob@x.com", "[[Ann]]"]);
	});
});

describe("fillEmptyProperties", () => {
	const values = new Map([
		["date", "2026-10-12"],
		["end_date", "2026-10-13"],
		["people", '["[[Ann]]"]'],
		["location", '"Cafe: corner"'],
	]);

	it("fills empty properties by name, case-insensitively", () => {
		const body = "---\nDate:\nEnd_Date: \nPeople: []\nLocation: null\nTags:\n---\n# Body\nDate:\n";
		expect(fillEmptyProperties(body, values)).toBe(
			'---\nDate: 2026-10-12\nEnd_Date: 2026-10-13\nPeople: ["[[Ann]]"]\nLocation: "Cafe: corner"\nTags:\n---\n# Body\nDate:\n'
		);
	});

	it("leaves values, variables and list items alone", () => {
		const body = "---\nDate: 2020-01-01\nPeople:\n  - \"[[Bob]]\"\nLocation: here\n---\n";
		expect(fillEmptyProperties(body, values)).toBe(body);
	});

	it("does nothing without frontmatter", () => {
		expect(fillEmptyProperties("Date:\n", values)).toBe("Date:\n");
	});
});

describe("movedValue", () => {
	it("updates date-times, dates and links, keeping their shape", () => {
		expect(movedValue("2026-10-12T15:00", "2026-10-13", "2026-10-13T16:30")).toBe("2026-10-13T16:30");
		expect(movedValue("2026-10-12", "2026-10-13", "2026-10-13T16:30")).toBe("2026-10-13");
		expect(movedValue("[[2026-10-12]]", "2026-10-13", null)).toBe("[[2026-10-13]]");
		expect(movedValue("2026-10-12T15:00", "2026-10-12", null)).toBe("2026-10-12");
	});

	it("notices a time change on the same day", () => {
		expect(movedValue("2026-10-12T15:00", "2026-10-12", "2026-10-12T17:00")).toBe("2026-10-12T17:00");
	});

	it("returns null when nothing changed or there is no date", () => {
		expect(movedValue("2026-10-12T15:00", "2026-10-12", "2026-10-12T15:00")).toBeNull();
		expect(movedValue("2026-10-12T15:00:00", "2026-10-12", "2026-10-12T15:00")).toBeNull();
		expect(movedValue("2026-10-12", "2026-10-12", "2026-10-12T15:00")).toBeNull();
		expect(movedValue("soon", "2026-10-12", null)).toBeNull();
		expect(movedValue(undefined, "2026-10-12", null)).toBeNull();
	});
});

describe("syncPeople", () => {
	it("adds guests who accepted later", () => {
		const r = syncPeople(["[[Ann]]"], ["[[Ann]]", "[[Bob]]"], ["[[Ann]]"]);
		expect(r.list).toEqual(["[[Ann]]", "[[Bob]]"]);
		expect(r.added).toEqual(["[[Ann]]", "[[Bob]]"]);
		expect(r.changed).toBe(true);
	});

	it("removes only guests the plugin added", () => {
		const r = syncPeople(["[[Ann]]", "[[Bob]]", "[[My friend]]"], ["[[Bob]]"], ["[[Ann]]", "[[Bob]]"]);
		expect(r.list).toEqual(["[[Bob]]", "[[My friend]]"]);
		expect(r.added).toEqual(["[[Bob]]"]);
		expect(r.changed).toBe(true);
	});

	it("keeps people added by hand, even if they are guests who declined", () => {
		const r = syncPeople(["[[Dan]]"], [], []);
		expect(r.list).toEqual(["[[Dan]]"]);
		expect(r.changed).toBe(false);
	});

	it("matches links loosely and changes nothing when up to date", () => {
		const r = syncPeople(["[[People/Ann Lee|Ann]]"], ["[[Ann Lee]]"], ["[[Ann Lee]]"]);
		expect(r.list).toEqual(["[[People/Ann Lee|Ann]]"]);
		expect(r.changed).toBe(false);
		expect(personKey("[[People/Ann Lee.md|A]]")).toBe("ann lee");
	});

	it("does not add a guest again after you removed them", () => {
		const r = syncPeople([], ["[[Ann]]"], ["[[Ann]]"]);
		expect(r.list).toEqual([]);
		expect(r.added).toEqual(["[[Ann]]"]);
		expect(r.changed).toBe(false);
	});
});
