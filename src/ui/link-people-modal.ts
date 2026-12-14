import { App, Modal, Notice, Setting } from "obsidian";
import type { EmailLinkProposal } from "../events/importer";

/**
 * Review before linking: every note whose People property has guest emails
 * that match a person note, with a checkbox per change (all ticked). Only
 * the ticked changes are made.
 */
export class LinkPeopleModal extends Modal {
	private pwTicked = new Set<string>();
	private pwButton: HTMLButtonElement | null = null;

	constructor(
		app: App,
		private readonly pwProposals: EmailLinkProposal[],
		private readonly pwApply: (approved: EmailLinkProposal[]) => Promise<number>
	) {
		super(app);
		for (const p of pwProposals) for (const c of p.changes) this.pwTicked.add(pwKey(p.path, c.from));
	}

	onOpen(): void {
		this.setTitle("Link guest emails to person notes");
		const el = this.contentEl;
		el.addClass("bc-link-people");
		const total = this.pwProposals.reduce((n, p) => n + p.changes.length, 0);
		if (total === 0) {
			el.createEl("p", {
				text: "Nothing to link: no People entry is an email that matches a person note's Email property.",
			});
			new Setting(el).addButton((b) => b.setButtonText("Close").onClick(() => this.close()));
			return;
		}
		el.createEl("p", {
			cls: "setting-item-description",
			text: `${total} guest email${total === 1 ? "" : "s"} in ${this.pwProposals.length} note${this.pwProposals.length === 1 ? "" : "s"} match a person note. Untick anything that shouldn't change; nothing is changed until you press the button.`,
		});
		const boxes: HTMLInputElement[] = [];
		const bar = el.createDiv({ cls: "bc-link-people-bar" });
		const all = bar.createEl("button", { text: "Select all" });
		const none = bar.createEl("button", { text: "Select none" });

		const list = el.createDiv({ cls: "bc-link-people-list" });
		for (const p of this.pwProposals) {
			const group = list.createDiv({ cls: "bc-link-people-note" });
			const name = p.path.replace(/\.md$/, "");
			const title = group.createEl("a", { cls: "bc-link-people-title", text: name.slice(name.lastIndexOf("/") + 1) });
			title.setAttr("aria-label", p.path);
			title.addEventListener("click", (evt) => {
				evt.preventDefault();
				void this.app.workspace.openLinkText(p.path, "", true);
			});
			for (const c of p.changes) {
				const row = group.createEl("label", { cls: "bc-link-people-row" });
				const box = row.createEl("input", { attr: { type: "checkbox" } });
				box.checked = true;
				box.dataset.key = pwKey(p.path, c.from);
				boxes.push(box);
				box.addEventListener("change", () => {
					if (box.checked) this.pwTicked.add(box.dataset.key ?? "");
					else this.pwTicked.delete(box.dataset.key ?? "");
					this.pwUpdateButton();
				});
				row.createSpan({ cls: "bc-link-people-from", text: c.from });
				row.createSpan({ cls: "bc-link-people-arrow", text: " → " });
				row.createSpan({ cls: "bc-link-people-to", text: c.to });
			}
		}
		const setAll = (on: boolean) => {
			for (const b of boxes) {
				b.checked = on;
				if (on) this.pwTicked.add(b.dataset.key ?? "");
				else this.pwTicked.delete(b.dataset.key ?? "");
			}
			this.pwUpdateButton();
		};
		all.addEventListener("click", () => setAll(true));
		none.addEventListener("click", () => setAll(false));

		new Setting(el)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((b) => {
				b.setCta().onClick(() => void this.pwRun());
				this.pwButton = b.buttonEl;
			});
		this.pwUpdateButton();
	}

	private pwApproved(): EmailLinkProposal[] {
		return this.pwProposals
			.map((p) => ({ path: p.path, changes: p.changes.filter((c) => this.pwTicked.has(pwKey(p.path, c.from))) }))
			.filter((p) => p.changes.length > 0);
	}

	private pwUpdateButton(): void {
		if (!this.pwButton) return;
		const n = this.pwTicked.size;
		this.pwButton.textContent = n === 0 ? "Nothing selected" : `Link ${n} guest${n === 1 ? "" : "s"}`;
		this.pwButton.disabled = n === 0;
	}

	private async pwRun(): Promise<void> {
		const approved = this.pwApproved();
		if (approved.length === 0) return;
		if (this.pwButton) {
			this.pwButton.disabled = true;
			this.pwButton.textContent = "Linking…";
		}
		try {
			const n = await this.pwApply(approved);
			new Notice(`Better Calendars: linked ${n} guest${n === 1 ? "" : "s"} to person notes.`);
		} catch (e) {
			console.warn("[Better Calendars] linking guests failed", e);
			new Notice("Better Calendars: linking guests failed; some notes may not have changed.");
		}
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

function pwKey(path: string, from: string): string {
	return `${path}\u0000${from}`;
}
