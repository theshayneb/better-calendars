import {
	BasesView,
	Keymap,
	getAllTags,
	moment,
	setIcon,
	type BasesAllOptions,
	type BasesViewConfig,
	type QueryController,
	type TFile,
} from "obsidian";
import type BetterCalendarsPlugin from "../main";
import { dailyNoteConfig } from "../daily/daily-notes";
import { FM_EVENT_ID } from "../events/with-frontmatter";
import {
	KIND_ORDER,
	byDay,
	itemsFor,
	monthDays,
	type CalendarItem,
	type CalendarKind,
	type CalendarNote,
	type CalendarOptions,
	type DailyNameParser,
} from "./calendar-logic";

export const BASES_CALENDAR_VIEW = "better-calendars-calendar";

const ICONS: Record<CalendarKind, string> = {
	event: "calendar",
	place: "map-pin",
	outfit: "shirt",
	other: "file-text",
};
const LABELS: Record<CalendarKind, string> = {
	event: "Events",
	place: "Places",
	outfit: "Outfits",
	other: "Other",
};
/** Chips drawn in a day cell before "+n more". */
const MAX_CHIPS = 3;

/** The view's options in the Bases toolbar (stored in the .base file). */
export function calendarOptions(plugin: BetterCalendarsPlugin): BasesAllOptions[] {
	return [
		{
			type: "group",
			displayName: "Events",
			items: [
				{ type: "toggle", key: "events", displayName: "Show events", default: true },
				{
					type: "text",
					key: "eventDate",
					displayName: "Date property",
					default: plugin.settings.eventDateProperty || "Date",
				},
				{
					type: "text",
					key: "eventEnd",
					displayName: "End date property",
					default: plugin.settings.eventEndDateProperty || "End_Date",
				},
			],
		},
		{
			type: "group",
			displayName: "Places",
			items: [
				{ type: "toggle", key: "places", displayName: "Show places", default: true },
				{ type: "text", key: "placeTag", displayName: "Tag", default: "place" },
				{ type: "text", key: "placeVisits", displayName: "Visits property", default: "Visits" },
			],
		},
		{
			type: "group",
			displayName: "Outfits",
			items: [
				{ type: "toggle", key: "outfits", displayName: "Show outfits", default: true },
				{ type: "text", key: "outfitTag", displayName: "Tag", default: "outfit" },
				{ type: "text", key: "outfitDates", displayName: "Dates property", default: "Dates" },
			],
		},
		{
			type: "group",
			displayName: "Other notes",
			items: [
				{ type: "toggle", key: "other", displayName: "Show other notes with a date", default: false },
				{ type: "text", key: "otherDate", displayName: "Date property", default: "Date" },
				{
					type: "dropdown",
					key: "otherLabel",
					displayName: "Label them by",
					options: { folder: "Folder", tag: "First tag" },
					default: "folder",
				},
			],
		},
	];
}

/**
 * A month calendar for a Base: events on their Date, places on each Visits
 * line, outfits on each linked daily note. Read-only; the month, selected day
 * and hidden kinds live only in memory (config.set would rewrite the synced
 * .base file).
 */
export class BasesCalendarView extends BasesView {
	type = BASES_CALENDAR_VIEW;
	private pwRoot: HTMLElement;
	private pwMonth = moment().startOf("month");
	private pwSelected = moment().format("YYYY-MM-DD");
	private pwHidden = new Set<CalendarKind>();

	constructor(
		controller: QueryController,
		containerEl: HTMLElement,
		private plugin: BetterCalendarsPlugin
	) {
		super(controller);
		this.pwRoot = containerEl.createDiv({ cls: "bc-bases" });
	}

	onDataUpdated(): void {
		this.pwRender();
	}

