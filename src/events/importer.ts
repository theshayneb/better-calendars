import { App, Notice, TFile, moment, normalizePath } from "obsidian";
import type BetterCalendarsPlugin from "../main";
import { CalEvent, CalendarSource } from "../types";
import { dailyNoteConfig, dailyNoteLink } from "../daily/daily-notes";
import {
	DEFAULT_EVENT_TEMPLATE,
	EventTemplateContext,
	eventEndDate,
	renderEventTemplate,
	eventNotePath,
	sanitizeFilename,
} from "../util/template";
import { createNote } from "../util/templater";
import { markOwnWrite } from "../sync/settle";
import { ConfirmModal } from "../ui/modals";
import { importAction } from "./import-logic";
import {
	AttendeeText,
	PersonNote,
	buildPeopleIndex,
	emailsIn,
	linkEmailEntries,
	personKey,
	selectAttendees,
	syncPeople,
} from "../util/attendees";
import {
	FM_EVENT_ID,
	FM_LEGACY_EVENT_DATE,
	fillEmptyProperties,
	findIsoDate,
	movedValue,
	withEventFrontmatter,
} from "./with-frontmatter";
import {
	ensureFolder,
	joinPath,
	resolveTemplateFile,
	uniquePath,
} from "../util/vault";

/** Finds event notes by the `event_id` in their frontmatter. */
export class EventNoteIndex {
	private byId: Map<string, TFile> | null = null;

	constructor(private readonly plugin: BetterCalendarsPlugin) {
		const app = plugin.app;
		const invalidate = () => {
			this.byId = null;
		};
		plugin.registerEvent(app.metadataCache.on("changed", invalidate));
		plugin.registerEvent(app.metadataCache.on("resolved", invalidate));
		plugin.registerEvent(app.vault.on("delete", invalidate));
		plugin.registerEvent(app.vault.on("rename", invalidate));
	}

	get(eventId: string): TFile | null {
		if (!this.byId) this.byId = this.build();
		return this.byId.get(eventId) ?? null;
	}

	private build(): Map<string, TFile> {
		const map = new Map<string, TFile>();
		const { vault, metadataCache } = this.plugin.app;
		for (const file of vault.getMarkdownFiles()) {
			const id: unknown =
				metadataCache.getFileCache(file)?.frontmatter?.[FM_EVENT_ID];
			if (typeof id === "string" && id && !map.has(id)) map.set(id, file);
		}
		return map;
	}
}

export interface ImportResult {
	/** Notes created in this run. */
	created: number;
	/** Events in the window whose note was created before and has since been deleted. */
	skipped: number;
	/** Events in the import window, from calendars that import automatically. */
	inWindow: number;
	/** Background run stopped creating notes because Sync got busy; try again once it settles. */
	deferred: boolean;
}

export class EventImporter {
	private importing: Promise<ImportResult> | null = null;

	constructor(
		private readonly plugin: BetterCalendarsPlugin,
		private readonly index: EventNoteIndex
	) {}

	private get app(): App {
		return this.plugin.app;
	}

	calendarFor(event: CalEvent): CalendarSource | undefined {
		return this.plugin.settings.calendars.find(
			(c) => c.id === event.calendarId
		);
	}

	findNote(event: CalEvent): TFile | null {
		return this.index.get(event.id);
	}

	/**
	 * Create notes for every event in the import window that doesn't have
	 * one yet. Events whose note was created before (and maybe deleted
	 * since) are left alone.
	 */
	importNow(background: boolean): Promise<ImportResult> {
		if (this.importing) return this.importing;
		this.importing = this.doImport(background).finally(() => {
			this.importing = null;
		});
		return this.importing;
	}

