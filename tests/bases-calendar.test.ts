import { describe, expect, it } from "vitest";
import {
	byDay,
	itemsFor,
	kindOf,
	monthDays,
	readDate,
	type CalendarNote,
	type CalendarOptions,
} from "../src/bases/calendar-logic";

const opts = (over: Partial<{ [K in keyof CalendarOptions]: Partial<CalendarOptions[K]> }> = {}): CalendarOptions => ({
	events: { on: true, idProperty: "event_id", dateProperty: "Date", endProperty: "End_Date", ...over.events },
	places: { on: true, tag: "place", visitsProperty: "Visits", ...over.places },
	outfits: { on: true, tag: "outfit", datesProperty: "Dates", ...over.outfits },
	other: { on: false, dateProperty: "Date", labelBy: "folder", ...over.other },
});

// Daily notes named like "Saturday, December 6th 2026" (a non-ISO format).
const parseDaily = (name: string) => {
	const m = /^\w+, (\w+) (\d+)\w* (\d{4})$/.exec(name);
	if (!m) return null;
	const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(m[1]!);
	return month < 0 ? null : `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
};
const iso = () => null;

function note(path: string, frontmatter: Record<string, unknown>, tags: string[] = []): CalendarNote {
	const basename = path.split("/").pop()!.replace(/\.md$/, "");
	const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
	return { path, basename, folder, tags, frontmatter };
}

describe("readDate", () => {
	it("reads plain dates, date-times and daily note links", () => {
		expect(readDate("2026-12-06", iso)).toEqual({ day: "2026-12-06", time: "", rest: "" });
		expect(readDate("2026-12-06T09:30", iso)).toEqual({ day: "2026-12-06", time: "09:30", rest: "" });
		expect(readDate("2026-12-06 9:05 · Brunch", iso)).toEqual({ day: "2026-12-06", time: "09:05", rest: "Brunch" });
		expect(readDate("[[2026-12-06]]", iso)?.day).toBe("2026-12-06");
		expect(readDate("[[Daily/2026-12-06|Sat]]", iso)?.day).toBe("2026-12-06");
		expect(readDate("[[Saturday, December 6th 2026]]", parseDaily)?.day).toBe("2026-12-06");
		expect(readDate("[[Journal/Saturday, December 6th 2026#Notes|Sat]]", parseDaily)?.day).toBe("2026-12-06");
	});

	it("ignores things that aren't dates", () => {
		expect(readDate("", iso)).toBeNull();
		expect(readDate("someday", iso)).toBeNull();
		expect(readDate("[[Some note]]", iso)).toBeNull();
		expect(readDate(null, iso)).toBeNull();
		expect(readDate({ a: 1 }, iso)).toBeNull();
	});
});

describe("itemsFor", () => {
	it("puts an event on its Date, spanning to an inclusive End_Date, title without the date", () => {
		const n = note("Events/2026-12-05 Holiday trip.md", { event_id: "abc", Date: "2026-12-05T18:00", End_Date: "2026-12-07" });
		const items = itemsFor(n, opts(), iso);
		expect(items.map((i) => [i.day, i.time, i.kind, i.title])).toEqual([
			["2026-12-05", "18:00", "event", "Holiday trip"],
			["2026-12-06", "", "event", "Holiday trip"],
			["2026-12-07", "", "event", "Holiday trip"],
		]);
	});

	it("caps a runaway event span", () => {
		const n = note("e.md", { event_id: "x", Date: "2026-01-01", End_Date: "2030-01-01" });
		expect(itemsFor(n, opts(), iso).length).toBe(62);
	});

	it("puts a place on each Visits line, with the time and note", () => {
		const n = note("Places/Prince Tea House.md", {
			Visits: ["2026-11-02 13:15 · Lunch with Sam", "2026-12-06 10:00", "not a date"],
		}, ["place", "food"]);
		expect(itemsFor(n, opts(), iso).map((i) => [i.day, i.time, i.kind, i.title, i.detail])).toEqual([
			["2026-11-02", "13:15", "place", "Prince Tea House", "Lunch with Sam"],
			["2026-12-06", "10:00", "place", "Prince Tea House", ""],
		]);
	});

	it("puts an outfit on each linked daily note, once per day", () => {
		const n = note("Outfits/Green coat.md", {
			Dates: ["[[Saturday, December 6th 2026]]", "[[Journal/Saturday, December 6th 2026|again]]", "[[Monday, December 1st 2026]]"],
		}, ["outfit"]);
		expect(itemsFor(n, opts(), parseDaily).map((i) => [i.day, i.kind])).toEqual([
			["2026-12-06", "outfit"],
			["2026-12-01", "outfit"],
		]);
	});

	it("matches nested tags and a single (non-list) value", () => {
		const n = note("o.md", { Dates: "[[2026-12-06]]" }, ["outfit/winter"]);
		expect(itemsFor(n, opts(), iso).map((i) => i.day)).toEqual(["2026-12-06"]);
	});

	it("shows other notes only when turned on, labelled by folder or first tag", () => {
		const n = note("Work/Projects/Launch.md", { date: "2026-12-06" }, ["work", "q4"]);
		expect(itemsFor(n, opts(), iso)).toEqual([]);
		expect(itemsFor(n, opts({ other: { on: true } }), iso)[0]).toMatchObject({ kind: "other", detail: "Projects" });
		expect(itemsFor(n, opts({ other: { on: true, labelBy: "tag" } }), iso)[0]?.detail).toBe("work");
	});

	it("classifies before filtering: a hidden kind never shows up as 'other'", () => {
		const ev = note("e.md", { event_id: "x", Date: "2026-12-06" });
		expect(kindOf(ev, opts())).toBe("event");
		expect(itemsFor(ev, opts({ events: { on: false }, other: { on: true } }), iso)).toEqual([]);
		const place = note("p.md", { Date: "2026-12-06", Visits: [] }, ["place"]);
		expect(itemsFor(place, opts({ other: { on: true } }), iso)).toEqual([]);
	});

	it("follows renamed properties and tags", () => {
		const n = note("p.md", { Been: ["2026-12-06"] }, ["spot"]);
		expect(itemsFor(n, opts({ places: { tag: "#spot", visitsProperty: "Been" } }), iso).length).toBe(1);
	});
});

describe("byDay and monthDays", () => {
	it("sorts all-day items first (by kind), then timed ones by time, outfits last", () => {
		const items = [
			...itemsFor(note("o.md", { Dates: ["[[2026-12-06]]"] }, ["outfit"]), opts(), iso),
			...itemsFor(note("e.md", { event_id: "x", Date: "2026-12-06" }), opts(), iso),
			...itemsFor(note("p.md", { Visits: ["2026-12-06 08:00"] }, ["place"]), opts(), iso),
		];
		expect(byDay(items).get("2026-12-06")!.map((i) => i.kind)).toEqual(["event", "place", "outfit"]);
	});

	it("lists an all-day event before the day's timed events", () => {
		const items = [
			...itemsFor(note("2026-12-06 Standup.md", { event_id: "a", Date: "2026-12-06T09:00" }), opts(), iso),
			...itemsFor(note("2026-12-06 Birthday.md", { event_id: "b", Date: "2026-12-06", End_Date: "2026-12-06" }), opts(), iso),
		];
		expect(byDay(items).get("2026-12-06")!.map((i) => i.title)).toEqual(["Birthday", "Standup"]);
	});

	it("lays out whole weeks from the week start", () => {
		const sun = monthDays(2026, 11, 0); // December 2026 starts on a Tuesday
		expect(sun[0]).toBe("2026-11-29");
		expect(sun.length % 7).toBe(0);
		expect(sun).toContain("2026-12-31");
		const mon = monthDays(2026, 11, 1);
		expect(mon[0]).toBe("2026-11-30");
		expect(monthDays(2026, 1, 0).length).toBe(28); // Feb 2026: Sunday the 1st, 4 rows
		expect(monthDays(2026, 7, 0).length).toBe(42); // Aug 2026: Saturday the 1st, 6 rows
	});
});