	private pwOptions(): CalendarOptions {
		const c: BasesViewConfig | undefined = this.config;
		const s = this.plugin.settings;
		const str = (key: string, fallback: string) => {
			const v = c?.get(key);
			return typeof v === "string" && v.trim() ? v.trim() : fallback;
		};
		const bool = (key: string, fallback: boolean) => {
			const v = c?.get(key);
			return typeof v === "boolean" ? v : fallback;
		};
		return {
			events: {
				on: bool("events", true),
				idProperty: FM_EVENT_ID,
				dateProperty: str("eventDate", s.eventDateProperty || "Date"),
				endProperty: str("eventEnd", s.eventEndDateProperty || "End_Date"),
			},
			places: { on: bool("places", true), tag: str("placeTag", "place"), visitsProperty: str("placeVisits", "Visits") },
			outfits: { on: bool("outfits", true), tag: str("outfitTag", "outfit"), datesProperty: str("outfitDates", "Dates") },
			other: {
				on: bool("other", false),
				dateProperty: str("otherDate", "Date"),
				labelBy: str("otherLabel", "folder") === "tag" ? "tag" : "folder",
			},
		};
	}

	private pwItems(): CalendarItem[] {
		const opts = this.pwOptions();
		const format = dailyNoteConfig(this.app, this.plugin.settings).format || "YYYY-MM-DD";
		const parseDaily: DailyNameParser = (name) => {
			const m = moment(name, format, true);
			return m.isValid() ? m.format("YYYY-MM-DD") : null;
		};
		const items: CalendarItem[] = [];
		for (const entry of this.data?.data ?? []) {
			const file: TFile | undefined = entry.file;
			if (!file) continue;
			const cache = this.app.metadataCache.getFileCache(file);
			const note: CalendarNote = {
				path: file.path,
				basename: file.basename,
				folder: file.parent?.path === "/" ? "" : (file.parent?.path ?? ""),
				tags: cache ? (getAllTags(cache) ?? []).map((t) => t.replace(/^#/, "")) : [],
				frontmatter: (cache?.frontmatter ?? {}) as Record<string, unknown>,
			};
			try {
				items.push(...itemsFor(note, opts, parseDaily));
			} catch (e) {
				this.plugin.recordProblem(`Calendar view: ${file.path}`, e);
			}
		}
		return items;
	}

	private pwWeekStart(): number {
		switch (this.plugin.settings.weekStart) {
			case "sunday":
				return 0;
			case "monday":
				return 1;
			default:
				return moment.localeData().firstDayOfWeek();
		}
	}

	private pwRender(): void {
		const root = this.pwRoot;
		root.empty();
		const all = this.pwItems();
		const present = new Set(all.map((i) => i.kind));
		const days = byDay(all.filter((i) => !this.pwHidden.has(i.kind)));

		// Header: month, navigation, kind filters.
		const head = root.createDiv({ cls: "bc-bases-head" });
		const title = head.createDiv({ cls: "bc-bases-title" });
		title.createSpan({ cls: "bc-month", text: this.pwMonth.format("MMMM") });
		title.createSpan({ cls: "bc-year", text: ` ${this.pwMonth.format("YYYY")}` });
		const nav = head.createDiv({ cls: "bc-bases-nav" });
		const button = (icon: string, label: string, go: () => void, text?: string) => {
			const b = nav.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
			if (text) b.setText(text);
			else setIcon(b, icon);
			b.addEventListener("click", go);
		};
		button("chevron-left", "Previous month", () => this.pwGo(-1));
		button("", "Go to today", () => this.pwToday(), "Today");
		button("chevron-right", "Next month", () => this.pwGo(1));

		const filters = root.createDiv({ cls: "bc-bases-filters" });
		for (const kind of KIND_ORDER) {
			if (!present.has(kind) && !this.pwHidden.has(kind)) continue;
			const chip = filters.createEl("button", {
				cls: `bc-bases-filter bc-kind-${kind}`,
				attr: { "aria-pressed": String(!this.pwHidden.has(kind)) },
			});
			setIcon(chip.createSpan({ cls: "bc-bases-icon" }), ICONS[kind]);
			chip.createSpan({ text: LABELS[kind] });
			if (this.pwHidden.has(kind)) chip.addClass("is-off");
			chip.addEventListener("click", () => {
				if (this.pwHidden.has(kind)) this.pwHidden.delete(kind);
				else this.pwHidden.add(kind);
				this.pwRender();
			});
		}

		// Month grid.
		const weekStart = this.pwWeekStart();
		const grid = root.createDiv({ cls: "bc-bases-grid" });
		for (let i = 0; i < 7; i++) {
			const d = (weekStart + i) % 7;
			grid.createDiv({ cls: "bc-bases-dow", text: moment().day(d).format("dd") });
		}
		const month = this.pwMonth.format("YYYY-MM");
		const today = moment().format("YYYY-MM-DD");
		for (const key of monthDays(this.pwMonth.year(), this.pwMonth.month(), weekStart)) {
			const cell = grid.createDiv({ cls: "bc-bases-day" });
			if (!key.startsWith(month)) cell.addClass("bc-other-month");
			if (key === today) cell.addClass("bc-today");
			if (key === this.pwSelected) cell.addClass("bc-selected");
			cell.createDiv({ cls: "bc-day-num", text: String(Number(key.slice(8))) });
			const items = days.get(key) ?? [];
			const chips = cell.createDiv({ cls: "bc-bases-chips" });
			for (const it of items.slice(0, MAX_CHIPS)) {
				const chip = chips.createDiv({ cls: `bc-bases-chip bc-kind-${it.kind}`, attr: { "aria-label": it.title } });
				setIcon(chip.createSpan({ cls: "bc-bases-icon" }), ICONS[it.kind]);
				chip.createSpan({ cls: "bc-bases-chip-text", text: it.title });
			}
			if (items.length > MAX_CHIPS) chips.createDiv({ cls: "bc-bases-more", text: `+${items.length - MAX_CHIPS} more` });
			// Dots for narrow widths (CSS shows these instead of chips).
			const dots = cell.createDiv({ cls: "bc-bases-dots" });
			for (const it of items.slice(0, 5)) dots.createSpan({ cls: `bc-bases-dot bc-kind-${it.kind}` });
			cell.addEventListener("click", () => {
				this.pwSelected = key;
				if (!key.startsWith(month)) this.pwMonth = moment(key, "YYYY-MM-DD").startOf("month");
				this.pwRender();
			});
		}

		// Agenda for the selected day.
		const agenda = root.createDiv({ cls: "bc-bases-agenda" });
		agenda.createDiv({ cls: "bc-day-head", text: moment(this.pwSelected, "YYYY-MM-DD").format("dddd, LL") });
		const list = days.get(this.pwSelected) ?? [];
		if (!list.length) agenda.createDiv({ cls: "bc-empty", text: "Nothing on this day." });
		for (const it of list) {
			const row = agenda.createDiv({ cls: `bc-bases-item bc-kind-${it.kind}` });
			setIcon(row.createSpan({ cls: "bc-bases-icon" }), ICONS[it.kind]);
			row.createSpan({ cls: "bc-bases-time", text: it.time });
			const text = row.createDiv({ cls: "bc-bases-item-text" });
			text.createDiv({ cls: "bc-bases-item-title", text: it.title });
			const sub = [kindName(it.kind), it.detail].filter(Boolean).join(" · ");
			if (sub) text.createDiv({ cls: "bc-bases-item-detail", text: sub });
			row.addEventListener("click", (evt) => {
				void this.app.workspace.openLinkText(it.path, "", Keymap.isModEvent(evt));
			});
		}
	}

	private pwGo(months: number): void {
		this.pwMonth = this.pwMonth.clone().add(months, "month");
		this.pwRender();
	}

	private pwToday(): void {
		this.pwMonth = moment().startOf("month");
		this.pwSelected = moment().format("YYYY-MM-DD");
		this.pwRender();
	}
}

function kindName(kind: CalendarKind): string {
	return { event: "Event", place: "Visit", outfit: "Outfit", other: "" }[kind];
}
