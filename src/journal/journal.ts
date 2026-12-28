// Journal check-ins: reading the day and writing to its daily note.
import { TFile, moment } from "obsidian";
import type { Moment } from "moment";
import type BetterCalendarsPlugin from "../main";
import { createDailyNote, dailyNoteConfig, getDailyNote } from "../daily/daily-notes";
import { markOwnWrite } from "../sync/settle";
import {
	DayContext,
	asList,
	entry,
	entryTime,
	feelingsEntry,
	isEmpty,
	keyFor,
	linkText,
	union,
	valuesByUse,
	withTag,
} from "./logic";

/** What the day's note holds already, for the evening check-in. */
export interface DaySoFar {
	feelings: string[];
	mood: string;
	/** The day's question as the note has it (text, and its 1–5 answer if any). */
	question: { text: string; rating: number | null } | null;
	context: DayContext;
	steps: number | null;
}

/** What the evening check-in saves. */
export interface EveningAnswers {
	feelings: string[];
	/** The Mood picked or suggested; "" for none. */
	mood: string;
	/** Picked by you (written even over a Mood already there). */
	moodPicked: boolean;
	/** The answer about the day, and what it was about ("" for a general question). */
	answer: { label: string; text: string } | null;
	goodThing: string;
	/** The day's question and its 1–5 answer; null when it wasn't answered. */
	question: { text: string; rating: number } | null;
}

function fmOf(plugin: BetterCalendarsPlugin, file: TFile | null): Record<string, unknown> {
	if (!file) return {};
	return (plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
}

export function dayNote(plugin: BetterCalendarsPlugin, date: Moment): TFile | null {
	return getDailyNote(plugin.app, dailyNoteConfig(plugin.app, plugin.settings), date);
}

/** The day so far: the note's feelings, Mood, answers and places, and the calendar's events. */
export function readDay(plugin: BetterCalendarsPlugin, date: Moment): DaySoFar {
	const s = plugin.settings;
	const fm = fmOf(plugin, dayNote(plugin, date));
	let question: DaySoFar["question"] = null;
	const text = s.questionProperty.trim() ? asList(fm[keyFor(fm, s.questionProperty.trim())])[0] ?? "" : "";
	if (text.trim()) {
		const v = s.ratingProperty.trim() ? fm[keyFor(fm, s.ratingProperty.trim())] : undefined;
		const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
		question = { text: text.trim(), rating: Number.isFinite(n) && n >= 1 && n <= 5 ? n : null };
	}
	const steps = fm[keyFor(fm, s.stepsProperty)];
	const events = (plugin.manager?.eventsOn(date.toDate()) ?? [])
		.filter((e) => e.title.trim())
		.map((e) => ({ title: e.title, time: e.allDay ? "" : entryTime(moment(e.start)) }));
	return {
		feelings: asList(fm[keyFor(fm, s.feelingsProperty)]),
		mood: asList(fm[keyFor(fm, s.moodProperty)])[0] ?? "",
		question,
		context: { events, places: asList(fm[keyFor(fm, s.dailyPlacesProperty)]).map(linkText) },
		steps: typeof steps === "number" ? steps : null,
	};
}

/** The Mood choices: yours from the settings, else the values in your notes, most used first. */
export function moodChoices(plugin: BetterCalendarsPlugin): string[] {
	const s = plugin.settings;
	if (s.moodOptions.length > 0) return [...s.moodOptions];
	return moodsInNotes(plugin);
}

export function moodsInNotes(plugin: BetterCalendarsPlugin): string[] {
	const prop = plugin.settings.moodProperty.trim();
	if (!prop) return [];
	const values: unknown[] = [];
	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const fm = plugin.app.metadataCache.getFileCache(f)?.frontmatter as Record<string, unknown> | undefined;
		if (!fm) continue;
		const v = fm[keyFor(fm, prop)];
		if (!isEmpty(v)) values.push(v);
	}
	return valuesByUse(values, 8);
}

/** Change the daily note for `date` (made from your template if it isn't there yet). */
async function changeDayNote(
	plugin: BetterCalendarsPlugin,
	date: Moment,
	change: (fm: Record<string, unknown>) => void
): Promise<TFile> {
	const file = await createDailyNote(plugin.app, plugin.settings, date);
	markOwnWrite(file.path);
	await plugin.app.fileManager.processFrontMatter(file, change);
	return file;
}

function addEntries(fm: Record<string, unknown>, prop: string, entries: string[]): void {
	if (entries.length === 0) return;
	const key = keyFor(fm, prop);
	const v = fm[key];
	const list = Array.isArray(v) ? v.map(String) : isEmpty(v) ? [] : [String(v)];
	fm[key] = [...list, ...entries];
}

/** The quick mood check: its words join the day's feelings, and one entry says how you felt. */
export async function saveQuick(plugin: BetterCalendarsPlugin, words: string[], line: string): Promise<void> {
	const s = plugin.settings;
	if (words.length === 0 && !line.trim()) return;
	const now = moment();
	await changeDayNote(plugin, now, (fm) => {
		if (words.length > 0 && s.feelingsProperty.trim()) {
			const key = keyFor(fm, s.feelingsProperty.trim());
			fm[key] = union(asList(fm[key]), words);
		}
		addEntries(fm, s.journalProperty.trim() || "Notes", [entry(entryTime(now), feelingsEntry(words, line))]);
	});
}

/** The evening check-in for `date`: feelings, Mood, the answer, one good thing and the 1–5 questions. */
export async function saveEvening(plugin: BetterCalendarsPlugin, date: Moment, a: EveningAnswers): Promise<void> {
	const s = plugin.settings;
	const time = entryTime(moment());
	const entries: string[] = [];
	if (a.answer && a.answer.text.trim()) {
		entries.push(entry(time, a.answer.label ? `${a.answer.label}: ${a.answer.text}` : a.answer.text));
	}
	if (a.goodThing.trim()) entries.push(entry(time, `Good thing: ${a.goodThing}`));
	await changeDayNote(plugin, date, (fm) => {
		if (s.feelingsProperty.trim()) {
			const key = keyFor(fm, s.feelingsProperty.trim());
			if (a.feelings.length > 0) fm[key] = [...a.feelings];
			else if (!isEmpty(fm[key])) fm[key] = [];
		}
		if (a.mood && s.moodProperty.trim()) {
			const key = keyFor(fm, s.moodProperty.trim());
			if (a.moodPicked || isEmpty(fm[key])) fm[key] = a.mood;
		}
		if (a.question && s.questionProperty.trim() && s.ratingProperty.trim()) {
			fm[keyFor(fm, s.questionProperty.trim())] = a.question.text;
			fm[keyFor(fm, s.ratingProperty.trim())] = a.question.rating;
		}
		addEntries(fm, s.journalProperty.trim() || "Notes", entries);
		if (a.goodThing.trim() && s.goodThingTag.trim()) {
			const key = keyFor(fm, "tags");
			fm[key] = withTag(fm[key], s.goodThingTag);
		}
	});
	s.journalDone[date.format("YYYY-MM-DD")] = Date.now();
	await plugin.saveSettings();
}
