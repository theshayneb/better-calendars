import { CalendarSource } from "./types";
import { AttendeeFilter, AttendeeFormat } from "./util/attendees";
import { META_KEY, SyncMeta } from "./sync/merge";
import type { FeelingWords, JournalQuestion } from "./journal/logic";

export type WeekStart = "locale" | "sunday" | "monday";

export interface BetterCalendarsSettings {
	// Calendar view
	weekStart: WeekStart;
	showWeekNumbers: boolean;
	confirmBeforeCreate: boolean;
	openOnStartup: boolean;

	// Daily notes. Empty values fall back to the core Daily notes settings.
	dailyFolder: string;
	dailyFormat: string;
	dailyTemplate: string;
	/** Keep daily notes created for today and this many days ahead (0 = off). */
	dailyAutoCreateDays: number;

	// Event import
	calendars: CalendarSource[];
	autoImport: boolean;
	importDaysAhead: number;
	importDaysBack: number;
	refreshMinutes: number;
	eventFolder: string;
	eventTemplate: string;
	eventTitlePattern: string;
	attendeeFilter: AttendeeFilter;
	attendeeFormat: AttendeeFormat;
	/** Names/emails never listed as attendees (e.g. your own). */
	attendeeExclude: string;
	/** Folder with person notes to link guests to; empty searches the whole vault. */
	peopleFolder: string;
	/** Link guests without a person note as [[Name]]. */
	linkUnmatchedAttendees: boolean;
	/** Hide the event_id property in the Properties panel. */
	hideEventId: boolean;
	/** Frontmatter property holding the event's date; kept up to date when an event moves. */
	eventDateProperty: string;
	/** Frontmatter property holding the event's end date; updated (never added) when an event moves. */
	eventEndDateProperty: string;
	/** Write date and time (2026-10-12T15:00) into the date properties of timed events. */
	includeTimes: boolean;
	/** Frontmatter property for the guests list. */
	eventPeopleProperty: string;
	/** Fill template properties left empty (Date:, People:, Location:, ...) by name. */
	fillEmptyProperties: boolean;
	runTemplater: boolean;
	/** Keep the People property of event notes up to date with the guests. */
	syncPeople: boolean;
	/** People entries the plugin added, per event id; only these are ever removed again. */
	peopleAdded: Record<string, string[]>;
	/** Per event id: the file name the plugin gave the note and the event title it was made from. */
	noteNames: Record<string, { name: string; title: string }>;
	/** Events that already got a note: event id -> event start (ms). Deleting such a note doesn't bring it back. */
	imported: Record<string, number>;

	// Check-ins
	/** Foursquare Places API key (service key), for finding places. */
	fsqApiKey: string;
	/** Foursquare developer project, for signing in to Swarm. */
	swarmClientId: string;
	swarmClientSecret: string;
	/** Swarm access token; empty when not connected. */
	swarmToken: string;
	/** Display name of the connected Swarm account. */
	swarmUser: string;
	/** Folder of place notes. */
	placesFolder: string;

	// Steps (Google Health API)
	/** Write each day's step total into its daily note. */
	stepsEnabled: boolean;
	/** Daily note property for the step total. */
	stepsProperty: string;
	/** Google Cloud OAuth client ("Web application", redirect https://www.google.com). */
	healthClientId: string;
	healthClientSecret: string;
	/** Google refresh token; empty when not connected. */
	healthRefreshToken: string;
	/** Why the last attempt failed, shown in the settings; empty when fine. */
	healthProblem: string;
	/** Totals the plugin wrote, by day ("YYYY-MM-DD"): only these may be updated later. */
	stepsWritten: Record<string, number>;