	private async doImport(background: boolean): Promise<ImportResult> {
		const settings = this.plugin.settings;
		const from = moment()
			.startOf("day")
			.subtract(Math.max(0, settings.importDaysBack), "days");
		const to = moment()
			.startOf("day")
			.add(Math.max(0, settings.importDaysAhead) + 1, "days");

		let created = 0;
		let skipped = 0;
		let inWindow = 0;
		let deferred = false;
		let changed = false;
		for (const event of this.plugin.manager.allEvents()) {
			const calendar = this.calendarFor(event);
			if (!calendar || !calendar.enabled || !calendar.autoImport) continue;
			if (event.start < from.toDate() || event.start >= to.toDate()) continue;
			inWindow++;

			const note = this.findNote(event);
			const action = importAction({
				hasNote: note !== null,
				recorded: settings.imported[event.id] !== undefined,
				background,
				settled: background && this.plugin.settle.settled(),
			});
			if (note) {
				await this.followReschedule(note, event);
				if (await this.followPeople(note, event)) changed = true;
				if (await this.followTitle(note, event)) changed = true;
				if (settings.imported[event.id] === undefined) {
					settings.imported[event.id] = event.start.getTime();
					changed = true;
				}
				continue;
			}
			if (action === "skip") {
				skipped++;
				continue;
			}
			if (action === "wait") {
				// Notes from other devices may be arriving: don't create one now.
				deferred = true;
				continue;
			}

			try {
				await this.createNote(event, calendar);
				settings.imported[event.id] = event.start.getTime();
				changed = true;
				created++;
			} catch (e) {
				console.warn(
					`[Better Calendars] could not create a note for "${event.title}"`,
					e
				);
			}
		}

		// Forget old entries so the record doesn't grow forever.
		const cutoff = moment()
			.startOf("day")
			.subtract(Math.max(0, settings.importDaysBack) + 60, "days")
			.valueOf();
		for (const [id, start] of Object.entries(settings.imported)) {
			if (start < cutoff) {
				delete settings.imported[id];
				changed = true;
			}
		}
		for (const id of Object.keys(settings.peopleAdded)) {
			if (settings.imported[id] === undefined) {
				delete settings.peopleAdded[id];
				changed = true;
			}
		}
		for (const id of Object.keys(settings.noteNames)) {
			if (settings.imported[id] === undefined) {
				delete settings.noteNames[id];
				changed = true;
			}
		}

		if (changed) await this.plugin.saveSettings();
		return { created, skipped, inWindow, deferred };
	}

	/** Open the event's note, creating it first if needed. */
	async openOrCreate(event: CalEvent, newTab: boolean): Promise<void> {
		const open = (file: TFile) => this.app.workspace.getLeaf(newTab ? "tab" : false).openFile(file);
		const existing = this.findNote(event);
		if (existing) {
			await open(existing);
			return;
		}
		const calendar = this.calendarFor(event);
		if (!calendar) {
			new Notice("Better Calendars: calendar not found.");
			return;
		}
		// Another device may have recorded this note since the last sync.
		await this.plugin.syncSettings();
		const create = async () => {
			const raced = this.findNote(event);
			if (raced) return open(raced);
			const note = await this.createNote(event, calendar);
			this.plugin.settings.imported[event.id] = event.start.getTime();
			await this.plugin.saveSettings();
			await open(note);
		};
		if (this.plugin.settings.imported[event.id] !== undefined) {
			new ConfirmModal(
				this.app,
				"Create the note again?",
				"A note for this event was created before: on another device and not synced here yet, or deleted since. Creating one now can leave two notes for this event.",
				"Create",
				create
			).open();
			return;
		}
		await create();
	}

	/** The folder and file name patterns for a calendar's notes. */
	private pwPatterns(calendar: CalendarSource): { folderPattern: string; pattern: string } {
		const settings = this.plugin.settings;
		return {
			folderPattern: (calendar.folder || settings.eventFolder).trim(),
			pattern: calendar.titlePattern.trim() || settings.eventTitlePattern.trim() || "{{date}} {{title}}",
		};
	}

