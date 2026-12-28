// Journal check-ins: the parts with no Obsidian in them (tested in tests/journal.test.ts).
import type { Moment } from "moment";

export interface FeelingWords {
	good: string[];
	between: string[];
	hard: string[];
}

export interface JournalQuestion {
	/** As asked, e.g. "Did I do my best to be present?" */
	text: string;
	/** The daily note property its 1–5 answer goes in, set once (rewording keeps it). */
	property: string;
}

/** "04:42pm", as in the owner's own Notes entries. */
export function entryTime(m: Moment): string {
	return m.format("hh:mma");
}

/** One Notes entry: "04:42pm: text". */
export function entry(time: string, text: string): string {
	return `${time}: ${text.trim()}`;
}

/** "Feeling scattered, tired", plus the line typed with it, if any. */
export function feelingsEntry(words: string[], line = ""): string {
	const said = line.trim();
	if (words.length === 0) return said;
	const feeling = `Feeling ${words.join(", ")}`;
	return said ? `${feeling}. ${said}` : feeling;
}

/** A frontmatter value as a list of strings (a list, "a, b", or one value). */
export function asList(v: unknown): string[] {
	if (v === null || v === undefined) return [];
	if (Array.isArray(v)) return v.flatMap((x) => asList(x));
	if (typeof v === "string") return v.split(",").map((s) => s.trim()).filter(Boolean);
	if (typeof v === "number" || typeof v === "boolean") return [String(v)];
	return [];
}

/** Empty for frontmatter: missing, null, "", or an empty list. */
export function isEmpty(v: unknown): boolean {
	return v === null || v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
}

/** The key a note uses for `name`, in whatever case it's written; `name` if it has none. */
export function keyFor(fm: Record<string, unknown> | null | undefined, name: string): string {
	const lower = name.toLowerCase();
	return Object.keys(fm ?? {}).find((k) => k.toLowerCase() === lower) ?? name;
}

/** `list` plus `more`, without repeating a word (case-insensitive), in order. */
export function union(list: string[], more: string[]): string[] {
	const out = [...list];
	const seen = new Set(list.map((w) => w.toLowerCase()));
	for (const w of more) {
		if (seen.has(w.toLowerCase())) continue;
		seen.add(w.toLowerCase());
		out.push(w);
	}
	return out;
}

/**
 * The Mood to suggest from the day's feelings: `choices` are best first, so
 * mostly good feelings point at the start, mostly hard ones at the end, and
 * in-between ones at the middle. null without choices or known feelings.
 */
export function suggestMood(feelings: string[], words: FeelingWords, choices: string[]): string | null {
	if (choices.length === 0) return null;
	const inList = (list: string[], w: string) => list.some((x) => x.toLowerCase() === w.toLowerCase());
	let sum = 0;
	let n = 0;
	for (const f of feelings) {
		if (inList(words.good, f)) sum += 1;
		else if (inList(words.hard, f)) sum -= 1;
		else if (!inList(words.between, f)) continue;
		n++;
	}
	if (n === 0) return null;
	const score = sum / n; // 1 = all good, -1 = all hard
	const i = Math.round(((1 - score) / 2) * (choices.length - 1));
	return choices[Math.min(choices.length - 1, Math.max(0, i))] ?? null;
}

/** The values a property has across notes, most used first (at most `max`). */
export function valuesByUse(values: unknown[], max = 8): string[] {
	const count = new Map<string, { name: string; n: number }>();
	for (const v of values) {
		for (const name of asList(v)) {
			const k = name.toLowerCase();
			const c = count.get(k);
			if (c) c.n++;
			else count.set(k, { name, n: 1 });
		}
	}
	return [...count.values()].sort((a, b) => b.n - a.n).slice(0, max).map((c) => c.name);
}

export interface DayContext {
	/** Timed events, "10:00am" etc.; all-day ones have time "". */
	events: { title: string; time: string }[];
	/** Place names (from the daily note's Places). */
	places: string[];
}

export interface Prompt {
	/** What the answer is about, put before it in the entry ("Joe's Pizza"); "" for a general question. */
	label: string;
	question: string;
}

const GENERAL: string[] = [
	"What do you want to remember about today?",
	"What's on your mind tonight?",
	"What made you laugh or smile today?",
	"What was the hardest part of today?",
	"Who did you think about today?",
	"What are you looking forward to?",
];

/** Questions about the day: its places first, then its events, then general ones. */
export function prompts(day: DayContext): Prompt[] {
	const out: Prompt[] = [];
	const seen = new Set<string>();
	for (const p of day.places) {
		const name = p.trim();
		if (!name || seen.has(name.toLowerCase())) continue;
		seen.add(name.toLowerCase());
		out.push({ label: name, question: `You went to ${name}. How was it?` });
	}
	for (const e of day.events) {
		const title = e.title.trim();
		if (!title || seen.has(title.toLowerCase())) continue;
		seen.add(title.toLowerCase());
		out.push({ label: title, question: `How did ${title} go?` });
	}
	for (const q of GENERAL) out.push({ label: "", question: q });
	return out;
}

