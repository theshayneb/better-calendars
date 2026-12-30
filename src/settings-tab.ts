import { App, Notice, PluginSettingTab, Setting, moment, setIcon } from "obsidian";
import type BetterCalendarsPlugin from "./main";
import { MAX_DAYS_AHEAD, WeekStart } from "./settings";
import { AttendeeFilter, AttendeeFormat } from "./util/attendees";
import { CalendarSource } from "./types";
import { CalendarEditModal, ConfirmModal } from "./ui/modals";
import { FileSuggest, FolderSuggest } from "./ui/suggest";
import { DEFAULT_DAILY_FORMAT, coreDailyNoteOptions } from "./daily/daily-notes";
import { resolveTemplateFile } from "./util/vault";
import { SWARM_REDIRECT, searchPlaces } from "./checkins/foursquare";
import { disconnectSwarm, startSwarmConnect } from "./checkins/swarm";
import { normalizeTag } from "./checkins/logic";
import { openReview } from "./checkins/review-modal";
import { authUrl, codeFrom } from "./health/logic";
import { connectHealth } from "./health/steps";
import { JournalModal } from "./journal/checkin-modal";
import { moodsInNotes } from "./journal/journal";
import { propertyFrom } from "./journal/logic";

/** Wait this long after the last change in the settings before saving. */
const SAVE_DELAY_MS = 800;

/** Which settings headings are folded, per device. */
const FOLDED_KEY = "better-calendars-folded-sections";
/** Folded until opened: long lists, sign-in details and settings that rarely change. */
const DEFAULT_FOLDED = new Set([
	"Google Health",
	"Swarm",
	"Place search",
	"Questions",
	"Event notes: more",
	"Journal: more",
	"Check-ins: more",
	"Steps: more",
	"Tag per category",
	"Daily notes",
	"Maintenance",
]);

/** The parts of the page that settings are drawn into (see `pwLayout`). */
type Slots = Record<
	| "device"
	| "health"
	| "swarm"
	| "placeSearch"
	| "calendars"
	| "events"
	| "view"
	| "journal"
	| "questions"
	| "places"
	| "steps"
	| "eventsMore"
	| "journalMore"
	| "placesMore"
	| "stepsMore"
	| "categories"
	| "dailyNotes"
	| "upkeep",
	HTMLElement
>;