	// Journal check-ins
	/** The evening check-in and the quick mood check. */
	journalEnabled: boolean;
	/** Daily note list property for the day's feelings (the quick and evening words). */
	feelingsProperty: string;
	/** Your own one-word Mood for the day: only filled when empty, or when you pick one. */
	moodProperty: string;
	/** Daily note list property the journal entries go in ("04:42pm: …"). */
	journalProperty: string;
	/** Tag added to the daily note with a "One good thing". */
	goodThingTag: string;
	/** Feeling words for the evening check-in, by kind. */
	feelingWords: FeelingWords;
	/** Words on the quick mood check. */
	quickWords: string[];
	/** Mood values, best first, for the suggestion; empty: the values in your notes, most used first. */
	moodOptions: string[];
	/** The 1–5 questions. */
	journalQuestions: JournalQuestion[];
	/** Where the day's question goes (its text) and its 1–5 answer: one question a day, taking turns. */
	questionProperty: string;
	ratingProperty: string;
	/** Hours between quick mood checks (0 = off). */
	quickEveryHours: number;
	/** Most quick mood checks a day. */
	quickMaxPerDay: number;
	/** Days whose evening check-in was saved, by day ("YYYY-MM-DD") → when. */
	journalDone: Record<string, number>;
	/** Property holding "lat, lng" in place notes. */
	geolinkProperty: string;
	/** Daily note property listing the places of the day. */
	dailyPlacesProperty: string;
	/** Hide the fsq property in the Properties panel. */
	hideFsq: boolean;
	/** The tags offered as chips. */
	checkinTags: string[];
	/** Set once "nyc" has been added to checkinTags, so removing it sticks. */
	nycTagAdded: boolean;
	/** Tags every place note gets. */
	alwaysTags: string[];
	/** A tag that brings others along, e.g. pizza -> food. */
	impliedTags: Record<string, string[]>;
	/** Foursquare category id -> remembered tag; "" means "no tag for this category". */
	categoryTags: Record<string, { name: string; tag: string }>;
	/** Swarm check-ins waiting to be posted (no signal, Foursquare down). */
	swarmQueue: QueuedSwarmCheckin[];
	/** Swarm check-in ids made from Obsidian (so the history review skips them). */
	swarmPostedIds: string[];
	/** Swarm check-in ids already reviewed (saved or skipped) in "Catch up on Swarm history". */
	swarmReviewed: string[];
	/** Swarm check-in ids skipped in the review ("Bring skipped back" puts them in the queue again). */
	swarmSkipped: string[];
	/** Places (Foursquare venue ids) skipped in the review: none of their visits are shown again. */
	swarmSkippedPlaces: string[];
	/** The rating chips, in order. */
	ratingOptions: string[];
	/** Edit times, for merging copies from other devices (see sync/merge.ts). */
	[META_KEY]?: SyncMeta;
}

export interface QueuedSwarmCheckin {
	venueId: string;
	placeName: string;
	shout: string;
	/** When the check-in happened (ms). */
	at: number;
	/** The device that queued it; only that device retries, so it's never posted twice. */
	device: string;
	attempts: number;
	lastError: string;
}

/** Longest import range in days (about 10 years). */
export const MAX_DAYS_AHEAD = 3650;

export const DEFAULT_SETTINGS: BetterCalendarsSettings = {
	weekStart: "locale",
	showWeekNumbers: false,
	confirmBeforeCreate: true,
	openOnStartup: true,

	dailyFolder: "",
	dailyFormat: "",
	dailyTemplate: "",
	dailyAutoCreateDays: 0,

	calendars: [],
	autoImport: true,
	importDaysAhead: 7,
	importDaysBack: 0,
	refreshMinutes: 30,
	eventFolder: "Events",
	eventTemplate: "",
	eventTitlePattern: "{{date}} {{title}}",
	eventDateProperty: "Date",
	eventEndDateProperty: "End_Date",
	eventPeopleProperty: "People",
	includeTimes: true,
	fillEmptyProperties: true,
	attendeeFilter: "accepted",
	attendeeFormat: "name",
	attendeeExclude: "",
	peopleFolder: "People",
	linkUnmatchedAttendees: false,
	hideEventId: true,
	runTemplater: true,
	imported: {},
	syncPeople: true,
	peopleAdded: {},
	noteNames: {},

	fsqApiKey: "",
	swarmClientId: "",
	swarmClientSecret: "",
	swarmToken: "",
	swarmUser: "",
	placesFolder: "Planning & Productivity/Travel",
	stepsEnabled: false,
	stepsProperty: "Steps",
	healthClientId: "",
	healthClientSecret: "",
	healthRefreshToken: "",
	healthProblem: "",
	stepsWritten: {},
	journalEnabled: true,
	feelingsProperty: "Feelings",
	moodProperty: "Mood",
	journalProperty: "Notes",
	goodThingTag: "good_thing",
	feelingWords: {
		good: ["happy", "good", "calm", "focused", "proud", "grateful", "energized", "loved", "productive"],
		between: ["tired", "meh", "bored", "scattered", "restless"],
		hard: ["anxious", "stressed", "sad", "frustrated", "overwhelmed", "lonely"],
	},
	quickWords: ["good", "calm", "focused", "tired", "scattered", "bored", "anxious", "stressed"],
	moodOptions: [],
	journalQuestions: [
		{ text: "Did I do my best to be present?", property: "Present" },
		{ text: "Did I take care of myself?", property: "Self_Care" },
	],
	questionProperty: "Daily_Question",
	ratingProperty: "Rating",
	quickEveryHours: 3,
	quickMaxPerDay: 3,
	journalDone: {},
	geolinkProperty: "Geolink",
	dailyPlacesProperty: "Places",
	hideFsq: true,
	checkinTags: ["dessert", "pizza", "tea", "food", "shopping", "sight", "museum", "activity", "outdoors", "nyc"],
	nycTagAdded: true,
	alwaysTags: ["place"],
	impliedTags: { pizza: ["food"], tea: ["food"], dessert: ["food"] },
	categoryTags: {},
	swarmQueue: [],
	swarmPostedIds: [],
	swarmReviewed: [],
	swarmSkipped: [],
	swarmSkippedPlaces: [],
	ratingOptions: ["💣", "⭐⭐", "⭐⭐⭐", "⭐⭐⭐⭐", "🩷"],
};

