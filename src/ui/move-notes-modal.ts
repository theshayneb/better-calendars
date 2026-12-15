import { App, Modal, Notice, Setting } from "obsidian";
import type { FolderMoveProposal } from "../events/importer";

/**
 * Review before moving: event notes that aren't in the folder the current
 * settings give them, each with a checkbox (all ticked). Only ticked notes move.
 */
export class MoveNotesModal extends Modal {
	private pwTicked = new Set<string>();
	private pwButton: HTMLButtonElement | null = null;

	constructor(
		app: App,
		private readonly pwProposals: FolderMoveProposal[],
		private readonly pwApply: (approved: FolderMoveProposal[]) => Promise<number>
	) {
		super(app);
		for (const p of pwProposals) this.pwTicked.add(p.path);
	}

	onOpen(): void {
		this.setTitle("Move event notes into their folders");
		const el = this.contentEl;
		const n = this.pwProposals.length;
		if (n === 0) {
			el.createEl("p", {
				text: "Nothing to move: every event note in the event folder is already where the folder and file name settings put it.",
			});
			new Setting(el).addButton((b) => b.setButtonText("Close").onClick(() => this.close()));
			return;
		}
		el.createEl("p", {
			cls: "setting-item-description",
			text: `${n} event note${n === 1 ? " is" : "s are"} not in the folder the current settings give ${n === 1 ? "it" : "them"}. Notes you moved somewhere else yourself aren't listed. Untick anything that should stay; nothing moves until you press the button.`,
		});
		const boxes: HTMLInputElement[] = [];
		const bar = el.createDiv({ cls: "bc-link-people-bar" });
		const all = bar.createEl("button", { text: "Select all" });
		const none = bar.createEl("button", { text: "Select none" });

		const list = el.createDiv({ cls: "bc-link-people-list" });
		for (const p of this.pwProposals) {
			const row = list.createEl("label", { cls: "bc-link-people-row" });
			const box = row.createEl("input", { attr: { type: "checkbox" } });
			box.checked = true;
			boxes.push(box);
			box.addEventListener("change", () => {
				if (box.checked) this.pwTicked.add(p.path);
				else this.pwTicked.delete(p.path);
				this.pwUpdateButton();
			});
			const name = p.path.slice(p.path.lastIndexOf("/") + 1).replace(/\.md$/, "");
			row.createSpan({ cls: "bc-link-people-title", text: name });
			row.createSpan({ cls: "bc-link-people-arrow", text: " → " });
			row.createSpan({ cls: "bc-link-people-to", text: `${p.to || "vault root"}/` });
		}
		const setAll = (on: boolean) => {
			boxes.forEach((b, i) => {
				b.checked = on;
				const path = this.pwProposals[i]?.path ?? "";
				if (on) this.pwTicked.add(path);
				else this.pwTicked.delete(path);
			});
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

	private pwUpdateButton(): void {
		if (!this.pwButton) return;
		const n = this.pwTicked.size;
		this.pwButton.textContent = n === 0 ? "Nothing selected" : `Move ${n} note${n === 1 ? "" : "s"}`;
		this.pwButton.disabled = n === 0;
	}

	private async pwRun(): Promise<void> {
		const approved = this.pwProposals.filter((p) => this.pwTicked.has(p.path));
		if (approved.length === 0) return;
		if (this.pwButton) {
			this.pwButton.disabled = true;
			this.pwButton.textContent = "Moving…";
		}
		try {
			const n = await this.pwApply(approved);
			new Notice(`Better Calendars: moved ${n} event note${n === 1 ? "" : "s"}.`);
		} catch (e) {
			console.warn("[Better Calendars] moving notes failed", e);
			new Notice("Better Calendars: moving notes failed; some notes may not have moved.");
		}
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
