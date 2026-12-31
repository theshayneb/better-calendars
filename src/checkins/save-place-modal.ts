// "Save a place from a Google Maps link": paste what Google Maps shared (or just its link), pick the
// place it found, and get a place note (made, or the one you have), with no visit recorded.
import { Modal, Notice, requestUrl } from "obsidian";
import type BetterCalendarsPlugin from "../main";
import { FoursquareError, searchPlaces } from "./foursquare";
import { FsqPlace, LatLng, PlaceNoteInfo, matchPlaceNote } from "./logic";
import { SharedPlace, describePage, isMapsLink, isShortLink, parseShared, rankFound, readMapsPage, readMapsUrl } from "./maps-link";
import { listPlaceNotes, recordVisit, suggestedNoteName } from "./place-notes";
import { TagPicker, currentRating, noteNameField, ratingField } from "./tag-picker";
import { markOwnWrite } from "../sync/settle";

export class SavePlaceModal extends Modal {
	private pwShared: SharedPlace | null = null;
	private pwFound: FsqPlace[] = [];
	private pwBusy = false;

	constructor(
		private readonly plugin: BetterCalendarsPlugin,
		private readonly pwText = ""
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass("bc-ci-modal");
		this.pwShowPaste(this.pwText);
		if (this.pwText.trim()) void this.pwFind(this.pwText);
		else void this.pwFromClipboard();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	/** A Google Maps link on the clipboard goes straight in the box. */
	private async pwFromClipboard(): Promise<void> {
		try {
			const text = await navigator.clipboard.readText();
			const url = text.match(/https?:\/\/\S+/)?.[0];
			const box = this.contentEl.querySelector<HTMLTextAreaElement>("textarea.bc-sp-paste");
			if (url && isMapsLink(url) && box && !box.value.trim()) box.value = text.trim();
		} catch {
			// No clipboard access (some phones): paste by hand.
		}
	}

	private pwShowPaste(text: string): void {
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle("Save a place from Google Maps");
		contentEl.createEl("p", {
			cls: "bc-ci-hint",
			text: "In Google Maps, open the place, tap Share and copy it, then paste it here. Its note is made (or found) without adding a visit.",
		});
		const box = contentEl.createEl("textarea", {
			cls: "bc-ci-input bc-sp-paste",
			attr: { rows: "3", placeholder: "https://maps.app.goo.gl/…", "aria-label": "Google Maps link" },
		});
		box.value = text;
		const status = contentEl.createEl("p", { cls: "bc-ci-status" });
		const row = contentEl.createDiv({ cls: "bc-rv-buttons" });
		const find = row.createEl("button", { cls: "mod-cta", text: "Find place" });
		find.onclick = () => void this.pwFind(box.value, status);
		box.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
				e.preventDefault();
				void this.pwFind(box.value, status);
			}
		});
		window.setTimeout(() => box.focus(), 0);
	}

	/** Why the last short link couldn't be read (what Google sent), shown and kept for diagnostics. */
	private pwWhy = "";

	/** What the pasted text says, following a short link when it says too little. */
	private async pwRead(text: string): Promise<SharedPlace> {
		const shared = parseShared(text);
		this.pwWhy = "";
		if (!shared.url || !isShortLink(shared.url) || (shared.name && shared.at)) return shared;
		const page = await this.pwFollow(shared.url);
		return {
			...shared,
			name: shared.name || page.name,
			address: shared.address || page.address,
			at: shared.at ?? page.at,
		};
	}

	/**
	 * Follows a short link to the place: from the address it leads to (when the phone hands back the
	 * redirect itself) or the page there. Asked once as is, then as a desktop browser, since Google
	 * sends different pages to different apps.
	 */
	private async pwFollow(url: string): Promise<{ name: string; address: string; at: LatLng | null }> {
		const tries: Record<string, string>[] = [
			{},
			{
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
				"Accept-Language": "en-US,en;q=0.9",
			},
		];
		const seen: string[] = [];
		let best: { name: string; address: string; at: LatLng | null } = { name: "", address: "", at: null };
		for (const headers of tries) {
			let next = url;
			for (let hop = 0; hop < 4; hop++) {
				try {
					const res = await requestUrl({ url: next, headers, throw: false });
					const location = res.headers?.location ?? res.headers?.Location;
					if (res.status >= 300 && res.status < 400 && location) {
						const target = new URL(location, next).toString();
						const fromUrl = readMapsUrl(target);
						if (fromUrl.name) return fromUrl;
						next = target;
						continue;
					}
					const html = res.text ?? "";
					const found = readMapsPage(html);
					if (found.name) return found;
					best = { ...best, at: best.at ?? found.at };
					seen.push(describePage(res.status, html));
				} catch (e) {
					seen.push(`Couldn't reach Google: ${e instanceof Error ? e.message : String(e)}`);
				}
				break;
			}
		}
		this.pwWhy = seen.join(" ");
		this.plugin.recordProblem("Save a place: reading a Google Maps link", new Error(`${url}: ${this.pwWhy}`));
		return best;
	}

	private async pwFind(text: string, status?: HTMLElement): Promise<void> {
		if (this.pwBusy || !text.trim()) return;
		const key = this.plugin.settings.fsqApiKey.trim();
		if (!key) {
			status?.setText("Add your Foursquare API key first: Settings → Better Calendars → Accounts → Place search.");
			return;
		}
		this.pwBusy = true;
		status?.setText("Looking it up…");
		try {
			const shared = await this.pwRead(text);
			this.pwShared = shared;
			if (!shared.name && shared.at) {
				// Where it is, but not what: the places right there.
				const key2 = this.plugin.settings.fsqApiKey.trim();
				this.pwFound = await searchPlaces(key2, { near: shared.at, limit: 15 });
				this.pwShowResults(this.pwFound, "Couldn't read the place's name from that link. These are the places at that spot:");
				return;
			}
			if (!shared.name) {
				this.pwShowResults(
					[],
					`Couldn't read which place that link is${this.pwWhy ? ` (${this.pwWhy})` : ""}. Type its name to search, or in Google Maps use Share and copy the whole text rather than just the link.`
				);
				return;
			}
			this.pwFound = rankFound(await this.pwSearch(shared.name, shared), shared);
			this.pwShowResults(this.pwFound, this.pwFound.length ? "" : `No places called "${shared.name}" found.`);
		} catch (e) {
			status?.setText(e instanceof FoursquareError ? e.message : `Couldn't look it up: ${String(e)}`);
		} finally {
			this.pwBusy = false;
		}
	}

	/** Foursquare's matches for `name`, near the shared spot or address (or anywhere, if the address isn't understood). */
	private async pwSearch(name: string, shared: SharedPlace): Promise<FsqPlace[]> {
		const key = this.plugin.settings.fsqApiKey.trim();
		if (shared.at) return searchPlaces(key, { near: shared.at, query: name, limit: 10 });
		if (shared.address) {
			try {
				return await searchPlaces(key, { near: null, query: name, limit: 10, nearText: shared.address });
			} catch (e) {
				if (!(e instanceof FoursquareError) || e.status === 401) throw e;
			}
		}
		return searchPlaces(key, { near: null, query: name, limit: 10 });
	}

	private pwShowResults(places: FsqPlace[], message: string): void {
		const { contentEl } = this;
		contentEl.empty();
		const shared = this.pwShared;
		this.setTitle(shared?.name || "Save a place from Google Maps");
		const back = contentEl.createEl("button", { cls: "bc-ci-back", text: "Paste another link" });
		back.onclick = () => this.pwShowPaste("");
		if (shared?.address) contentEl.createEl("p", { cls: "bc-ci-sub", text: shared.address });

		const search = contentEl.createEl("input", {
			cls: "bc-ci-search",
			attr: { type: "search", placeholder: "Search by name", "aria-label": "Search places" },
		});
		search.value = shared?.name ?? "";
		const status = contentEl.createEl("p", { cls: "bc-ci-status", text: message });
		search.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || e.isComposing || !search.value.trim()) return;
			e.preventDefault();
			const s = this.pwShared ?? { url: null, name: "", address: "", at: null };
			status.setText("Searching…");
			this.pwSearch(search.value.trim(), s)
				.then((found) => {
					this.pwShared = { ...s, name: search.value.trim() };
					this.pwFound = rankFound(found, this.pwShared);
					this.pwShowResults(this.pwFound, this.pwFound.length ? "" : "No places found.");
				})
				.catch((err: unknown) => status.setText(err instanceof FoursquareError ? err.message : String(err)));
		});

		const notes = listPlaceNotes(this.app, this.plugin.settings);
		const list = contentEl.createDiv({ cls: "bc-ci-list" });
		places.forEach((place, i) => {
			const note = matchPlaceNote(place, notes);
			const row = list.createEl("button", { cls: "bc-ci-row" });
			const main = row.createSpan({ cls: "bc-ci-row-main" });
			main.createSpan({ cls: "bc-ci-row-name", text: place.name });
			main.createSpan({ cls: "bc-ci-row-sub", text: [place.categories[0]?.name, place.address].filter(Boolean).join(" · ") });
			if (note) row.createSpan({ cls: "bc-ci-row-visits", text: "Has a note" });
			else if (i === 0) row.createSpan({ cls: "bc-ci-row-visits", text: "Best match" });
			row.onclick = () => this.pwShowPlace(place, note);
		});
	}

	private pwShowPlace(place: FsqPlace, note: PlaceNoteInfo | null): void {
		const settings = this.plugin.settings;
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle(place.name);
		const back = contentEl.createEl("button", { cls: "bc-ci-back", text: "Back to the list" });
		back.onclick = () => this.pwShowResults(this.pwFound, "");
		contentEl.createEl("p", { cls: "bc-ci-sub", text: [place.categories[0]?.name, place.address].filter(Boolean).join(" · ") });

		const noteFile = note ? this.app.vault.getFileByPath(note.path) : null;
		if (noteFile) {
			contentEl.createEl("p", { cls: "bc-ci-hint", text: `You already have a note for it: ${noteFile.basename}. Saving adds what it's missing.` });
		}
		const noteName = noteFile ? null : noteNameField(contentEl, suggestedNoteName(this.app, settings, place));
		let save: HTMLButtonElement | null = null;
		const picker = new TagPicker(this.app, settings, contentEl, place, noteFile, () => {
			if (save) save.disabled = !picker.ready();
		});
		const rating = ratingField(contentEl, settings.ratingOptions, currentRating(this.app, noteFile));

		const row = contentEl.createDiv({ cls: "bc-rv-buttons" });
		save = row.createEl("button", { cls: "mod-cta", text: noteFile ? "Update note" : "Save place" });
		save.disabled = !picker.ready();
		save.onclick = async () => {
			if (this.pwBusy || !picker.ready()) return;
			this.pwBusy = true;
			const choice = picker.result();
			try {
				const url = this.pwShared?.url ?? "";
				const file = await recordVisit(this.app, settings, {
					place,
					tags: choice.tags,
					projects: choice.projects,
					noteName: noteName ? noteName() : undefined,
					target: noteFile,
					rating: rating(),
					mapsLink: isMapsLink(url) ? url : undefined,
				});
				markOwnWrite(file.path);
				await this.plugin.saveSettings();
				new Notice(`Saved ${place.name} in ${file.basename}.`);
				this.close();
				await this.app.workspace.getLeaf(false).openFile(file);
			} catch (e) {
				this.plugin.recordProblem("Save a place", e);
				new Notice(`Couldn't save the place: ${e instanceof Error ? e.message : String(e)}`, 10_000);
				this.pwBusy = false;
			}
		};
	}
}