	/** The folder an event's note goes in when it starts at `start` (guest variables empty). */
	private pwFolderFor(event: CalEvent, calendar: CalendarSource, start: Date): string {
		const { folderPattern, pattern } = this.pwPatterns(calendar);
		const end = new Date(start.getTime() + (event.end.getTime() - event.start.getTime()));
		return eventNotePath(folderPattern, pattern, {
			event: { ...event, start, end },
			calendarName: calendar.name,
			attendees: [],
			dailyNoteLink: "",
		}).folder;
	}

	async createNote(event: CalEvent, calendar: CalendarSource): Promise<TFile> {
		const settings = this.plugin.settings;
		const { folderPattern, pattern } = this.pwPatterns(calendar);
		const templatePath = (calendar.template || settings.eventTemplate).trim();

		let template = DEFAULT_EVENT_TEMPLATE;
		if (templatePath) {
			const file = resolveTemplateFile(this.app, templatePath);
			if (file) {
				template = await this.app.vault.cachedRead(file);
			} else {
				new Notice(
					`Better Calendars: event template "${templatePath}" not found, using the built-in one.`
				);
			}
		}

		// The folder is needed to match guests to person notes, so it's worked
		// out first (guest variables are empty in folder names).
		const folder = this.pwFolderFor(event, calendar, event.start);
		const ctx: EventTemplateContext = {
			event,
			calendarName: calendar.name,
			attendees: this.attendeesFor(event, joinPath(folder, "event.md")),
			dailyNoteLink: dailyNoteLink(
				dailyNoteConfig(this.app, settings),
				moment(event.start)
			),
		};
		const name = eventNotePath(folderPattern, pattern, ctx).name || "Untitled event";
		let path = joinPath(folder, `${name}.md`);

		// Already there (e.g. created on another device and synced before
		// the metadata cache caught up): reuse it.
		const existing = this.app.vault.getFileByPath(path);
		if (existing && (await this.noteHasId(existing, event.id))) return existing;
		path = uniquePath(this.app, path);

		let rendered = renderEventTemplate(template, ctx);
		if (settings.fillEmptyProperties) {
			rendered = fillEmptyProperties(rendered, this.propertyValues(ctx));
		}
		const body = withEventFrontmatter(
			rendered,
			event.id,
			settings.eventDateProperty.trim(),
			this.dateValue(event, "start")
		);
		if (folder) await ensureFolder(this.app, folder);
		markOwnWrite(path);
		const file = await createNote(this.app, path, body, settings.runTemplater);
		settings.noteNames[event.id] = { name: file.basename, title: event.title };
		// Remember which guests we wrote, so only those are ever removed again.
		if (ctx.attendees.length > 0) {
			settings.peopleAdded[event.id] = ctx.attendees.map((a) => a.link);
		}
		return file;
	}

	/** 2026-10-12T15:00 (timed events, if times are on) or 2026-10-12. The end date of all-day events is inclusive. */
	private dateValue(e: CalEvent, which: "start" | "end"): string {
		const dateTime = this.dateTimeOf(e, which);
		if (dateTime) return dateTime;
		return which === "start" ? moment(e.start).format("YYYY-MM-DD") : eventEndDate(e);
	}

	private dateTimeOf(e: CalEvent, which: "start" | "end"): string | null {
		if (e.allDay || !this.plugin.settings.includeTimes) return null;
		return moment(which === "start" ? e.start : e.end).format("YYYY-MM-DDTHH:mm");
	}

	private attendeesFor(event: CalEvent, sourcePath: string): AttendeeText[] {
		const settings = this.plugin.settings;
		return selectAttendees(
			event.attendees,
			{
				filter: settings.attendeeFilter,
				format: settings.attendeeFormat,
				exclude: settings.attendeeExclude,
				linkUnmatched: settings.linkUnmatchedAttendees,
			},
			event.attendees.length > 0 ? this.peopleIndex(sourcePath) : null
		);
	}

