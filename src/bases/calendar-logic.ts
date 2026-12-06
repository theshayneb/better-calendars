/**
 * The Calendar view for Bases: which notes show up on which days, and as
 * what. Pure (no Obsidian APIs), so it is unit-tested.
 */

export type CalendarKind = "event" | "place" | "outfit" | "other";

export const KIND_ORDER: CalendarKind[] = ["event", "place", "outfit", "other"];

export interface CalendarOptions {
	events: { on: boolean; idProperty: string; dateProperty: string; endProperty: string };
	places: { on: boolean; tag: string; visitsProperty: string };
	outfits: { on: boolean; tag: string; datesProperty: string };
	other: { on: boolean; dateProperty: string; labelBy: "folder" | "tag" };
}

export interface CalendarNote {
	path: string;
	basename: string;
	/** Parent folder path ("" for the vault root). */
	folder: string;
	/** Tags without "#", in the order the note has them. */
	tags: string[];
	frontmatter: Record<string, unknown>;
}

export interface CalendarItem {
	/** "YYYY-MM-DD" */
	day: string;
	/** "HH:mm", or "" for all day / no time. */
	time: string;
	kind: CalendarKind;
	title: string;
	/** Extra text: a visit's note, the folder or tag of another note. */
	detail: string;
	path: string;
}

/** Turns a daily-note link target ("2026-12-06", "Daily/Sat, Dec 6") into "YYYY-MM-DD", or null. */
export type DailyNameParser = (name: string) => string | null;

const ISO = /(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?/;
const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/;
/** Longest an event is drawn across (days), so a wrong end date can't fill the calendar. */
const MAX_SPAN_DAYS = 62;

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);

/** Find a property case-insensitively (people write `date`, `Date`, `DATE`). */
function prop(fm: Record<string, unknown>, name: string): unknown {
	const n = name.trim();
	if (!n) return undefined;
	if (n in fm) return fm[n];
	const lower = n.toLowerCase();
	for (const [k, v] of Object.entries(fm)) if (k.toLowerCase() === lower) return v;
	return undefined;
}

const pad = (n: number) => String(n).padStart(2, "0");
const normTime = (t: string | undefined) => {
	if (!t) return "";
	const [h, m] = t.split(":");
	return `${pad(Number(h))}:${m}`;
};

/**
 * A day (and time) from a property value: "2026-12-06", "2026-12-06T15:00",
 * "2026-12-06 15:00", or a link to a daily note ("[[2026-12-06]]",
 * "[[Daily/Saturday, December 6th 2026|Sat]]").
 */
export function readDate(value: unknown, parseDaily: DailyNameParser): { day: string; time: string; rest: string } | null {
	if (typeof value === "number") value = String(value);
	if (typeof value !== "string") return null;
	const text = value.trim();
	const link = LINK.exec(text);
	if (link && link.index <= 1) {
		const target = (link[1] ?? "").trim();
		const name = target.slice(target.lastIndexOf("/") + 1);
		const day = parseDaily(name) ?? ISO.exec(name)?.[1] ?? null;
		if (!day) return null;
		const after = text.slice(link.index + link[0].length);
		const time = /^\s*(\d{1,2}:\d{2})/.exec(after);
		return { day, time: normTime(time?.[1]), rest: cleanRest(time ? after.slice(time[0].length) : after) };
	}
	const m = ISO.exec(text);
	if (!m || m.index > 0) {
		const day = parseDaily(text);
		return day ? { day, time: "", rest: "" } : null;
	}
	return { day: m[1] ?? "", time: normTime(m[2]), rest: cleanRest(text.slice(m[0].length)) };
}

/** What follows the date in a visit line: " · Lunch with Sam" → "Lunch with Sam". */
function cleanRest(s: string): string {
	return s.replace(/^\s*[·\-–—:|]\s*/, "").trim();
}

function hasTag(tags: string[], tag: string): boolean {
	const t = tag.trim().replace(/^#/, "").toLowerCase();
	if (!t) return false;
	return tags.some((x) => {
		const y = x.replace(/^#/, "").toLowerCase();
		return y === t || y.startsWith(`${t}/`);
	});
}

/** "2026-12-05 Dinner with Ana" → "Dinner with Ana" (event file names start with the date). */
function eventTitle(basename: string): string {
	const stripped = basename.replace(/^\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}[:.]?\d{2})?\s*[-–—]?\s*/, "");
	return stripped || basename;
}

