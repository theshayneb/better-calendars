// The quick mood check: a small card (bottom right on a computer, a sheet at the bottom on a
// phone) that doesn't block typing. Tap a word or two and Save; it goes away by itself if left alone.
import { Notice, Platform, moment } from "obsidian";
import type BetterCalendarsPlugin from "../main";
import { saveQuick } from "./journal";
import { suggestLinks, typingLink } from "../ui/link-suggest";
import { entryTime } from "./logic";

/** Untouched this long, it goes away (and counts as asked). */
const HIDE_AFTER_MS = 2 * 60 * 1000;

export class QuickCheck {
	private pwEl: HTMLElement | null = null;
	private pwTimer: number | null = null;

	constructor(private readonly plugin: BetterCalendarsPlugin) {}

	get pwShowing(): boolean {
		return this.pwEl?.isConnected ?? false;
	}

	show(): void {
		this.hide();
		const picked = new Set<string>();
		let line = "";
		const el = document.body.createDiv({ cls: "bc-quick" });
		if (Platform.isMobile) el.addClass("is-phone");
		el.setAttribute("role", "dialog");
		el.setAttribute("aria-label", "Quick mood check");
		this.pwEl = el;
		const stop = () => {
			if (this.pwTimer !== null) window.clearTimeout(this.pwTimer);
			this.pwTimer = null;
		};
		el.addEventListener("pointerdown", stop);
		el.addEventListener("focusin", stop);
		this.pwTimer = window.setTimeout(() => this.hide(), HIDE_AFTER_MS);

		const head = el.createDiv({ cls: "bc-quick-head" });
		head.createDiv({ cls: "bc-quick-title", text: "How are you right now?" });
		head.createSpan({ cls: "bc-quick-time", text: entryTime(moment()) });
		const close = head.createEl("button", { cls: "bc-quick-close clickable-icon", attr: { "aria-label": "Close" } });
		close.setText("×");
		close.addEventListener("click", () => this.hide());

		const chips = el.createDiv({ cls: "bc-jr-chips" });
		for (const w of this.plugin.settings.quickWords) {
			const b = chips.createEl("button", { cls: "bc-jr-chip", text: w });
			b.setAttribute("aria-pressed", "false");
			b.addEventListener("click", () => {
				if (picked.has(w)) picked.delete(w);
				else picked.add(w);
				b.toggleClass("is-on", picked.has(w));
				b.setAttribute("aria-pressed", String(picked.has(w)));
				save.disabled = picked.size === 0 && !line.trim();
			});
		}
		const input = el.createEl("input", {
			cls: "bc-quick-line",
			attr: { type: "text", placeholder: "Add a line (optional)", "aria-label": "A line about now" },
		});
		input.hide();
		input.addEventListener("input", () => {
			line = input.value;
			save.disabled = picked.size === 0 && !line.trim();
		});
		suggestLinks(this.plugin.app, input);
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && !typingLink(input)) {
				e.preventDefault();
				void doSave();
			}
		});

		const foot = el.createDiv({ cls: "bc-quick-foot" });
		const add = foot.createEl("button", { cls: "bc-jr-link", text: "Add a line…" });
		add.addEventListener("click", () => {
			add.hide();
			input.show();
			input.focus();
		});
		const right = foot.createDiv({ cls: "bc-quick-buttons" });
		right.createEl("button", { text: "Not now" }).addEventListener("click", () => this.hide());
		const save = right.createEl("button", { cls: "mod-cta", text: "Save" });
		save.disabled = true;
		const doSave = async () => {
			if (picked.size === 0 && !line.trim()) return;
			save.disabled = true;
			try {
				await saveQuick(this.plugin, [...picked], line);
				this.hide();
				new Notice(`Better Calendars: added to today's note.`);
			} catch (e) {
				this.plugin.recordProblem("Quick mood check", e);
				new Notice(`Better Calendars: couldn't save (${e instanceof Error ? e.message : String(e)}).`, 10_000);
				save.disabled = false;
			}
		};
		save.addEventListener("click", () => void doSave());
	}

	hide(): void {
		if (this.pwTimer !== null) window.clearTimeout(this.pwTimer);
		this.pwTimer = null;
		this.pwEl?.remove();
		this.pwEl = null;
	}
}