	/**
	 * Add guests who accepted since, and remove guests the plugin added who
	 * declined or were taken off the invite. Only touches notes that have the
	 * People property. Returns true when the plugin's record changed.
	 */
	private async followPeople(note: TFile, event: CalEvent): Promise<boolean> {
		const settings = this.plugin.settings;
		const prop = settings.eventPeopleProperty.trim();
		if (!settings.syncPeople || !prop) return false;
		const fm = this.app.metadataCache.getFileCache(note)?.frontmatter;
		if (!fm || !(prop in fm)) return false;

		const raw: unknown = fm[prop];
		const current = Array.isArray(raw)
			? raw.filter((v): v is string => typeof v === "string")
			: typeof raw === "string" && raw.trim()
				? [raw]
				: [];
		const wanted = this.attendeesFor(event, note.path).map((a) => a.link);
		let added = settings.peopleAdded[event.id];
		if (!added) {
			// Notes from before this was tracked: count the entries that are
			// guests of this event as ours.
			const guests = new Set(
				selectAttendees(
					event.attendees,
					{
						filter: "all",
						format: settings.attendeeFormat,
						exclude: "",
						linkUnmatched: settings.linkUnmatchedAttendees,
					},
					event.attendees.length > 0 ? this.peopleIndex(note.path) : null
				).flatMap((a) => [personKey(a.link), personKey(a.text)])
			);
			// Also their plain email and name, so an email written before a
			// person note existed is replaced by the link, not kept beside it.
			for (const a of event.attendees) {
				for (const v of [a.email, a.name]) if (v) guests.add(personKey(v));
			}
			added = current.filter((v) => guests.has(personKey(v)));
		}

		const result = syncPeople(current, wanted, added);
		if (result.changed) {
			markOwnWrite(note.path);
			await this.app.fileManager.processFrontMatter(
				note,
				(data: Record<string, unknown>) => {
					data[prop] = result.list;
				}
			);
		}
		const before = JSON.stringify(settings.peopleAdded[event.id] ?? null);
		settings.peopleAdded[event.id] = result.added;
		return before !== JSON.stringify(result.added);
	}

	/** Values for empty template properties, by lower-case property name. */
	private propertyValues(ctx: EventTemplateContext): Map<string, string> {
		const settings = this.plugin.settings;
		const e = ctx.event;
		const values = new Map<string, string>();
		const set = (names: string[], value: string) => {
			if (!value) return;
			for (const n of names) {
				const key = n.trim().toLowerCase();
				if (key && !values.has(key)) values.set(key, value);
			}
		};
		const text = (s: string) => (s ? JSON.stringify(s) : "");
		const time = (d: Date) => (e.allDay ? "" : text(moment(d).format("HH:mm")));
		set([settings.eventDateProperty, "date"], this.dateValue(e, "start"));
		set([settings.eventEndDateProperty, "end_date", "end date"], this.dateValue(e, "end"));
		if (ctx.attendees.length > 0) {
			set(
				[settings.eventPeopleProperty, "people", "attendees", "participants"],
				`[${ctx.attendees.map((a) => JSON.stringify(a.link)).join(", ")}]`
			);
		}
		set(["title"], text(e.title));
		set(["start", "start_time", "start time"], time(e.start));
		set(["end", "end_time", "end time"], time(e.end));
		set(
			["time"],
			e.allDay ? text("All day") : text(`${moment(e.start).format("HH:mm")}–${moment(e.end).format("HH:mm")}`)
		);
		set(["location", "where", "place"], text(e.location));
		set(["link", "url", "meeting_url", "meeting link", "meeting_link"], text(e.meetingUrl));
		set(["organizer", "organiser"], text(e.organizer));
		set(["calendar"], text(ctx.calendarName));
		set(["description"], text(e.description));
		set(["daily_note", "daily note", "day"], text(ctx.dailyNoteLink));
		return values;
	}