function normalizeFeelingWords(raw: unknown): FeelingWords {
	const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof FeelingWords, unknown>>;
	const list = (v: unknown, d: string[]) => (Array.isArray(v) ? v.filter((w): w is string => typeof w === "string") : [...d]);
	const d = DEFAULT_SETTINGS.feelingWords;
	return { good: list(o.good, d.good), between: list(o.between, d.between), hard: list(o.hard, d.hard) };
}

export function normalizeCalendar(raw: unknown): CalendarSource {
	const o = (raw ?? {}) as Record<string, unknown>;
	const str = (v: unknown, d: string) => (typeof v === "string" ? v : d);
	return {
		id: str(o.id, ""),
		name: str(o.name, "Calendar"),
		url: str(o.url, ""),
		color: str(o.color, "#4285f4"),
		enabled: o.enabled !== false,
		autoImport: o.autoImport !== false,
		folder: str(o.folder, ""),
		template: str(o.template, ""),
		titlePattern: str(o.titlePattern, ""),
		excludeAllDay: o.excludeAllDay !== false,
	};
}

/**
 * Settings as stored, filled up with defaults. Keys this version doesn't
 * know (from older or newer versions) are kept, so they're written back.
 */
export function normalizeSettings(raw: unknown): BetterCalendarsSettings {
	const loaded = (raw && typeof raw === "object" ? raw : {}) as Partial<BetterCalendarsSettings>;
	const arr = <T>(v: T[] | undefined, d: T[]): T[] => [...(Array.isArray(v) ? v : d)];
	const obj = <T extends object>(v: T | undefined, d: T): T =>
		({ ...(v && typeof v === "object" && !Array.isArray(v) ? v : d) });
	const settings: BetterCalendarsSettings = {
		...DEFAULT_SETTINGS,
		...loaded,
		calendars: arr(loaded.calendars, []).map(normalizeCalendar),
		imported: obj(loaded.imported, {}),
		peopleAdded: obj(loaded.peopleAdded, {}),
		noteNames: obj(loaded.noteNames, {}),
		checkinTags: arr(loaded.checkinTags, DEFAULT_SETTINGS.checkinTags),
		alwaysTags: arr(loaded.alwaysTags, DEFAULT_SETTINGS.alwaysTags),
		impliedTags: obj(loaded.impliedTags, DEFAULT_SETTINGS.impliedTags),
		categoryTags: obj(loaded.categoryTags, {}),
		swarmQueue: arr(loaded.swarmQueue, []),
		swarmPostedIds: arr(loaded.swarmPostedIds, []),
		swarmReviewed: arr(loaded.swarmReviewed, []),
		swarmSkipped: arr(loaded.swarmSkipped, []),
		swarmSkippedPlaces: arr(loaded.swarmSkippedPlaces, []),
		ratingOptions: arr(loaded.ratingOptions, DEFAULT_SETTINGS.ratingOptions),
		stepsWritten: obj(loaded.stepsWritten, {}),
		journalDone: obj(loaded.journalDone, {}),
		feelingWords: normalizeFeelingWords(loaded.feelingWords),
		quickWords: arr(loaded.quickWords, DEFAULT_SETTINGS.quickWords).filter((w) => typeof w === "string"),
		moodOptions: arr(loaded.moodOptions, []).filter((w) => typeof w === "string"),
		journalQuestions: arr(loaded.journalQuestions, DEFAULT_SETTINGS.journalQuestions)
			.filter((q) => q && typeof q === "object")
			.map((q) => ({ text: String(q.text ?? ""), property: String(q.property ?? "") })),
		nycTagAdded: true,
	};
	// Add "nyc" to an existing tag list once (1.1.2); removing it later sticks.
	if (!loaded.nycTagAdded && loaded.checkinTags) {
		if (!settings.checkinTags.some((t) => t.toLowerCase() === "nyc")) settings.checkinTags.push("nyc");
	}
	return settings;
}
