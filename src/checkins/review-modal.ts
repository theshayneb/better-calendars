import { App, Modal, Notice, TFile, moment } from "obsidian";
import type BetterCalendarsPlugin from "../main";
import { createDailyNote, dailyNoteConfig, getDailyNote } from "../daily/daily-notes";
import { ask } from "./checkin-modal";
import { refreshHistory } from "./history";
import {
	SwarmCheckin,
	localDate,
	localStamp,
	pendingCheckins,
	reviewTotal,
	visitsHere,
} from "./history-logic";
import { PlaceNoteInfo, cleanFileName, matchPlaceNote, visitEntry } from "./logic";
import { addPlaceToDailyNote, listPlaceNotes, recordVisit, suggestedNoteName } from "./place-notes";
import { NoteSearchModal, TagPicker, currentRating, noteNameField, ratingField } from "./tag-picker";

/** Progress is saved to the (synced) settings every this many check-ins, and on close. */
const SAVE_EVERY = 10;

/** "Catch up on Swarm history": one past check-in at a time, newest first. */
export class ReviewModal extends Modal {
	private pwHistory: SwarmCheckin[] = [];
	/** A note picked with "Link to a different note…", for the check-in on screen. */
	private pwPicked: { checkinId: string; file: TFile } | null = null;
	private pwPending: SwarmCheckin[] = [];
	private pwTotal = 0;
	private pwNotes: PlaceNoteInfo[] = [];
	private pwUnsaved = 0;
	private pwBusy = false;
	/** Put off with "Later": shown again at the end of this session and next time. Not saved. */
	private readonly pwLater: string[] = [];
	/** Set when the review is closed, so a running save stops. */
	private pwClosed = false;
	/** The footer's button that ends the review: "Next" inside Media Manager's daily check-in, else "Done". */
	private pwFinishBtn: HTMLButtonElement | null = null;
	private pwFinishText: HTMLElement | null = null;
	private pwWatch: MutationObserver | null = null;