function addDays(day: string, n: number): string {
	const d = new Date(`${day}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/** Which kind a note is (events first, then places, outfits, anything else). */
export function kindOf(note: CalendarNote, o: CalendarOptions): CalendarKind {
	const id = prop(note.frontmatter, o.events.idProperty);
	if (typeof id === "string" && id) return "event";
	if (hasTag(note.tags, o.places.tag)) return "place";
	if (hasTag(note.tags, o.outfits.tag)) return "outfit";
	return "other";
}

/** Everything one note puts on the calendar. */
export function itemsFor(note: CalendarNote, o: CalendarOptions, parseDaily: DailyNameParser): CalendarItem[] {
	const kind = kindOf(note, o);
	const fm = note.frontmatter;
	const base = { kind, path: note.path };
	const out: CalendarItem[] = [];

	if (kind === "event") {
		if (!o.events.on) return [];
		const start = readDate(list(prop(fm, o.events.dateProperty))[0], parseDaily);
		if (!start) return [];
		const end = readDate(list(prop(fm, o.events.endProperty))[0], parseDaily);
		const title = eventTitle(note.basename);
		let day = start.day;
		for (let i = 0; i < MAX_SPAN_DAYS; i++) {
			out.push({ ...base, day, time: i === 0 ? start.time : "", title, detail: "" });
			if (!end || day >= end.day) break;
			day = addDays(day, 1);
		}
		return out;
	}

	if (kind === "place") {
		if (!o.places.on) return [];
		for (const v of list(prop(fm, o.places.visitsProperty))) {
			const d = readDate(v, parseDaily);
			if (d) out.push({ ...base, day: d.day, time: d.time, title: note.basename, detail: d.rest });
		}
		return out;
	}

	if (kind === "outfit") {
		if (!o.outfits.on) return [];
		const seen = new Set<string>();
		for (const v of list(prop(fm, o.outfits.datesProperty))) {
			const d = readDate(v, parseDaily);
			if (d && !seen.has(d.day)) {
				seen.add(d.day);
				out.push({ ...base, day: d.day, time: "", title: note.basename, detail: "" });
			}
		}
		return out;
	}

	if (!o.other.on) return [];
	const d = readDate(list(prop(fm, o.other.dateProperty))[0], parseDaily);
	if (!d) return [];
	const label =
		o.other.labelBy === "tag"
			? (note.tags[0]?.replace(/^#/, "") ?? "")
			: note.folder
				? note.folder.slice(note.folder.lastIndexOf("/") + 1)
				: "";
	return [{ ...base, day: d.day, time: d.time, title: note.basename, detail: label }];
}

/** Where an item goes in its day: all-day first, then timed, outfits at the bottom. */
const slot = (it: CalendarItem) => (it.kind === "outfit" ? 2 : it.time ? 1 : 0);

/** Items per day, each day sorted: all-day (no time) first by kind and title, then timed by time, outfits last. */
export function byDay(items: CalendarItem[]): Map<string, CalendarItem[]> {
	const map = new Map<string, CalendarItem[]>();
	for (const it of items) {
		const day = map.get(it.day);
		if (day) day.push(it);
		else map.set(it.day, [it]);
	}
	for (const day of map.values()) {
		day.sort(
			(a, b) =>
				slot(a) - slot(b) ||
				a.time.localeCompare(b.time) ||
				KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
				a.title.localeCompare(b.title)
		);
	}
	return map;
}

/**
 * The days shown for a month ("YYYY-MM-DD"), whole weeks starting on
 * `weekStart` (0 = Sunday): 5 or 6 rows.
 */
export function monthDays(year: number, month: number, weekStart: number): string[] {
	const first = new Date(Date.UTC(year, month, 1, 12));
	const offset = (first.getUTCDay() - weekStart + 7) % 7;
	const start = first.toISOString().slice(0, 10);
	const daysInMonth = new Date(Date.UTC(year, month + 1, 0, 12)).getUTCDate();
	const rows = Math.ceil((offset + daysInMonth) / 7);
	return Array.from({ length: rows * 7 }, (_, i) => addDays(start, i - offset));
}