	/** Person notes in the People folder (or the whole vault), for linking guests. */
	/**
	 * Event notes that aren't in the folder the current folder and file name
	 * settings give them (e.g. made before "{{date:YYYY}}/..." was set). Only
	 * notes still in the plain event folder are proposed; notes you put
	 * somewhere else are left alone. Changes nothing.
	 */
	findFolderMoves(): FolderMoveProposal[] {
		const settings = this.plugin.settings;
		const byId = new Map(this.plugin.manager.allEvents().map((e) => [e.id, e]));
		const blank: CalendarSource = {
			id: "",
			name: "",
			url: "",
			color: "",
			enabled: true,
			autoImport: true,
			folder: "",
			template: "",
			titlePattern: "",
			excludeAllDay: false,
		};
		const calendars = [...settings.calendars, blank];
		const out: FolderMoveProposal[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const id: unknown = fm?.[FM_EVENT_ID];
			if (!fm || typeof id !== "string" || !id) continue;
			const prop = settings.eventDateProperty.trim();
			const day = findIsoDate(prop ? fm[prop] : undefined) ?? findIsoDate(fm.event_date);
			if (!day) continue;
			const known = byId.get(id);
			const start = moment(day, "YYYY-MM-DD").toDate();
			const event: CalEvent = known
				? { ...known, start, end: start }
				: {
						id,
						uid: id,
						recurring: false,
						calendarId: "",
						title: settings.noteNames[id]?.title ?? file.basename,
						start,
						end: start,
						allDay: true,
						location: "",
						description: "",
						organizer: "",
						attendees: [],
						meetingUrl: "",
					};
			const parent = normalizePath(file.parent?.path ?? "/");
			// The note's calendar when it's known; otherwise the first calendar
			// whose plain folder the note is in (the main settings last).
			const own = known ? this.calendarFor(known) : undefined;
			const candidates = own ? [own] : calendars;
			for (const calendar of candidates) {
				const { folderPattern } = this.pwPatterns(calendar);
				const plain = normalizePath(
					eventNotePath(folderPattern, "x", { event, calendarName: calendar.name, attendees: [], dailyNoteLink: "" })
						.folder || "/"
				);
				if (plain !== parent) continue;
				const to = this.pwFolderFor(event, calendar, start);
				if (normalizePath(to || "/") !== parent) out.push({ path: file.path, to });
				break;
			}
		}
		return out.sort((a, b) => a.to.localeCompare(b.to) || a.path.localeCompare(b.path));
	}

	/** Move the approved notes. Returns how many moved. */
	async applyFolderMoves(approved: FolderMoveProposal[]): Promise<number> {
		let count = 0;
		for (const { path, to } of approved) {
			const file = this.app.vault.getFileByPath(path);
			if (!file) continue;
			if (to) await ensureFolder(this.app, to);
			const target = uniquePath(this.app, joinPath(to, file.name));
			markOwnWrite(file.path, target);
			await this.app.fileManager.renameFile(file, target);
			count++;
		}
		return count;
	}

	/**
	 * Notes whose People property has guest emails that match a person
	 * note's Email, with the link each would get. Changes nothing.
	 */
	findEmailLinks(): EmailLinkProposal[] {
		const prop = this.plugin.settings.eventPeopleProperty.trim();
		if (!prop) return [];
		const people = this.peopleIndex("");
		const out: EmailLinkProposal[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
			if (!fm || !(prop in fm)) continue;
			const { replaced } = linkEmailEntries(stringList(fm[prop]), people);
			if (replaced.size === 0) continue;
			out.push({ path: file.path, changes: [...replaced].map(([from, to]) => ({ from, to })) });
		}
		return out.sort((a, b) => a.path.localeCompare(b.path));
	}