	constructor(private readonly plugin: BetterCalendarsPlugin) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass("bc-ci-modal");
		this.setTitle("Swarm history");
		this.pwFooter();
		if (!this.plugin.settings.swarmToken) {
			this.contentEl.createEl("p", {
				text: "Connect Swarm first: Settings → Better Calendars → Check-ins → Swarm.",
			});
			this.pwFooterFor(0);
			return;
		}
		const status = this.contentEl.createEl("p", { cls: "bc-ci-status", text: "Loading your Swarm history…" });
		refreshHistory(this.plugin, (fetched, total) => {
			status.setText(`Loading your Swarm history… ${fetched.toLocaleString()} of ${total.toLocaleString()}`);
		})
			.then(({ history }) => {
				this.pwHistory = history;
				this.pwMigrateSkipped();
				this.pwNext();
			})
			.catch((e: unknown) => {
				this.pwFooterFor(0);
				status.setText(
					`Couldn't load your Swarm history. ${e instanceof Error ? e.message : String(e)}`
				);
			});
	}

	/**
	 * Below the content, always there: what's left and a button that ends the review. Inside Media
	 * Manager's daily check-in (its step bar, `.pmn-steps`, is put above the content after opening)
	 * it reads "Next", so closing doesn't feel like quitting the check-in.
	 */
	private pwFooter(): void {
		const foot = this.modalEl.createDiv({ cls: "bc-rv-finish" });
		this.pwFinishText = foot.createSpan({ cls: "bc-rv-finish-left" });
		const btn = foot.createEl("button", { text: "Done" });
		btn.onclick = () => this.close();
		this.pwFinishBtn = btn;
		const label = () => {
			const inCheckIn = Boolean(this.modalEl.querySelector(".pmn-steps"));
			btn.setText(inCheckIn ? "Next" : "Done");
			btn.setAttr("aria-label", inCheckIn ? "Next: on with the daily check-in" : "Done: close the Swarm review");
		};
		label();
		if (typeof MutationObserver !== "undefined") {
			this.pwWatch = new MutationObserver(label);
			this.pwWatch.observe(this.modalEl, { childList: true });
		}
	}

	/** The footer for the check-in now showing, or none (caught up): the button is the main one then. */
	private pwFooterFor(left: number): void {
		this.pwFinishText?.setText(left > 0 ? `${left.toLocaleString()} to go` : "");
		this.pwFinishBtn?.toggleClass("mod-cta", left === 0);
	}

	onClose(): void {
		this.pwWatch?.disconnect();
		this.pwClosed = true;
		this.contentEl.empty();
		if (this.pwUnsaved > 0) void this.plugin.saveSettings();
	}

	/**
	 * Before 1.3.1, Skip recorded single check-ins. Skip now means the whole
	 * place, so turn those into skipped places.
	 */
	private pwMigrateSkipped(): void {
		const s = this.plugin.settings;
		if (s.swarmSkipped.length === 0) return;
		const byId = new Map(this.pwHistory.map((c) => [c.id, c]));
		const keep: string[] = [];
		for (const id of s.swarmSkipped) {
			const venue = byId.get(id)?.place?.id;
			if (venue) {
				if (!s.swarmSkippedPlaces.includes(venue)) s.swarmSkippedPlaces.push(venue);
			} else keep.push(id);
		}
		if (keep.length !== s.swarmSkipped.length) {
			s.swarmSkipped = keep;
			void this.plugin.saveSettings();
		}
	}

	private pwRecompute(): void {
		const s = this.plugin.settings;
		const pending = pendingCheckins(
			this.pwHistory,
			[...s.swarmReviewed, ...s.swarmSkipped],
			s.swarmPostedIds,
			s.swarmSkippedPlaces
		);
		// "Later" ones go to the end of the queue.
		const later = new Set(this.pwLater);
		this.pwPending = [
			...pending.filter((c) => !later.has(c.id)),
			...this.pwLater.map((id) => pending.find((c) => c.id === id)).filter((c): c is SwarmCheckin => Boolean(c)),
		];
		this.pwTotal = reviewTotal(this.pwHistory, s.swarmPostedIds);
	}

	private async pwMarkReviewed(ids: string[]): Promise<void> {
		const reviewed = this.plugin.settings.swarmReviewed;
		const have = new Set(reviewed);
		for (const id of ids) if (!have.has(id)) reviewed.push(id);
		this.pwUnsaved += ids.length;
		if (this.pwUnsaved >= SAVE_EVERY) {
			this.pwUnsaved = 0;
			await this.plugin.saveSettings();
		}
	}

	private pwNext(): void {
		this.pwRecompute();
		this.pwNotes = listPlaceNotes(this.app, this.plugin.settings);
		const next = this.pwPending[0];
		const { contentEl } = this;
		contentEl.empty();
		this.pwFooterFor(this.pwPending.length);
		if (!next) {
			contentEl.createEl("p", {
				text:
					this.pwTotal === 0
						? "Your Swarm history is empty."
						: `All caught up: you've reviewed all ${this.pwTotal.toLocaleString()} check-ins.`,
			});
			return;
		}
		this.pwShow(next);
	}

	private pwShow(c: SwarmCheckin): void {
		const plugin = this.plugin;
		const settings = plugin.settings;
		const { contentEl } = this;
		contentEl.empty();

		// One line: where you are, and when this check-in was.
		const position = this.pwTotal - this.pwPending.length + 1;
		const date = localDate(c);
		const stamp = localStamp(c);
		contentEl.createEl("p", {
			cls: "bc-rv-sub",
			text: `Swarm check-in ${position.toLocaleString()} of ${this.pwTotal.toLocaleString()} · ${moment(date, "YYYY-MM-DD").format("ddd D MMM YYYY")} · ${stamp.slice(11)}`,
		});

		const place = c.place;
		if (!place) {
			const card = contentEl.createDiv({ cls: "bc-rv-card" });
			card.createEl("h3", { cls: "bc-rv-place", text: "A place that's no longer on Foursquare" });
			card.createEl("p", { cls: "bc-ci-sub", text: "There's nothing to save for this check-in." });
			if (c.shout) card.createEl("blockquote", { cls: "bc-rv-shout", text: c.shout });
			this.pwButtons(null, async () => {
				await this.pwMarkReviewed([c.id]);
			});
			return;
		}

		// The place, and what's saved: its note, the daily note, and how.
		const card = contentEl.createDiv({ cls: "bc-rv-card" });
		card.createEl("h3", { cls: "bc-rv-place", text: place.name });
		card.createEl("p", {
			cls: "bc-ci-sub",
			text: [place.categories[0]?.name, place.address].filter(Boolean).join(" · "),
		});
		if (c.shout) card.createEl("blockquote", { cls: "bc-rv-shout", text: c.shout });
		const picked = this.pwPicked?.checkinId === c.id ? this.pwPicked.file : null;
		const note = picked ? null : matchPlaceNote(place, this.pwNotes);
		const noteFile = picked ?? (note ? this.app.vault.getFileByPath(note.path) : null);

		// Note: the one it has (Change…), the one picked (Undo), or a new one to create (Use an existing note…).
		const linkRow = card.createDiv({ cls: "bc-rv-row" });
		const linkBox = linkRow.createEl("input", { attr: { type: "checkbox", "aria-label": "Create or link place note" } });
		linkBox.checked = true;
		const linkText = linkRow.createDiv({ cls: "bc-rv-row-text" });
		let noteName: (() => string) | null = null;
		if (noteFile) {
			linkText.createSpan({ text: picked ? `Linking to: ${picked.basename}` : `Note exists: ${note!.basename}` });
			if (note) linkText.createDiv({ cls: "bc-ci-sub", text: `${note.visits} visit${note.visits === 1 ? "" : "s"} recorded` });
		} else {
			linkText.createSpan({ text: "Create note" });
			noteName = noteNameField(linkText, suggestedNoteName(this.app, settings, place));
		}
		const findBtn = linkRow.createEl("button", {
			cls: "bc-rv-find",
			text: noteFile ? "Change…" : "Use an existing note…",
			attr: { "aria-label": "Link to a different note" },
		});
		findBtn.onclick = () => {
			new NoteSearchModal(this.app, settings.placesFolder, (file) => {
				this.pwPicked = { checkinId: c.id, file };
				this.pwShow(c);
			}).open();
		};
		if (picked) {
			const undo = linkRow.createEl("button", { cls: "bc-rv-find", text: "Undo" });
			undo.onclick = () => {
				this.pwPicked = null;
				this.pwShow(c);
			};
		}

		const config = dailyNoteConfig(this.app, settings);
		let daily: TFile | null = getDailyNote(this.app, config, moment(date, "YYYY-MM-DD"));
		const dailyRow = card.createEl("label", { cls: "bc-rv-row" });
		const dailyBox = dailyRow.createEl("input", { attr: { type: "checkbox" } });
		const dailyText = dailyRow.createSpan({ cls: "bc-rv-row-text" });
		const createDaily = card.createEl("button", {
			cls: "bc-rv-create-daily",
			text: `Create ${date} from your template`,
		});
		// Plain text: always in view (used often), usable while the daily note is ticked.
		const textRow = card.createEl("label", { cls: "bc-rv-row bc-rv-sub-check" });
		const textBox = textRow.createEl("input", { attr: { type: "checkbox" } });
		textRow.createSpan({ cls: "bc-rv-row-text", text: "As plain text, not a link" });
		const showTextOption = () => {
			textBox.disabled = !dailyBox.checked;
			textRow.toggleClass("is-off", !dailyBox.checked);
		};
		dailyBox.addEventListener("change", showTextOption);
		const here = visitsHere(this.pwPending, place.id);
		let allBox: HTMLInputElement | null = null;
		const dayExists = (d: string) => Boolean(getDailyNote(this.app, config, moment(d, "YYYY-MM-DD")));
		const showDaily = () => {
			if (allBox?.checked) {
				const days = [...new Set(here.map(localDate))];
				const missing = days.filter((d) => !dayExists(d)).length;
				dailyText.setText(
					`Add to the daily notes of all ${here.length} visits` +
						(missing > 0
							? ` (${missing} of ${days.length} day${days.length === 1 ? "" : "s"} ${missing === 1 ? "has" : "have"} no daily note; you'll be asked)`
							: "")
				);
				createDaily.toggle(false);
			} else {
				dailyText.setText(daily ? `Add to daily note ${date}` : `Add to daily note ${date} (doesn't exist)`);
				createDaily.toggle(!daily);
			}
		};
		dailyBox.checked = Boolean(daily);
		createDaily.onclick = async () => {
			createDaily.disabled = true;
			try {
				daily = await createDailyNote(this.app, settings, moment(date, "YYYY-MM-DD"));
				dailyBox.checked = true;
			} catch (e) {
				new Notice(`Couldn't create the daily note. ${e instanceof Error ? e.message : String(e)}`);
			}
			createDaily.disabled = false;
			showDaily();
			showTextOption();
		};
		showDaily();
		showTextOption();

		// Tags and rating.
		const choices = contentEl.createDiv({ cls: "bc-rv-card" });
		let saveBtn: HTMLButtonElement | null = null;
		const picker = new TagPicker(this.app, settings, choices, place, noteFile, () => {
			if (saveBtn) saveBtn.disabled = linkBox.checked && !picker.ready();
		});
		const rating = ratingField(choices, settings.ratingOptions, currentRating(this.app, noteFile));
		linkBox.onchange = () => {
			if (saveBtn) saveBtn.disabled = linkBox.checked && !picker.ready();
		};

		// The rarer choice, folded: every visit to this place at once.
		if (here.length > 1) {
			const more = contentEl.createEl("details", { cls: "bc-rv-more" });
			more.createEl("summary", { text: `More options (all ${here.length} visits here)` });
			const allRow = more.createEl("label", { cls: "bc-rv-row" });
			const box = allRow.createEl("input", { attr: { type: "checkbox" } });
			allBox = box;
			allRow.createSpan({ cls: "bc-rv-row-text", text: `Apply to all ${here.length} visits here` });
			// The visits it would save, with whether their day has a daily note.
			const list = more.createEl("ul", { cls: "bc-rv-visits" });
			for (const v of here) {
				const d = localDate(v);
				const li = list.createEl("li");
				li.createSpan({ text: `${moment(d, "YYYY-MM-DD").format("ddd")} ${localStamp(v)}` });
				li.createSpan({
					cls: dayExists(d) ? "bc-rv-has-daily" : "bc-rv-no-daily",
					text: dayExists(d) ? " · daily note ✓" : " · no daily note",
				});
				if (v.shout) li.createSpan({ cls: "bc-rv-visit-shout", text: ` · “${v.shout}”` });
			}
			list.toggle(false);
			box.onchange = () => {
				list.toggle(box.checked);
				if (box.checked) dailyBox.checked = here.some((v) => dayExists(localDate(v)));
				else dailyBox.checked = Boolean(daily);
				showDaily();
				showTextOption();
			};
		}

		saveBtn = this.pwButtons(picker, async () => {
			const items = allBox?.checked ? here : [c];
			const choice = picker.result();
			return this.pwSave(items, picker, {
				link: linkBox.checked,
				daily: dailyBox.checked,
				asText: textBox.checked,
				tags: choice.tags,
				projects: choice.projects,
				existingNote: noteFile,
				target: picked,
				rating: rating(),
				placeName: place.name,
				noteName: noteName ? noteName() : undefined,
			});
		});
		saveBtn.disabled = linkBox.checked && !picker.ready();
	}

	/** Skip / Save and next. Returns the save button. */
	private pwButtons(picker: TagPicker | null, onSave: () => Promise<boolean | void>): HTMLButtonElement {
		const row = this.contentEl.createDiv({ cls: "bc-rv-buttons" });
		const later = row.createEl("button", { text: "Later" });
		later.setAttr("aria-label", "Later: comes back next time");
		const skip = row.createEl("button", { text: "Skip" });
		skip.setAttr("aria-label", this.pwPending[0]?.place ? "Skip this place: none of its visits are shown again" : "Skip this check-in");
		const save = row.createEl("button", { cls: "mod-cta", text: picker ? "Save" : "Next" });
		const current = this.pwPending[0];
		later.onclick = () => {
			if (this.pwBusy || !current) return;
			const i = this.pwLater.indexOf(current.id);
			if (i >= 0) this.pwLater.splice(i, 1);
			this.pwLater.push(current.id);
			this.pwNext();
		};
		skip.onclick = async () => {
			if (this.pwBusy || !current) return;
			this.pwBusy = true;
			// Skip means the place: none of its visits come back (a check-in without a place is skipped on its own).
			const s = this.plugin.settings;
			const venue = current.place?.id;
			if (venue) {
				if (!s.swarmSkippedPlaces.includes(venue)) s.swarmSkippedPlaces.push(venue);
			} else if (!s.swarmSkipped.includes(current.id)) {
				s.swarmSkipped.push(current.id);
			}
			this.pwUnsaved++;
			if (this.pwUnsaved >= SAVE_EVERY) {
				this.pwUnsaved = 0;
				await this.plugin.saveSettings();
			}
			this.pwBusy = false;
			this.pwNext();
		};
		save.onclick = async () => {
			if (this.pwBusy) return;
			if (picker && !picker.ready()) {
				new Notice(`Pick a tag for ${picker.categoryName()} first, or "No tag for this category".`);
				return;
			}
			this.pwBusy = true;
			save.disabled = true;
			let saved: boolean | void = true;
			try {
				saved = await onSave();
			} catch (e) {
				console.warn("[Better Calendars] saving a past check-in failed", e);
				new Notice(`Couldn't save this check-in. ${e instanceof Error ? e.message : String(e)}`, 10_000);
				this.pwBusy = false;
				save.disabled = false;
				return;
			}
			this.pwBusy = false;
			if (saved === false) {
				// Cancelled: stay on this check-in.
				save.disabled = false;
				return;
			}
			if (!this.pwClosed) this.pwNext();
		};
		return save;
	}

	/** Returns false when cancelled (nothing saved). */
	private async pwSave(
		items: SwarmCheckin[],
		picker: TagPicker,
		o: {
			link: boolean;
			daily: boolean;
			asText: boolean;
			tags: string[];
			projects: string[];
			existingNote: TFile | null;
			placeName: string;
			noteName: string | undefined;
			target: TFile | null;
			rating: string;
		}
	): Promise<boolean> {
		const app: App = this.app;
		const settings = this.plugin.settings;
		const config = dailyNoteConfig(app, settings);

		// Days among these visits without a daily note: ask what to do (once per save).
		let createMissing = false;
		if (o.daily) {
			const missing = [...new Set(items.map(localDate))].filter(
				(d) => !getDailyNote(app, config, moment(d, "YYYY-MM-DD"))
			);
			if (missing.length > 0) {
				const answer = await ask(
					app,
					"Some days have no daily note",
					items.length === 1
						? `There's no daily note for ${missing[0] ?? ""}. Create it from your template?`
						: `${missing.length} of these ${items.length} visits are on days without a daily note (${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""}). Create those daily notes from your template?`,
					"Create them",
					"Skip those days"
				);
				// Closed with X: cancel, nothing is saved.
				if (answer === null) return false;
				createMissing = answer;
			}
		}

		picker.rememberCategory();
		const done: string[] = [];
		for (const item of items) {
			// Closing the review stops after the visit being written.
			if (this.pwClosed) break;
			done.push(item.id);
			if (!item.place) continue;
			let placeNote: TFile | string | null = null;
			if (o.link) {
				placeNote = await recordVisit(app, settings, {
					place: item.place,
					tags: o.tags,
					projects: o.projects,
					visit: visitEntry(localStamp(item), item.shout),
					noteName: o.noteName,
					target: o.target,
					rating: o.rating,
				});
			} else if (o.daily) {
				placeNote = o.existingNote ?? o.noteName ?? cleanFileName(o.placeName);
			}
			// Plain text uses the place's own name.
			if (o.asText && placeNote) placeNote = o.placeName;
			if (o.daily && placeNote) {
				const day = moment(localDate(item), "YYYY-MM-DD");
				let daily = getDailyNote(app, config, day);
				if (!daily && createMissing) daily = await createDailyNote(app, settings, day);
				if (daily) await addPlaceToDailyNote(app, settings, daily, placeNote, o.asText);
			}
		}
		await this.pwMarkReviewed(done);
		if (this.pwClosed) {
			await this.plugin.saveSettings();
			if (done.length < items.length) {
				new Notice(`Stopped: saved ${done.length} of ${items.length} visits to ${o.placeName}. The rest stay in the review.`);
			}
			return true;
		}
		if (items.length > 1) new Notice(`Saved ${items.length} visits to ${o.placeName}.`);
		return true;
	}
}

export function openReview(plugin: BetterCalendarsPlugin): void {
	new ReviewModal(plugin).open();
}