export class BetterCalendarsSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: BetterCalendarsPlugin) {
		super(app, plugin);
	}

	private pwSaveTimer: number | null = null;
	private pwSlots!: Slots;
	/** The headings now on the page, for "Expand all" and "Collapse all". */
	private pwHeadings: { key: string; show: (open: boolean) => void }[] = [];

	/**
	 * Saving merges with the settings file (read, merge, write), which takes
	 * a while with a big Swarm history, and text fields change on every
	 * keystroke. So changes are saved once you pause, and when the settings
	 * close or the app goes to the background.
	 */
	private pwSaveSoon(): Promise<void> {
		if (this.pwSaveTimer !== null) window.clearTimeout(this.pwSaveTimer);
		this.pwSaveTimer = window.setTimeout(() => this.pwSaveNow(), SAVE_DELAY_MS);
		return Promise.resolve();
	}

	/** Save pending changes right away (if any). */
	pwSaveNow(): void {
		if (this.pwSaveTimer === null) return;
		window.clearTimeout(this.pwSaveTimer);
		this.pwSaveTimer = null;
		void this.plugin.saveSettings().then(() => this.plugin.refreshViews());
	}

	hide(): void {
		this.pwSaveNow();
		super.hide();
	}

	private pwChangedNote: HTMLElement | null = null;

	/** Settings changed on another device while this page is open: say so instead of redrawing. */
	pwChangedElsewhere(): void {
		if (!this.containerEl.isShown() || this.pwChangedNote?.isConnected) return;
		this.pwChangedNote = createDiv({
			cls: "setting-item-description mod-warning",
			text: "These settings were changed on another device. Close and reopen them to see the changes.",
		});
		this.containerEl.prepend(this.pwChangedNote);
	}

	display(): void {
		this.plugin.noteSettingsOpened();
		const { containerEl } = this;
		containerEl.empty();
		this.pwChangedNote = null;
		const at = (this.pwSlots = this.pwLayout());
		const settings = this.plugin.settings;
		const save = () => this.pwSaveSoon();
		const intSetting = (
			setting: Setting,
			get: () => number,
			set: (n: number) => void,
			min: number,
			max: number
		) =>
			setting.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.min = String(min);
				t.inputEl.max = String(max);
				t.setValue(String(get())).onChange(async (v) => {
					const n = parseInt(v, 10);
					if (!Number.isFinite(n) || n < min || n > max) return;
					set(n);
					await save();
				});
				// Out of range when leaving the box: use the nearest allowed value
				// (before, "180" with a max of 90 silently kept "18").
				t.inputEl.addEventListener("blur", () => {
					const n = parseInt(t.getValue(), 10);
					if (!Number.isFinite(n)) {
						t.setValue(String(get()));
						return;
					}
					const clamped = Math.min(max, Math.max(min, n));
					if (clamped !== get()) {
						set(clamped);
						void save();
					}
					t.setValue(String(clamped));
				});
			});

		const section = (name: string, draw: () => void) => this.pwSection(name, draw);

		section("Calendars", () => {
		at.calendars.createEl("p", {
			cls: "setting-item-description",
			text: "Add a Google Calendar with its secret iCal address. Its events are loaded into the calendar view and, if enabled, turned into notes automatically.",
		});
		for (const calendar of settings.calendars) this.renderCalendar(calendar);
		new Setting(at.calendars).addButton((b) =>
			b
				.setButtonText("Add calendar")
				.setCta()
				.onClick(() => {
					const draft: CalendarSource = {
						id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
						name: "Google calendar",
						url: "",
						color: "#4285f4",
						enabled: true,
						autoImport: true,
						folder: "",
						template: "",
						titlePattern: "",
						excludeAllDay: true,
					};
					new CalendarEditModal(this.app, this.plugin, draft, async (c) => {
						settings.calendars.push(c);
						await save();
						this.display();
						void this.plugin.refreshAndImport(true);
					}).open();
				})
		);

		});

		section("Event notes", () => {
		new Setting(at.events)
			.setName("Import events automatically")
			.setDesc("Create a note for each upcoming event without being asked. Each event gets one note; if you delete it, it is not created again.")
			.addToggle((t) =>
				t.setValue(settings.autoImport).onChange(async (v) => {
					settings.autoImport = v;
					await save();
					this.display();
				})
			);
		const background = this.plugin.backgroundOnThisDevice();
		const lastRun = this.plugin.lastBackgroundRun();
		const status = !background
			? "Off: this device only shows the calendar and does what you do by hand."
			: `Status: ${this.plugin.settle.describe()}${lastRun ? `; last run ${moment(lastRun).format("lll")}` : ""}.`;
		new Setting(at.device)
			.setName("Run background tasks on this device")
			.setDesc(
				`Imports events, follows renames and reschedules, creates daily notes ahead and pulls Swarm check-ins, after Obsidian Sync has caught up. Turn on for one always-on device only. Stored on this device. ${status}`
			)
			.addToggle((t) =>
				t.setValue(background).onChange((v) => {
					this.plugin.setBackgroundOnThisDevice(v);
					this.display();
				})
			);
		intSetting(
			new Setting(at.events)
				.setName("Days ahead")
				.setDesc("Import events from today up to this many days ahead (up to 3650, about 10 years). A long range creates many notes on the first run."),
			() => settings.importDaysAhead,
			(n) => (settings.importDaysAhead = n),
			0,
			MAX_DAYS_AHEAD
		);
		intSetting(
			new Setting(at.eventsMore)
				.setName("Days back")
				.setDesc("Also import events from this many past days."),
			() => settings.importDaysBack,
			(n) => (settings.importDaysBack = n),
			0,
			30
		);
		intSetting(
			new Setting(at.eventsMore)
				.setName("Refresh every (minutes)")
				.setDesc("How often calendars are checked for new events."),
			() => settings.refreshMinutes,
			(n) => {
				settings.refreshMinutes = n;
				this.plugin.scheduleRefresh();
			},
			5,
			1440
		);
		new Setting(at.events)
			.setName("Folder for event notes")
			.setDesc("Default folder for event notes. Variables work here too: Events/{{date:YYYY}} files each note under its event's year.")
			.addText((t) => {
				t.setPlaceholder("Events").setValue(settings.eventFolder).onChange(async (v) => {
					settings.eventFolder = v.trim();
					await save();
				});
				new FolderSuggest(this.app, t.inputEl, (v) => {
					settings.eventFolder = v;
					void save();
				});
			});
		const tpl = new Setting(at.events)
			.setName("Template for event notes")
			.addText((t) => {
				t.setPlaceholder("Built-in template").setValue(settings.eventTemplate).onChange(async (v) => {
					settings.eventTemplate = v.trim();
					await save();
				});
				new FileSuggest(this.app, t.inputEl, (v) => {
					settings.eventTemplate = v;
					void save();
				});
			});
		tpl.descEl.appendText("Template file for event notes. Variables: ");
		tpl.descEl.createEl("code", {
			text: "{{title}} {{date}} {{start}} {{end}} {{end_date}} {{time}} {{duration}} {{location}} {{meeting_url}} {{description}} {{organizer}} {{attendees}} {{attendees_list}} {{attendees_wikilinks}} {{attendees_property}} {{calendar}} {{daily_note}}",
		});
		tpl.descEl.appendText(". Dates take a format, e.g. {{start:h:mm A}}.");
		new Setting(at.events)
			.setName("File name for event notes")
			.setDesc("File name pattern for event notes, using the same variables. A / makes subfolders: {{date:YYYY}}/{{title}} puts each note in a folder for its year. Used for new notes; a calendar with its own file name uses that. To move notes made before, use \"Move existing event notes\" under Advanced, Maintenance.")
			.addText((t) =>
				t.setValue(settings.eventTitlePattern).onChange(async (v) => {
					settings.eventTitlePattern = v.trim() || "{{date}} {{title}}";
					await save();
				})
			);
		new Setting(at.upkeep)
			.setName("Move existing event notes")
			.setDesc("Move event notes made before you changed the folder or file name into the folders they'd get now. You review every note first.")
			.addButton((b) => b.setButtonText("Review").onClick(() => this.plugin.openMoveNotes()));
		new Setting(at.eventsMore)
			.setName("Event date")
			.setDesc("Property that holds the event's date. If your template doesn't set it, it is added. When an event moves to another day, this property and the file name are updated.")
			.addText((t) =>
				t
					.setPlaceholder("Date")
					.setValue(settings.eventDateProperty)
					.onChange(async (v) => {
						settings.eventDateProperty = v.trim();
						await save();
					})
			);
		new Setting(at.eventsMore)
			.setName("Fill empty properties")
			.setDesc("Fill properties your template leaves empty, by name: the date, end date and people properties (named here too), and title, start, end, time, location, link, organizer, calendar and description. Properties with a value or a variable are left as they are.")
			.addToggle((t) =>
				t.setValue(settings.fillEmptyProperties).onChange(async (v) => {
					settings.fillEmptyProperties = v;
					await save();
				})
			);
		new Setting(at.eventsMore)
			.setName("Include times")
			.setDesc("Write the start and end time into the date and end date properties of timed events, e.g. 2026-10-12T15:00 (an Obsidian date & time property). All-day events get just the date.")
			.addToggle((t) =>
				t.setValue(settings.includeTimes).onChange(async (v) => {
					settings.includeTimes = v;
					await save();
				})
			);
		new Setting(at.events)
			.setName("Keep people up to date")
			.setDesc("When guests accept later, add them to the people property of the event note. Guests the plugin added are removed again if they decline or are taken off the invite. People you added yourself are never removed.")
			.addToggle((t) =>
				t.setValue(settings.syncPeople).onChange(async (v) => {
					settings.syncPeople = v;
					await save();
				})
			);
		new Setting(at.eventsMore)
			.setName("People")
			.setDesc("Property that gets the guests list when it is empty in your template.")
			.addText((t) =>
				t
					.setPlaceholder("People")
					.setValue(settings.eventPeopleProperty)
					.onChange(async (v) => {
						settings.eventPeopleProperty = v.trim();
						await save();
					})
			);
		new Setting(at.eventsMore)
			.setName("Event end date")
			.setDesc("Property that holds the event's end date, e.g. End_Date: {{end_date}} in your template. It is updated when an event moves, but never added.")
			.addText((t) =>
				t
					.setPlaceholder("End_Date")
					.setValue(settings.eventEndDateProperty)
					.onChange(async (v) => {
						settings.eventEndDateProperty = v.trim();
						await save();
					})
			);
		new Setting(at.eventsMore)
			.setName("Hide event_id property")
			.setDesc("Hide the event_id property in the properties panel. It stays in the note, because that's how event notes are recognized.")
			.addToggle((t) =>
				t.setValue(settings.hideEventId).onChange(async (v) => {
					settings.hideEventId = v;
					this.plugin.applyHideEventId();
					await save();
				})
			);
		new Setting(at.events)
			.setName("Attendees")
			.setDesc("Which guests go into new event notes, by their reply to the invite.")
			.addDropdown((d) =>
				d
					.addOption("accepted", "Accepted")
					.addOption("accepted-maybe", "Accepted or maybe")
					.addOption("not-declined", "Everyone who didn't decline")
					.addOption("all", "Everyone invited")
					.setValue(settings.attendeeFilter)
					.onChange(async (v) => {
						settings.attendeeFilter = v as AttendeeFilter;
						await save();
					})
			);
		new Setting(at.eventsMore)
			.setName("Show guests without a note as")
			.addDropdown((d) =>
				d
					.addOption("name", "Display name (email if there is none)")
					.addOption("email", "Email address")
					.setValue(settings.attendeeFormat)
					.onChange(async (v) => {
						settings.attendeeFormat = v as AttendeeFormat;
						await save();
					})
			);
		new Setting(at.eventsMore)
			.setName("People folder")
			.setDesc("Guests are linked to a note in this folder when its name or one of its aliases matches. A note anywhere in the vault whose Email property matches the guest's email is linked too. Empty searches the whole vault.")
			.addText((t) => {
				t.setPlaceholder("People")
					.setValue(settings.peopleFolder)
					.onChange(async (v) => {
						settings.peopleFolder = v.trim();
						await save();
					});
				new FolderSuggest(this.app, t.inputEl, (v) => {
					settings.peopleFolder = v;
					void save();
				});
			});
		new Setting(at.upkeep)
			.setName("Link existing notes")
			.setDesc("Find People entries that are a guest's email matching a person note's email property, in all notes, and link them. You review every change first.")
			.addButton((b) => b.setButtonText("Review").onClick(() => this.plugin.openLinkPeople()));
		new Setting(at.events)
			.setName("Link guests without a note")
			.setDesc("Write guests that have no person note as links too, so you can create their note later. When off, they are plain text.")
			.addToggle((t) =>
				t.setValue(settings.linkUnmatchedAttendees).onChange(async (v) => {
					settings.linkUnmatchedAttendees = v;
					await save();
				})
			);
		new Setting(at.eventsMore)
			.setName("Leave out attendees")
			.setDesc("Names or email addresses to never list, separated by commas. For example your own.")
			.addText((t) =>
				t
					.setPlaceholder("me@gmail.com")
					.setValue(settings.attendeeExclude)
					.onChange(async (v) => {
						settings.attendeeExclude = v;
						await save();
					})
			);
		new Setting(at.events)
			.setName("Run Templater on new notes")
			.setDesc("If the Templater plugin is installed, process its commands in new daily and event notes.")
			.addToggle((t) =>
				t.setValue(settings.runTemplater).onChange(async (v) => {
					settings.runTemplater = v;
					await save();
				})
			);
		new Setting(at.events)
			.setName("Import now")
			.setDesc("Refresh all calendars, import new events, and create the daily notes set under \"Create daily notes ahead\".")
			.addButton((b) =>
				b.setButtonText("Import now").onClick(() => void this.plugin.refreshAndImport(true))
			);
		new Setting(at.upkeep)
			.setName("Forget import history")
			.setDesc(`Notes for ${Object.keys(settings.imported).length} events were created. Forgetting this lets deleted event notes be created again.`)
			.addButton((b) =>
				b.setButtonText("Forget").setWarning().onClick(() => {
					new ConfirmModal(
						this.app,
						"Forget import history?",
						"Event notes you deleted in the import window will be created again on the next import.",
						"Forget",
						async () => {
							settings.imported = {};
							settings.peopleAdded = {};
							settings.noteNames = {};
							await save();
							this.display();
						}
					).open();
				})
			);

		});

		section("Calendar view", () => {
		new Setting(at.view)
			.setName("Start week on")
			.addDropdown((d) =>
				d
					.addOption("locale", "Locale default")
					.addOption("sunday", "Sunday")
					.addOption("monday", "Monday")
					.setValue(settings.weekStart)
					.onChange(async (v) => {
						settings.weekStart = v as WeekStart;
						await save();
					})
			);
		new Setting(at.view)
			.setName("Show week numbers")
			.addToggle((t) =>
				t.setValue(settings.showWeekNumbers).onChange(async (v) => {
					settings.showWeekNumbers = v;
					await save();
				})
			);
		new Setting(at.view)
			.setName("Open calendar on startup")
			.setDesc("Open the calendar in the right sidebar on startup.")
			.addToggle((t) =>
				t.setValue(settings.openOnStartup).onChange(async (v) => {
					settings.openOnStartup = v;
					await save();
				})
			);
		new Setting(at.view)
			.setName("Confirm before creating a daily note")
			.setDesc("Ask before creating a daily note when you click a day that has none.")
			.addToggle((t) =>
				t.setValue(settings.confirmBeforeCreate).onChange(async (v) => {
					settings.confirmBeforeCreate = v;
					await save();
				})
			);
		});

		section("Daily notes", () => {
		const core = coreDailyNoteOptions(this.app);
		at.dailyNotes.createEl("p", {
			cls: "setting-item-description",
			text: "Daily notes: empty fields use the settings of the Periodic Notes plugin if its daily notes are on, otherwise those of the core daily notes plugin.",
		});
		new Setting(at.dailyNotes)
			.setName("Daily note date format")
			.setDesc(`Preview: ${moment().format(settings.dailyFormat || core.format || DEFAULT_DAILY_FORMAT)}`)
			.addText((t) =>
				t
					.setPlaceholder(core.format || DEFAULT_DAILY_FORMAT)
					.setValue(settings.dailyFormat)
					.onChange(async (v) => {
						settings.dailyFormat = v.trim();
						await save();
					})
			);
		new Setting(at.dailyNotes)
			.setName("Daily note folder")
			.setDesc("Where daily notes are created.")
			.addText((t) => {
				t.setPlaceholder(core.folder || "Vault root")
					.setValue(settings.dailyFolder)
					.onChange(async (v) => {
						settings.dailyFolder = v.trim();
						await save();
					});
				new FolderSuggest(this.app, t.inputEl, (v) => {
					settings.dailyFolder = v;
					void save();
				});
			});
		const dailyTemplate = settings.dailyTemplate || core.template || "";
		const templateStatus = !dailyTemplate
			? "No template is set, so new daily notes start empty."
			: resolveTemplateFile(this.app, dailyTemplate)
				? `Using "${dailyTemplate}".`
				: `"${dailyTemplate}" was not found.`;
		new Setting(at.dailyNotes)
			.setName("Daily note template")
			.setDesc(templateStatus + " Template file for new daily notes. Supports {{date}}, {{time}}, {{title}}, {{date:FORMAT}}, {{date+1d:FORMAT}}, {{yesterday}} and {{tomorrow}}, all relative to the note's own date.")
			.addText((t) => {
				t.setPlaceholder(core.template || "No template")
					.setValue(settings.dailyTemplate)
					.onChange(async (v) => {
						settings.dailyTemplate = v.trim();
						await save();
					});
				new FileSuggest(this.app, t.inputEl, (v) => {
					settings.dailyTemplate = v;
					void save();
				});
			});
		intSetting(
			new Setting(at.view)
				.setName("Create daily notes ahead")
				.setDesc("Automatically keep daily notes for today and this many days ahead. Set to zero to turn this off; you can still create them from the calendar or with the command."),
			() => settings.dailyAutoCreateDays,
			(n) => {
				settings.dailyAutoCreateDays = n;
				// Creating notes is background work: only where it runs.
				if (this.plugin.backgroundOnThisDevice()) void this.plugin.autoCreateDailyNotes();
			},
			0,
			60
		);

		});

		section("Check-ins", () => this.renderCheckins(save));
		section("Steps", () => this.renderSteps(save));
		section("Journal", () => this.renderJournal(save));
	}

	/** The page's headings, in order. Each part of the settings is drawn into one of these. */
	private pwLayout(): Slots {
		const s = this.plugin.settings;
		const page = this.containerEl;
		this.pwHeadings = [];
		const buttons = page.createDiv({ cls: "bc-settings-buttons" });
		buttons.createEl("button", { text: "Expand all" }).addEventListener("click", () => this.pwSetAllOpen(true));
		buttons.createEl("button", { text: "Collapse all" }).addEventListener("click", () => this.pwSetAllOpen(false));
		const device = this.pwHeading(page, "This device");
		const accounts = this.pwHeading(page, "Accounts");
		const health = this.pwHeading(accounts, "Google Health", 2, s.healthProblem || (s.healthRefreshToken ? "Connected. Used for steps." : "Not connected. Used for steps."), Boolean(s.healthProblem));
		const swarm = this.pwHeading(accounts, "Swarm", 2, s.swarmToken ? `Connected as ${s.swarmUser || "your account"}. Used for check-ins.` : "Not connected. Used for check-ins.");
		const placeSearch = this.pwHeading(accounts, "Place search", 2, s.fsqApiKey ? "Key saved. Used to find places when you check in." : "No key yet. Used to find places when you check in.");
		const calendars = this.pwHeading(page, "Calendars");
		const eventsSection = this.pwHeading(page, "Event notes");
		const events = eventsSection.createDiv();
		const eventsMore = this.pwMore(eventsSection, "Event notes");
		const view = this.pwHeading(page, "Calendar view");
		const journalSection = this.pwHeading(page, "Journal");
		const journal = journalSection.createDiv();
		const questions = this.pwHeading(
			journalSection,
			"Questions",
			2,
			"The evening check-in asks one of these each day, answered 1 to 5, picked at random. They take turns: each comes up once before any comes back, never two days running. Editing them never changes past notes."
		);
		const journalMore = this.pwMore(journalSection, "Journal");
		const placesSection = this.pwHeading(page, "Check-ins");
		const places = placesSection.createDiv();
		const placesMoreSection = this.pwMore(placesSection, "Check-ins");
		const placesMore = placesMoreSection.createDiv();
		const categories = this.pwHeading(
			placesMoreSection,
			"Tag per category",
			3,
			Object.keys(s.categoryTags).length === 0
				? "Filled in as you check in: the first time a category has no tag, you're asked."
				: "Remembered when you check in. Remove one to be asked again."
		);
		const stepsSection = this.pwHeading(page, "Steps");
		const steps = stepsSection.createDiv();
		const stepsMore = this.pwMore(stepsSection, "Steps");
		const advanced = this.pwHeading(page, "Advanced");
		const dailyNotes = this.pwHeading(advanced, "Daily notes", 2, "Where your daily notes are, for everything above.");
		const upkeep = this.pwHeading(advanced, "Maintenance", 2, "One-time jobs and repairs.");
		return { device, health, swarm, placeSearch, calendars, events, eventsMore, view, journal, questions, journalMore, places, placesMore, categories, steps, stepsMore, dailyNotes, upkeep };
	}

	/**
	 * A heading that folds what's under it; returns the element to draw that in.
	 * What's folded is remembered per device (local storage), not synced.
	 */
	private pwHeading(parent: HTMLElement, name: string, level: 1 | 2 | 3 = 1, desc = "", warn = false, key = name): HTMLElement {
		const row = new Setting(parent).setName(name).setHeading();
		if (level > 1) row.setClass(level === 2 ? "bc-subheading" : "bc-subheading-2");
		if (desc) row.setDesc(desc);
		if (warn) row.descEl.addClass("mod-warning");
		const heading = row.settingEl;
		const body = parent.createDiv({ cls: "bc-section-body" });
		const chevron = createSpan({ cls: "bc-section-chevron" });
		setIcon(chevron, "chevron-down");
		row.nameEl.prepend(chevron);
		heading.addClass("bc-section-heading");
		heading.setAttribute("role", "button");
		heading.setAttribute("tabindex", "0");
		const show = (open: boolean) => {
			body.toggle(open);
			heading.toggleClass("is-collapsed", !open);
			heading.setAttribute("aria-expanded", String(open));
		};
		show(!(this.pwFolded()[key] ?? DEFAULT_FOLDED.has(key)));
		const flip = () => {
			const open = body.style.display === "none";
			show(open);
			const now = this.pwFolded();
			now[key] = !open;
			this.pwSaveFolded(now);
		};
		heading.addEventListener("click", flip);
		heading.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" && e.key !== " ") return;
			e.preventDefault();
			flip();
		});
		this.pwHeadings.push({ key, show });
		return body;
	}

	/** The rarely needed settings of one part of the page. */
	private pwMore(parent: HTMLElement, section: string): HTMLElement {
		return this.pwHeading(parent, "More", 3, "", false, `${section}: more`);
	}

	private pwSetAllOpen(open: boolean): void {
		const folded = this.pwFolded();
		for (const { key, show } of this.pwHeadings) {
			show(open);
			folded[key] = !open;
		}
		this.pwSaveFolded(folded);
	}

	private pwFolded(): Record<string, boolean> {
		try {
			const v: unknown = this.app.loadLocalStorage(FOLDED_KEY);
			return v && typeof v === "object" ? { ...(v as Record<string, boolean>) } : {};
		} catch {
			return {};
		}
	}

	private pwSaveFolded(v: Record<string, boolean>): void {
		try {
			this.app.saveLocalStorage(FOLDED_KEY, v);
		} catch {
			// Not remembered; the page still works.
		}
	}

	private renderJournal(save: () => Promise<void>): void {
		const at = this.pwSlots;
		const s = this.plugin.settings;
		const words = (text: string) =>
			text
				.split(/[,\n]/)
				.map((w) => w.trim())
				.filter(Boolean);
		at.journal.createEl("p", {
			cls: "setting-item-description",
			text: "An evening check-in (how the day felt, one thing about it, one good thing and your questions) and a quick mood check during the day. Media Manager's daily check-in can end with the evening check-in. Entries go in the daily note's journal property, like \"04:42pm: …\". Changing these settings never changes notes you already have.",
		});
		new Setting(at.journal)
			.setName("Journal check-ins")
			.setDesc("Offer the quick mood check during the day, and yesterday's check-in the next morning if you missed it. The commands work either way.")
			.addToggle((t) =>
				t.setValue(s.journalEnabled).onChange(async (v) => {
					s.journalEnabled = v;
					await save();
				})
			)
			.addButton((b) => b.setButtonText("Open the evening check-in").onClick(() => new JournalModal(this.plugin).open()));

		const prop = (name: string, desc: string, get: () => string, set: (v: string) => void, placeholder: string) =>
			new Setting(at.journalMore).setName(name).setDesc(desc).addText((t) =>
				t
					.setPlaceholder(placeholder)
					.setValue(get())
					.onChange(async (v) => {
						set(v.trim());
						await save();
					})
			);
		prop("Journal", "Daily note list property the entries go in (your Journaling callout shows it).", () => s.journalProperty, (v) => (s.journalProperty = v || "Notes"), "Notes");
		prop("Feelings", "Daily note list property for the words you tap.", () => s.feelingsProperty, (v) => (s.feelingsProperty = v || "Feelings"), "Feelings");
		prop("Mood", "Your one word for the day. Filled only when it's empty, or when you pick one in the check-in.", () => s.moodProperty, (v) => (s.moodProperty = v), "Mood");
		prop("Good thing tag", "Added to the daily note when you write one good thing.", () => s.goodThingTag, (v) => (s.goodThingTag = v.replace(/^#/, "")), "good_thing");

		const area = (name: string, desc: string, get: () => string[], set: (v: string[]) => void) =>
			new Setting(at.journalMore)
				.setName(name)
				.setDesc(desc)
				.addTextArea((t) => {
					t.inputEl.rows = 2;
					t.setValue(get().join(", ")).onChange(async (v) => {
						set(words(v));
						await save();
					});
				});
		area("Good feelings", "Separate with commas.", () => s.feelingWords.good, (v) => (s.feelingWords.good = v));
		area("In-between feelings", "Separate with commas.", () => s.feelingWords.between, (v) => (s.feelingWords.between = v));
		area("Hard feelings", "Separate with commas.", () => s.feelingWords.hard, (v) => (s.feelingWords.hard = v));
		area("Quick check words", "The words on the quick mood check. Separate with commas.", () => s.quickWords, (v) => (s.quickWords = v));

		const moodSetting = area(
			"Mood choices",
			"Best first, separated by commas: the check-in suggests one from the day's feelings. Empty: your notes' Mood values are offered, most used first, without a suggestion.",
			() => s.moodOptions,
			(v) => (s.moodOptions = v)
		);
		moodSetting.addButton((b) =>
			b.setButtonText("Fill in from my notes").onClick(async () => {
				const found = moodsInNotes(this.plugin);
				if (found.length === 0) {
					new Notice("Better Calendars: no notes have a Mood yet.");
					return;
				}
				s.moodOptions = found;
				await save();
				this.display();
				new Notice("Better Calendars: filled in, most used first. Put them in order, best first.");
			})
		);

		new Setting(at.journal)
			.setName("Quick mood check")
			.setDesc("Hours between quick checks (0 for none) and most per day. Between 9 am and 9 pm, only while you're using that device, never over a pop-up, and not after the day's evening check-in.")
			.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.min = "0";
				t.inputEl.max = "12";
				t.setValue(String(s.quickEveryHours)).onChange(async (v) => {
					const n = Number(v);
					if (!Number.isFinite(n) || n < 0 || n > 12) return;
					s.quickEveryHours = n;
					await save();
				});
			})
			.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.min = "0";
				t.inputEl.max = "10";
				t.setValue(String(s.quickMaxPerDay)).onChange(async (v) => {
					const n = parseInt(v, 10);
					if (!Number.isFinite(n) || n < 0 || n > 10) return;
					s.quickMaxPerDay = n;
					await save();
				});
			});

		new Setting(at.journalMore)
			.setName("Question")
			.setDesc("Holds the day's question, so you can tell answers to each one apart.")
			.addText((t) =>
				t.setPlaceholder("Daily_Question").setValue(s.questionProperty).onChange(async (v) => {
					s.questionProperty = v.trim();
					await save();
				})
			);
		new Setting(at.journalMore)
			.setName("Rating")
			.setDesc("Holds your 1 to 5 answer, as a number.")
			.addText((t) =>
				t.setPlaceholder("Rating").setValue(s.ratingProperty).onChange(async (v) => {
					s.ratingProperty = v.trim();
					await save();
				})
			);
		s.journalQuestions.forEach((q, i) => {
			const row = new Setting(at.questions).setClass("bc-question-row");
			row.addText((t) => {
				t.setPlaceholder("Did I do my best to…?")
					.setValue(q.text)
					.onChange(async (v) => {
						q.text = v;
						q.property = propertyFrom(v);
						await save();
					});
				t.inputEl.addClass("bc-question-text");
			});
			row.addExtraButton((b) =>
				b
					.setIcon("trash")
					.setTooltip("Remove (answers already in notes stay)")
					.onClick(async () => {
						s.journalQuestions.splice(i, 1);
						await save();
						this.display();
					})
			);
		});
		new Setting(at.questions).addButton((b) =>
			b.setButtonText("Add question").onClick(async () => {
				s.journalQuestions.push({ text: "", property: "" });
				await save();
				this.display();
			})
		);
	}

	private renderSteps(save: () => Promise<void>): void {
		const at = this.pwSlots;
		const settings = this.plugin.settings;
		const intro = at.steps.createEl("p", { cls: "setting-item-description" });
		intro.appendText(
			"Writes each day's step total from the Google Health API (Fitbit and Pixel Watch, plus phone steps counted by the Fitbit app) into the daily note: at 11:59 pm, then corrected on later runs if more steps synced. Only into daily notes that exist, and never over a number you typed. Runs on the device with \"Run background tasks on this device\" on, while Obsidian is open. Sign in under Accounts, Google Health."
		);
		const guide = at.health.createEl("p", { cls: "setting-item-description" });
		guide.appendText("For the steps in your daily notes. How to set it up: ");
		guide.createEl("a", { text: "Google's setup guide", href: "https://developers.google.com/health/setup" });
		guide.appendText(".");

		new Setting(at.steps)
			.setName("Write steps into daily notes")
			.addToggle((t) =>
				t.setValue(settings.stepsEnabled).onChange(async (v) => {
					settings.stepsEnabled = v;
					await save();
				})
			);
		new Setting(at.stepsMore)
			.setName("Steps")
			.setDesc("The daily note property for the step total.")
			.addText((t) =>
				t.setPlaceholder("Steps").setValue(settings.stepsProperty).onChange(async (v) => {
					settings.stepsProperty = v.trim() || "Steps";
					await save();
				})
			);
		new Setting(at.health)
			.setName("Client ID")
			.setDesc("From an OAuth client of type \"Web application\" in your Google Cloud project, with https://www.google.com as an authorized redirect URI.")
			.addText((t) =>
				t.setPlaceholder("….apps.googleusercontent.com").setValue(settings.healthClientId).onChange(async (v) => {
					settings.healthClientId = v.trim();
					await save();
				})
			);
		new Setting(at.health).setName("Client secret").addText((t) => {
			t.inputEl.type = "password";
			t.setValue(settings.healthClientSecret).onChange(async (v) => {
				settings.healthClientSecret = v.trim();
				await save();
			});
		});

		const connected = Boolean(settings.healthRefreshToken);
		const account = new Setting(at.health)
			.setName("Google account")
			.setDesc(
				settings.healthProblem
					? settings.healthProblem
					: connected
						? "Connected."
						: "Not connected. Enter the client ID and secret, press Sign in, allow access, then copy the address of the google.com page you land on and paste it below."
			);
		if (settings.healthProblem) account.descEl.addClass("mod-warning");
		account.addButton((b) =>
			b
				.setButtonText(connected ? "Sign in again" : "Sign in")
				.setCta()
				.onClick(() => {
					if (!settings.healthClientId || !settings.healthClientSecret) {
						new Notice("Better Calendars: enter the client ID and client secret first.");
						return;
					}
					window.open(authUrl(settings.healthClientId));
				})
		);
		if (connected) {
			account.addButton((b) =>
				b.setButtonText("Disconnect").onClick(async () => {
					settings.healthRefreshToken = "";
					settings.healthProblem = "";
					await this.plugin.saveSettings();
					this.display();
				})
			);
		}

		let pasted = "";
		new Setting(at.health)
			.setName("Finish signing in")
			.setDesc("Paste the whole address from the google.com page (it contains code=…).")
			.addText((t) => {
				t.setPlaceholder("https://www.google.com/?code=…").onChange((v) => (pasted = v));
			})
			.addButton((b) =>
				b.setButtonText("Connect").onClick(async () => {
					const got = codeFrom(pasted);
					if (!got) {
						new Notice("Better Calendars: that address has no code in it. Sign in again and copy the whole address.");
						return;
					}
					if ("error" in got) {
						new Notice(`Better Calendars: Google said "${got.error}". Sign in again.`);
						return;
					}
					b.setDisabled(true);
					try {
						await connectHealth(this.plugin, got.code);
						new Notice("Better Calendars: connected to Google Health.");
						this.display();
					} catch (e) {
						new Notice(`Better Calendars: couldn't connect (${e instanceof Error ? e.message : String(e)}).`, 15_000);
						b.setDisabled(false);
					}
				})
			);

		if (connected) {
			new Setting(at.upkeep)
				.setName("Fill in steps now")
				.setDesc("Today and the past 7 days, into daily notes whose steps are empty (or hold a number this plugin wrote).")
				.addButton((b) => b.setButtonText("Fill in").onClick(() => void this.plugin.fillStepsNow()));
		}
	}

	/**
	 * Draw one part of the page. If it fails (unexpected settings data, say),
	 * show the error there and go on with the rest, instead of the whole page
	 * not opening; "Show diagnostics" lists the error too.
	 */
	private pwSection(name: string, draw: () => void): void {
		try {
			draw();
		} catch (e) {
			this.plugin.recordProblem(`Settings, ${name}`, e);
			const row = new Setting(this.containerEl).setName(`${name}: couldn't be shown`).setClass("bc-section-error").setDesc(
				`${e instanceof Error ? e.message : String(e)}. Run "Better Calendars: Show diagnostics" from the command palette and send what it shows.`
			);
			// At the top, always in sight: not inside a section that may be folded.
			this.containerEl.prepend(row.settingEl);
		}
	}

	private renderCheckins(save: () => Promise<void>): void {
		const at = this.pwSlots;
		const settings = this.plugin.settings;
		const list = (text: string) =>
			text
				.split(/[,\n]/)
				.map((t) => normalizeTag(t))
				.filter(Boolean);


		const keyIsSecret = () =>
			settings.fsqApiKey !== "" && settings.fsqApiKey === settings.swarmClientSecret;
		const keySetting = new Setting(at.placeSearch)
			.setName("Service API key")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setPlaceholder("Paste the Service API Key")
					.setValue(settings.fsqApiKey)
					.onChange(async (v) => {
						settings.fsqApiKey = v.trim();
						showKeyWarning();
						await save();
					});
			})
			.addButton((b) =>
				b.setButtonText("Check key").onClick(async () => {
					b.setDisabled(true);
					try {
						await searchPlaces(settings.fsqApiKey, {
							near: this.plugin.lastLocation() ?? { lat: 40.758, lng: -73.9855 },
							limit: 1,
						});
						new Notice("Better Calendars: the Service API key works.");
					} catch (e) {
						new Notice(`Better Calendars: ${e instanceof Error ? e.message : String(e)}`, 15_000);
					} finally {
						b.setDisabled(false);
					}
				})
			);

		keySetting.descEl.appendText(
			"In the Foursquare developer console: open your project, go to Service API Keys and generate a key. Copy the key it shows (it's shown only once). This is not the Client Secret."
		);
		const keyWarning = keySetting.descEl.createDiv({
			cls: "mod-warning",
			text: "This is your Client Secret, not a Service API Key. Place search needs the Service API Key.",
		});
		const showKeyWarning = () => keyWarning.toggle(keyIsSecret());
		showKeyWarning();

		const connected = Boolean(settings.swarmToken);
		const swarm = new Setting(at.swarm)
			.setName("Swarm account")
			.setDesc(
				connected
					? `Connected as ${settings.swarmUser || "your account"}.`
					: `Not connected. In your Foursquare developer project, set the redirect URL to ${SWARM_REDIRECT}, enter the Client ID and Client Secret below (the two values shown on the project page), then connect.`
			);
		if (connected) {
			swarm.addButton((b) =>
				b.setButtonText("Disconnect").onClick(async () => {
					await disconnectSwarm(this.plugin);
					this.display();
				})
			);
		} else {
			swarm.addButton((b) =>
				b
					.setButtonText("Connect")
					.setCta()
					.onClick(() => startSwarmConnect(this.plugin))
			);
		}
		if (connected) {
			new Setting(at.upkeep)
				.setName("Swarm history")
				.setDesc(
					`${settings.swarmReviewed.length.toLocaleString()} check-ins reviewed, ${settings.swarmSkippedPlaces.length.toLocaleString()} places skipped. New check-ins from the Swarm app are pulled in ${this.plugin.backgroundOnThisDevice() ? "on this device" : "on another device (\"Run background tasks on this device\" is off here)"}.`
				)
				.addButton((b) =>
					b
						.setButtonText("Bring skipped back")
						.setDisabled(settings.swarmSkipped.length === 0 && settings.swarmSkippedPlaces.length === 0)
						.onClick(async () => {
							settings.swarmSkipped = [];
							settings.swarmSkippedPlaces = [];
							await this.plugin.saveSettings();
							this.display();
						})
				)
				.addButton((b) => b.setButtonText("Catch up").onClick(() => openReview(this.plugin)));
		}
		new Setting(at.swarm).setName("Client ID").setDesc("For connecting Swarm only.").addText((t) =>
			t.setValue(settings.swarmClientId).onChange(async (v) => {
				settings.swarmClientId = v.trim();
				await save();
			})
		);
		new Setting(at.swarm)
			.setName("Client secret")
			.setDesc("For connecting Swarm only. Not used for place search.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setValue(settings.swarmClientSecret).onChange(async (v) => {
					settings.swarmClientSecret = v.trim();
					showKeyWarning();
					await save();
				});
			});
		if (settings.swarmQueue.length > 0) {
			new Setting(at.upkeep)
				.setName("Waiting for Swarm")
				.setDesc(
					`${settings.swarmQueue.length} check-in${settings.swarmQueue.length === 1 ? "" : "s"} will be posted on the next refresh: ${settings.swarmQueue.map((q) => q.placeName).join(", ")}. Last error: ${settings.swarmQueue[settings.swarmQueue.length - 1]?.lastError ?? ""}`
				)
				.addButton((b) =>
					b.setButtonText("Discard").onClick(async () => {
						settings.swarmQueue = [];
						await save();
						this.display();
					})
				);
		}

		new Setting(at.places)
			.setName("Places folder")
			.setDesc("Where place notes live.")
			.addText((t) => {
				t.setPlaceholder("Planning & Productivity/Travel")
					.setValue(settings.placesFolder)
					.onChange(async (v) => {
						settings.placesFolder = v.trim();
						await save();
					});
				new FolderSuggest(this.app, t.inputEl, (v) => {
					settings.placesFolder = v;
					void save();
				});
			});
		new Setting(at.placesMore)
			.setName("Coordinates")
			.setDesc("Place note property with \"lat, lng\".")
			.addText((t) =>
				t
					.setPlaceholder("Geolink")
					.setValue(settings.geolinkProperty)
					.onChange(async (v) => {
						settings.geolinkProperty = v.trim() || "Geolink";
						await save();
					})
			);
		new Setting(at.placesMore)
			.setName("Places in daily notes")
			.setDesc("Daily note property that lists the day's places.")
			.addText((t) =>
				t
					.setPlaceholder("Places")
					.setValue(settings.dailyPlacesProperty)
					.onChange(async (v) => {
						settings.dailyPlacesProperty = v.trim() || "Places";
						await save();
					})
			);
		new Setting(at.placesMore)
			.setName("Hide fsq property")
			.setDesc("Hide the fsq property in the properties panel. It stays in the note, because that's how places are recognized.")
			.addToggle((t) =>
				t.setValue(settings.hideFsq).onChange(async (v) => {
					settings.hideFsq = v;
					this.plugin.applyHideEventId();
					await save();
				})
			);
		new Setting(at.placesMore)
			.setName("Your tags")
			.setDesc("Offered as chips when you check in. Separate with commas.")
			.addTextArea((t) =>
				t.setValue(settings.checkinTags.join(", ")).onChange(async (v) => {
					settings.checkinTags = list(v);
					await save();
				})
			);
		new Setting(at.placesMore)
			.setName("Rating choices")
			.setDesc("The ratings offered when checking in or reviewing, in order. Separate with commas.")
			.addText((t) =>
				t.setValue(settings.ratingOptions.join(", ")).onChange(async (v) => {
					settings.ratingOptions = v
						.split(",")
						.map((x) => x.trim())
						.filter(Boolean);
					await save();
				})
			);
		new Setting(at.placesMore)
			.setName("Always add")
			.setDesc("Tags every place note gets.")
			.addText((t) =>
				t.setValue(settings.alwaysTags.join(", ")).onChange(async (v) => {
					settings.alwaysTags = list(v);
					await save();
				})
			);
		new Setting(at.placesMore)
			.setName("Tags that add another tag")
			.setDesc("One per line, e.g. \"pizza: food\": a place tagged pizza also gets food.")
			.addTextArea((t) => {
				t.inputEl.rows = 4;
				t.setValue(
					Object.entries(settings.impliedTags)
						.map(([k, v]) => `${k}: ${(Array.isArray(v) ? v : [String(v)]).join(", ")}`)
						.join("\n")
				).onChange(async (v) => {
					const map: Record<string, string[]> = {};
					for (const line of v.split("\n")) {
						const [k, rest] = line.split(":");
						const key = normalizeTag(k ?? "");
						const tags = list(rest ?? "");
						if (key && tags.length > 0) map[key] = tags;
					}
					settings.impliedTags = map;
					await save();
				});
			});

		// Tolerate entries missing a name or tag (older or damaged data).
		const cats = Object.entries(settings.categoryTags)
			.map(([id, e]) => [id, { name: String(e?.name || id), tag: typeof e?.tag === "string" ? e.tag : "" }] as const)
			.sort((a, b) => a[1].name.localeCompare(b[1].name));
		for (const [id, entry] of cats) {
			new Setting(at.categories)
				.setName(entry.name)
				.setClass("bc-category-row")
				.addDropdown((d) => {
					d.addOption("", "No tag");
					for (const t of settings.checkinTags) d.addOption(t, t);
					if (entry.tag && !settings.checkinTags.includes(entry.tag)) d.addOption(entry.tag, entry.tag);
					d.setValue(entry.tag).onChange(async (v) => {
						settings.categoryTags[id] = { name: entry.name, tag: v };
						await save();
					});
				})
				.addExtraButton((b) =>
					b
						.setIcon("trash")
						.setTooltip("Forget (ask again next time)")
						.onClick(async () => {
							delete settings.categoryTags[id];
							await save();
							this.display();
						})
				);
		}
	}

	private renderCalendar(calendar: CalendarSource): void {
		const settings = this.plugin.settings;
		const status = this.plugin.manager.getStatus(calendar.id);
		let desc = calendar.enabled ? "" : "Disabled. ";
		if (status.kind === "ok") desc += `${status.count} events loaded.`;
		else if (status.kind === "error") desc += `Error: ${status.message}`;
		else if (status.kind === "fetching") desc += "Loading…";
		if (calendar.enabled && !calendar.autoImport) desc += " Not imported automatically.";

		const row = new Setting(this.pwSlots.calendars).setName(calendar.name).setDesc(desc.trim());
		const swatch = row.nameEl.createSpan({ cls: "bc-swatch" });
		swatch.style.setProperty("--bc-dot", calendar.color);
		row.nameEl.prepend(swatch);
		row.addExtraButton((b) =>
			b
				.setIcon("pencil")
				.setTooltip("Edit")
				.onClick(() => {
					new CalendarEditModal(this.app, this.plugin, calendar, async (c) => {
						const i = settings.calendars.findIndex((x) => x.id === c.id);
						if (i >= 0) settings.calendars[i] = c;
						await this.plugin.saveSettings();
						this.display();
						// Imports right away only where background tasks run; elsewhere just refresh the view.
						void this.plugin.refreshAndImport(this.plugin.backgroundOnThisDevice());
					}).open();
				})
		);
		row.addExtraButton((b) =>
			b
				.setIcon("trash")
				.setTooltip("Remove")
				.onClick(() => {
					new ConfirmModal(
						this.app,
						`Remove "${calendar.name}"?`,
						"Notes already created from this calendar are kept.",
						"Remove",
						async () => {
							settings.calendars = settings.calendars.filter((c) => c.id !== calendar.id);
							this.plugin.manager.forget(calendar.id);
							await this.plugin.saveSettings();
							this.display();
						}
					).open();
				})
		);
	}
}