/** "[[Joe's Pizza|Joe's]]" → "Joe's", "[[Folder/Joe's Pizza]]" → "Joe's Pizza", plain text as is. */
export function linkText(v: string): string {
	const m = /^\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*$/.exec(v);
	if (!m) return v.trim();
	if (m[2]) return m[2].trim();
	const target = (m[1] ?? "").split("#")[0] ?? "";
	return target.slice(target.lastIndexOf("/") + 1).trim();
}

/** A property name from a question: "Did I do my best to be present?" → "Present". */
export function propertyFrom(text: string): string {
	const core = text
		.replace(/[?.!]+$/g, "")
		.replace(/^\s*did i (do my best to|do my best|)\s*/i, "")
		.replace(/^(be|get|take|have|feel)\s+/i, "")
		.trim();
	const words = core.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 3);
	if (words.length === 0) return "";
	return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join("_");
}

/** The note's tags with `tag` added (a list stays a list; "a, b" text becomes a list). */
export function withTag(tags: unknown, tag: string): string[] {
	const clean = tag.replace(/^#/, "").trim();
	const list = asList(tags);
	if (!clean || list.some((t) => t.replace(/^#/, "").toLowerCase() === clean.toLowerCase())) return list;
	return [...list, clean];
}

/** Hours of the day when the quick check may come up (9 am to 9 pm). */
export const QUICK_FROM_HOUR = 9;
export const QUICK_UNTIL_HOUR = 21;

export interface QuickState {
	/** Local day ("YYYY-MM-DD") the count is for. */
	day: string;
	/** Times shown that day. */
	count: number;
	/** When it was last shown (ms). */
	last: number;
}

/** Whether the quick check is due: in the day's hours, `everyHours` since the last one, under `max` today. */
export function quickDue(
	now: Moment,
	state: QuickState,
	everyHours: number,
	max: number
): boolean {
	if (everyHours <= 0 || max <= 0) return false;
	const h = now.hours();
	if (h < QUICK_FROM_HOUR || h >= QUICK_UNTIL_HOUR) return false;
	const today = now.format("YYYY-MM-DD");
	const count = state.day === today ? state.count : 0;
	if (count >= max) return false;
	return now.valueOf() - state.last >= everyHours * 60 * 60 * 1000;
}

// ----- One (or a few) of the 1–5 questions a day -----

/** A small seeded random number generator (mulberry32), so a day always gets the same pick. */
function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The questions' order in round `round`: shuffled, never starting with the one the last round ended on. */
function rounds(n: number, upTo: number): number[][] {
	const out: number[][] = [];
	for (let r = 0; r <= upTo; r++) {
		const order = Array.from({ length: n }, (_, i) => i);
		const rnd = seeded(r * 7919 + n);
		for (let i = n - 1; i > 0; i--) {
			const j = Math.floor(rnd() * (i + 1));
			[order[i], order[j]] = [order[j]!, order[i]!];
		}
		const last = out[r - 1]?.[n - 1];
		if (n > 1 && order[0] === last) [order[0], order[1]] = [order[1]!, order[0]!];
		out.push(order);
	}
	return out;
}

const FIRST_DAY = Date.UTC(2020, 0, 1);

/**
 * Which of the questions to ask on `day` (YYYY-MM-DD): `perDay` of them (0, or as many as there are,
 * asks them all). They take turns: every question once in shuffled rounds, so none comes back before
 * the others have had their day, and never twice in a row. Questions already answered that day are
 * kept (they count toward `perDay`), so opening the check-in again shows what you answered.
 */
export function questionsForDay<T>(questions: T[], day: string, perDay: number, answered: (q: T) => boolean = () => false): T[] {
	const n = questions.length;
	if (perDay <= 0 || perDay >= n) return questions.slice();
	const picked = new Set<number>();
	questions.forEach((q, i) => {
		if (answered(q)) picked.add(i);
	});
	const index = Math.max(0, Math.round((Date.parse(`${day}T00:00:00Z`) - FIRST_DAY) / 86_400_000));
	const from = index * perDay;
	const order = rounds(n, Math.floor((from + 2 * n) / n));
	for (let pos = from; picked.size < perDay && pos < from + 2 * n; pos++) {
		const i = order[Math.floor(pos / n)]![pos % n]!;
		picked.add(i);
	}
	return questions.filter((_, i) => picked.has(i));
}
