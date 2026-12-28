import { AbstractInputSuggest, App, TFile } from "obsidian";
import { matchNotes, openLink, putLink } from "../util/link-text";

type TextBox = HTMLInputElement | HTMLTextAreaElement;

/**
 * Note suggestions in a plain text box (an input or a textarea), as in the editor: typing "[[mom"
 * lists the notes whose name starts with (then contains) "mom", and picking one puts "[[Mom]]" in.
 */
export class LinkSuggest extends AbstractInputSuggest<TFile> {
	// "pw" prefix: avoid clashing with undocumented members of Obsidian's own class.
	constructor(
		app: App,
		private readonly pwBox: TextBox
	) {
		super(app, pwBox as HTMLInputElement);
		this.limit = 20;
	}

	getValue(): string {
		return this.pwBox.value;
	}

	protected getSuggestions(): TFile[] {
		const box = this.pwBox;
		const open = openLink(box.value, box.selectionStart ?? box.value.length);
		if (!open) return [];
		return matchNotes(this.app.vault.getMarkdownFiles(), open.query);
	}

	renderSuggestion(file: TFile, el: HTMLElement): void {
		el.createDiv({ text: file.basename });
		if (file.parent && file.parent.path !== "/") el.createDiv({ cls: "bc-link-suggest-path", text: file.parent.path });
	}

	selectSuggestion(file: TFile): void {
		const box = this.pwBox;
		const link = this.app.metadataCache.fileToLinktext(file, "", true);
		const { text, caret } = putLink(box.value, box.selectionStart ?? box.value.length, link);
		box.value = text;
		box.focus();
		box.setSelectionRange(caret, caret);
		box.dispatchEvent(new Event("input"));
		this.close();
	}
}

/** Whether the cursor is inside a "[[" not yet closed (so Enter picks a note rather than going on). */
export function typingLink(box: TextBox): boolean {
	return openLink(box.value, box.selectionStart ?? box.value.length) !== null;
}

/** Adds note suggestions to a text box; safe where suggestions can't be made (tests). */
export function suggestLinks(app: App, box: TextBox): void {
	try {
		new LinkSuggest(app, box);
	} catch (e) {
		console.warn("[Better Calendars] note suggestions unavailable", e);
	}
}