	/** Make the approved changes from `findEmailLinks`. Returns how many entries were linked. */
	async applyEmailLinks(approved: EmailLinkProposal[]): Promise<number> {
		const settings = this.plugin.settings;
		const prop = settings.eventPeopleProperty.trim();
		if (!prop) return 0;
		const people = this.peopleIndex("");
		let count = 0;
		for (const { path, changes } of approved) {
			const file = this.app.vault.getFileByPath(path);
			if (!file || changes.length === 0) continue;
			const allowed = new Map(changes.map((c) => [c.from, c.to]));
			let done = new Map<string, string>();
			markOwnWrite(file.path);
			await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
				const result = linkEmailEntries(stringList(data[prop]), people, allowed);
				if (result.replaced.size === 0) return;
				data[prop] = result.list;
				done = result.replaced;
			});
			count += done.size;
			// The plugin's record of guests it added follows the new links.
			const id: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.[FM_EVENT_ID];
			const record = typeof id === "string" ? settings.peopleAdded[id] : undefined;
			if (record && done.size > 0) {
				const byKey = new Map([...done].map(([from, to]) => [personKey(from), to]));
				const next: string[] = [];
				for (const v of record) {
					const to = byKey.get(personKey(v)) ?? v;
					if (!next.some((n) => personKey(n) === personKey(to))) next.push(to);
				}
				settings.peopleAdded[id as string] = next;
			}
		}
		if (count > 0) await this.plugin.saveSettings();
		return count;
	}

	private peopleIndex(sourcePath: string) {
		const { vault, metadataCache } = this.app;
		const folder = this.plugin.settings.peopleFolder.trim().replace(/^\/+|\/+$/g, "");
		const notes: PersonNote[] = [];
		for (const file of vault.getMarkdownFiles()) {
			const inFolder = !folder || file.path.startsWith(`${folder}/`);
			const fm = metadataCache.getFileCache(file)?.frontmatter ?? {};
			const emails = emailsIn(fm);
			// Outside the People folder only a note with an email can match.
			if (!inFolder && emails.length === 0) continue;
			const list = (v: unknown): string[] =>
				Array.isArray(v)
					? v.filter((x): x is string => typeof x === "string")
					: typeof v === "string"
						? [v]
						: [];
			notes.push({
				linktext: metadataCache.fileToLinktext(file, sourcePath, true),
				basename: file.basename,
				aliases: [...list(fm.aliases), ...list(fm.alias)],
				emails,
				inFolder,
			});
		}
		return buildPeopleIndex(notes);
	}

	private async noteHasId(file: TFile, id: string): Promise<boolean> {
		const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (fm) return fm[FM_EVENT_ID] === id;
		const text = await this.app.vault.cachedRead(file);
		return text.includes(`${FM_EVENT_ID}: ${JSON.stringify(id)}`);
	}

	/**
	 * An event moved (other day or other time): update the date and end
	 * date properties, and the file name if it contains the old date.
	 */
	private async followReschedule(note: TFile, event: CalEvent): Promise<void> {
		const settings = this.plugin.settings;
		const prop = settings.eventDateProperty.trim();
		const endProp = settings.eventEndDateProperty.trim();
		const fm = this.app.metadataCache.getFileCache(note)?.frontmatter;
		if (!fm) return;
		const newDate = moment(event.start).format("YYYY-MM-DD");
		const legacy = findIsoDate(fm[FM_LEGACY_EVENT_DATE]);
		const oldDate = (prop ? findIsoDate(fm[prop]) : null) ?? legacy;
		const startValue = prop
			? movedValue(fm[prop], newDate, this.dateTimeOf(event, "start"))
			: null;
		const endValue = endProp
			? movedValue(fm[endProp], eventEndDate(event), this.dateTimeOf(event, "end"))
			: null;
		const legacyMoved = legacy !== null && legacy !== newDate;
		if (startValue === null && endValue === null && !legacyMoved) return;
		markOwnWrite(note.path);

		await this.app.fileManager.processFrontMatter(
			note,
			(data: Record<string, unknown>) => {
				if (startValue !== null) data[prop] = startValue;
				else if (legacyMoved && prop && data[prop] === undefined) {
					data[prop] = this.dateValue(event, "start");
				}
				if (endValue !== null) data[endProp] = endValue;
				if (legacy !== null) delete data[FM_LEGACY_EVENT_DATE];
			}
		);
		const dateMoved = oldDate !== null && oldDate !== newDate;
		if (dateMoved && oldDate && note.basename.includes(oldDate)) {
			await this.renameNote(note, event, note.basename.split(oldDate).join(newDate));
		}
		if (dateMoved && oldDate) await this.pwFollowFolder(note, event, oldDate);
	}

	/**
	 * The event moved to a date whose folder is different (e.g. another year
	 * with "{{date:YYYY}}/..."): move the note along, but only if it's still in
	 * the folder the plugin would have picked for the old date.
	 */
	private async pwFollowFolder(note: TFile, event: CalEvent, oldDate: string): Promise<void> {
		const calendar = this.calendarFor(event);
		if (!calendar) return;
		const time = moment(event.start).format("HH:mm");
		const oldStart = moment(`${oldDate} ${time}`, "YYYY-MM-DD HH:mm").toDate();
		const from = normalizePath(this.pwFolderFor(event, calendar, oldStart) || "/");
		const to = this.pwFolderFor(event, calendar, event.start);
		const parent = note.parent?.path ?? "/";
		if (from === normalizePath(to || "/") || normalizePath(parent) !== from) return;
		if (to) await ensureFolder(this.app, to);
		const target = uniquePath(this.app, joinPath(to, note.name));
		markOwnWrite(note.path, target);
		await this.app.fileManager.renameFile(note, target);
	}

	/** Rename a note in its folder, keeping the record of its plugin-given name current. */
	private async renameNote(note: TFile, event: CalEvent, newName: string): Promise<void> {
		const oldName = note.basename;
		if (!newName || newName === oldName) return;
		const parent = note.parent?.path ?? "";
		const target = uniquePath(
			this.app,
			joinPath(parent === "/" ? "" : parent, `${newName}.md`)
		);
		markOwnWrite(note.path, target);
		await this.app.fileManager.renameFile(note, target);
		const record = this.plugin.settings.noteNames[event.id];
		if (record && record.name === oldName) record.name = note.basename;
	}

	/**
	 * The event was renamed in the calendar: put the new title in the file
	 * name (where the old one was) and in a `title` property that still has
	 * the old title. Notes you renamed yourself keep their name. Returns true
	 * when the plugin's record changed.
	 */
	private async followTitle(note: TFile, event: CalEvent): Promise<boolean> {
		const records = this.plugin.settings.noteNames;
		const record = records[event.id];
		if (!record) {
			// Notes from before titles were tracked: start from what's there.
			records[event.id] = { name: note.basename, title: event.title };
			return true;
		}
		if (record.title === event.title) return false;

		const oldTitle = record.title;
		record.title = event.title;
		const fm = this.app.metadataCache.getFileCache(note)?.frontmatter ?? {};
		const titleKeys = Object.keys(fm).filter(
			(k) => k.toLowerCase() === "title" && fm[k] === oldTitle
		);
		if (titleKeys.length > 0) {
			markOwnWrite(note.path);
			await this.app.fileManager.processFrontMatter(
				note,
				(data: Record<string, unknown>) => {
					for (const k of titleKeys) data[k] = event.title;
				}
			);
		}
		const oldPart = sanitizeFilename(oldTitle);
		const newPart = sanitizeFilename(event.title);
		if (note.basename === record.name && oldPart && newPart && note.basename.includes(oldPart)) {
			await this.renameNote(note, event, note.basename.split(oldPart).join(newPart));
		}
		return true;
	}
}

/** One note's proposed People changes: each guest email and the link it would become. */
export interface EmailLinkProposal {
	path: string;
	changes: { from: string; to: string }[];
}

function stringList(v: unknown): string[] {
	if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
	return typeof v === "string" && v.trim() ? [v] : [];
}

/** An event note and the folder the current settings give it. */
export interface FolderMoveProposal {
	path: string;
	/** Target folder ("" for the vault root). */
	to: string;
}
