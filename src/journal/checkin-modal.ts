// The evening check-in: how the day felt (feelings and Mood), one thing about the day, and one
// good thing with the 1–5 questions. Saved all at once at the end; Later (or Escape) saves nothing.
import { suggestLinks } from "../ui/link-suggest";
import { Modal, Notice, moment } from "obsidian";
import type { Moment } from "moment";
import type BetterCalendarsPlugin from "../main";
import { DaySoFar, moodChoices, readDay, saveEvening } from "./journal";
import { Prompt, prompts, questionsForDay, suggestMood } from "./logic";

const QUICK_ANSWERS = ["Great", "Fine", "Rough"];

export class JournalModal extends Modal {
	private pwStep = 0;
	private pwDay: DaySoFar | null = null;
	private readonly pwFeelings = new Set<string>();
	private pwChoices: string[] = [];
	private pwMood = "";
	private pwMoodPicked = false;
	private pwPrompts: Prompt[] = [];
	private pwPrompt = 0;
	private pwAnswer = "";
	private pwGood = "";
	/** The day's question (its text) and your 1–5 answer. */
	private pwQuestion: string | null = null;
	private pwRating: number | null = null;
	private pwSaving = false;

	constructor(
		private readonly plugin: BetterCalendarsPlugin,
		private readonly pwDate: Moment = moment(),
		private readonly pwDone?: () => void
	) {
		super(plugin.app);
	}

	private get pwIsToday(): boolean {
		return this.pwDate.isSame(moment(), "day");
	}

	onOpen(): void {
		this.modalEl.addClass("bc-journal-modal");
		this.setTitle(this.pwIsToday ? "Evening check-in" : "How was yesterday?");
		const day = readDay(this.plugin, this.pwDate);
		this.pwDay = day;
		day.feelings.forEach((f) => this.pwFeelings.add(f));
		this.pwChoices = moodChoices(this.plugin);
		this.pwMood = day.mood;
		this.pwPrompts = prompts(day.context);
		if (day.question) {
			this.pwQuestion = day.question.text;
			this.pwRating = day.question.rating;
		}
		this.contentEl.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
			const t = e.target as HTMLElement | null;
			if (t && (t.tagName === "TEXTAREA" || t.tagName === "BUTTON")) return;
			e.preventDefault();
			this.pwForward();
		});
		this.pwDraw();
	}

	onClose(): void {
		this.contentEl.empty();
		this.pwDone?.();
	}

	/** The Mood shown as chosen: yours, or the one the feelings suggest. */
	private pwShownMood(): { mood: string; why: string } {
		if (this.pwMood) {
			return { mood: this.pwMood, why: this.pwMoodPicked ? "" : "Your Mood for the day, from the note." };
		}
		const words = this.plugin.settings.feelingWords;
		const suggested = this.plugin.settings.moodOptions.length > 0
			? suggestMood([...this.pwFeelings], words, this.pwChoices)
			: null;
		return suggested
			? { mood: suggested, why: "Suggested from your feelings. Fills Mood only if it's empty." }
			: { mood: "", why: "Pick one, or leave it for later." };
	}

	private pwForward(): void {
		if (this.pwStep < 2) {
			this.pwStep++;
			this.pwDraw();
		} else void this.pwSave();
	}

	private pwDraw(): void {
		const el = this.contentEl;
		el.empty();
		const date = this.pwDate.format("dddd, MMMM D");
		el.createDiv({ cls: "bc-jr-sub", text: `${this.pwStep + 1} of 3 · ${date}` });
		if (this.pwStep === 0) this.pwFeelPage(el);
		else if (this.pwStep === 1) this.pwDayPage(el);
		else this.pwGoodPage(el);
		const foot = el.createDiv({ cls: "bc-jr-foot" });
		const button = (text: string, onClick: () => void, cta = false) => {
			const b = foot.createEl("button", { text });
			if (cta) b.addClass("mod-cta");
			b.addEventListener("click", onClick);
			return b;
		};
		if (this.pwStep === 0) button("Later", () => this.close());
		else button("Back", () => {
			this.pwStep--;
			this.pwDraw();
		});
		if (this.pwStep < 2) {
			button("Skip", () => {
				if (this.pwStep === 1) this.pwAnswer = "";
				this.pwStep++;
				this.pwDraw();
			});
			button("Next", () => this.pwForward(), true);
		} else {
			const save = button("Save", () => void this.pwSave(), true);
			save.disabled = this.pwSaving;
		}
	}

	private pwChip(parent: HTMLElement, text: string, on: boolean, onClick: () => void): HTMLButtonElement {
		const b = parent.createEl("button", { cls: "bc-jr-chip", text });
		b.setAttribute("aria-pressed", String(on));
		if (on) b.addClass("is-on");
		b.addEventListener("click", onClick);
		return b;
	}

	private pwFeelPage(el: HTMLElement): void {
		const s = this.plugin.settings;
		el.createEl("h2", { cls: "bc-jr-q", text: this.pwIsToday ? "How did today feel?" : "How did yesterday feel?" });
		const groups: [string, string[]][] = [
			["Good", s.feelingWords.good],
			["In between", s.feelingWords.between],
			["Hard", s.feelingWords.hard],
		];
		// Words already in the note that aren't in the lists any more (renamed, removed) stay ticked.
		const known = new Set(groups.flatMap(([, ws]) => ws.map((w) => w.toLowerCase())));
		const others = [...this.pwFeelings].filter((f) => !known.has(f.toLowerCase()));
		if (others.length > 0) groups.push(["Also", others]);
		const box = el.createDiv({ cls: "bc-jr-groups" });
		for (const [label, words] of groups) {
			if (words.length === 0) continue;
			const row = box.createDiv({ cls: "bc-jr-group" });
			row.createDiv({ cls: "bc-jr-label", text: label });
			const chips = row.createDiv({ cls: "bc-jr-chips" });
			for (const w of words) {
				const on = [...this.pwFeelings].some((f) => f.toLowerCase() === w.toLowerCase());
				this.pwChip(chips, w, on, () => {
					const have = [...this.pwFeelings].find((f) => f.toLowerCase() === w.toLowerCase());
					if (have) this.pwFeelings.delete(have);
					else this.pwFeelings.add(w);
					this.pwDraw();
				});
			}
		}
		if (this.pwDay && this.pwDay.feelings.length > 0) {
			el.createDiv({ cls: "bc-jr-hint", text: `Ticked from earlier today: ${this.pwDay.feelings.join(", ")}` });
		}
		if (!s.moodProperty.trim()) return;
		const choices = [...this.pwChoices];
		const shown = this.pwShownMood();
		if (shown.mood && !choices.some((c) => c === shown.mood)) choices.unshift(shown.mood);
		if (choices.length === 0) return;
		const moodRow = el.createDiv({ cls: "bc-jr-group bc-jr-mood" });
		moodRow.createDiv({ cls: "bc-jr-label", text: s.moodProperty.trim() });
		const right = moodRow.createDiv();
		const chips = right.createDiv({ cls: "bc-jr-chips" });
		for (const c of choices) {
			this.pwChip(chips, c, c === shown.mood, () => {
				this.pwMood = c;
				this.pwMoodPicked = true;
				this.pwDraw();
			}).addClass("bc-jr-square");
		}
		if (shown.why) right.createDiv({ cls: "bc-jr-hint", text: shown.why });
	}

	private pwDayPage(el: HTMLElement): void {
		const day = this.pwDay;
		if (day && (day.context.events.length > 0 || day.context.places.length > 0 || day.steps !== null)) {
			const card = el.createDiv({ cls: "bc-jr-card" });
			card.createDiv({ cls: "bc-jr-label", text: this.pwIsToday ? "Your day" : "Yesterday" });
			const grid = card.createDiv({ cls: "bc-jr-day" });
			const row = (a: string, b: string) => {
				grid.createSpan({ cls: "bc-jr-time", text: a });
				grid.createSpan({ text: b });
			};
			for (const e of day.context.events) row(e.time || "All day", e.title);
			for (const p of day.context.places) row("Place", p);
			if (day.steps !== null) row("Steps", day.steps.toLocaleString());
		}
		const prompt = this.pwPrompts[this.pwPrompt % Math.max(1, this.pwPrompts.length)];
		el.createEl("h2", { cls: "bc-jr-q", text: prompt?.question ?? "What do you want to remember about today?" });
		if (this.pwPrompts.length > 1) {
			const other = el.createEl("button", { cls: "bc-jr-link", text: "Ask me something else" });
			other.addEventListener("click", () => {
				this.pwPrompt = (this.pwPrompt + 1) % this.pwPrompts.length;
				this.pwDraw();
			});
		}
		const area = el.createEl("textarea", { cls: "bc-jr-text", attr: { rows: "4", "aria-label": "Your answer" } });
		area.value = this.pwAnswer;
		area.addEventListener("input", () => (this.pwAnswer = area.value));
		suggestLinks(this.app, area);
		el.createDiv({ cls: "bc-jr-hint", text: "Or just tap one:" });
		const chips = el.createDiv({ cls: "bc-jr-chips" });
		for (const q of QUICK_ANSWERS) {
			this.pwChip(chips, q, false, () => {
				this.pwAnswer = q;
				this.pwForward();
			});
		}
		this.pwChip(chips, "Nothing to say", false, () => {
			this.pwAnswer = "";
			this.pwForward();
		});
		window.setTimeout(() => area.focus(), 0);
	}

	private pwGoodPage(el: HTMLElement): void {
		const s = this.plugin.settings;
		el.createEl("h2", { cls: "bc-jr-q", text: "One good thing" });
		const area = el.createEl("textarea", {
			cls: "bc-jr-text",
			attr: { rows: "2", "aria-label": "One good thing", placeholder: "A win, something you're glad about, anything" },
		});
		area.value = this.pwGood;
		area.addEventListener("input", () => (this.pwGood = area.value));
		suggestLinks(this.app, area);
		if (s.goodThingTag.trim()) {
			el.createDiv({ cls: "bc-jr-hint", text: `Adds #${s.goodThingTag.replace(/^#/, "")} to the daily note.` });
		}
		const all = s.journalQuestions.map((q) => q.text.trim()).filter(Boolean);
		if (!this.pwQuestion) this.pwQuestion = questionsForDay(all, this.pwDate.format("YYYY-MM-DD"), 1)[0] ?? null;
		const text = this.pwQuestion;
		if (!text || !s.questionProperty.trim() || !s.ratingProperty.trim()) return;
		const box = el.createDiv({ cls: "bc-jr-questions" });
		const row = box.createDiv({ cls: "bc-jr-question" });
		row.createDiv({ text });
		const scale = row.createDiv({ cls: "bc-jr-scale" });
		for (let n = 1; n <= 5; n++) {
			const b = this.pwChip(scale, String(n), this.pwRating === n, () => {
				this.pwRating = this.pwRating === n ? null : n;
				this.pwDraw();
			});
			b.addClass("bc-jr-square");
			b.setAttribute("aria-label", `${text} ${n} of 5`);
		}
		// Another of your questions, while this one isn't answered.
		if (this.pwRating === null && all.some((q) => q !== text)) {
			const other = box.createEl("button", { cls: "bc-jr-link", text: "Ask me a different one" });
			other.addEventListener("click", () => {
				const at = all.indexOf(text);
				this.pwQuestion = all[(at + 1) % all.length] === text ? all[(at + 2) % all.length]! : all[(at + 1) % all.length]!;
				this.pwDraw();
			});
		}
	}

	private async pwSave(): Promise<void> {
		if (this.pwSaving) return;
		this.pwSaving = true;
		const prompt = this.pwPrompts[this.pwPrompt % Math.max(1, this.pwPrompts.length)];
		const shown = this.pwShownMood();
		try {
			await saveEvening(this.plugin, this.pwDate, {
				feelings: [...this.pwFeelings],
				mood: shown.mood,
				moodPicked: this.pwMoodPicked,
				answer: this.pwAnswer.trim() ? { label: prompt?.label ?? "", text: this.pwAnswer } : null,
				goodThing: this.pwGood,
				question: this.pwQuestion && this.pwRating !== null ? { text: this.pwQuestion, rating: this.pwRating } : null,
			});
			new Notice(`Better Calendars: saved to ${this.pwIsToday ? "today's" : "yesterday's"} note.`);
			this.close();
		} catch (e) {
			this.plugin.recordProblem("Evening check-in", e);
			new Notice(`Better Calendars: couldn't save the check-in (${e instanceof Error ? e.message : String(e)}).`, 10_000);
			this.pwSaving = false;
			this.pwDraw();
		}
	}
}

/** Open the evening check-in for `date` (today by default); resolves once it's closed. */
export function openJournal(plugin: BetterCalendarsPlugin, date: Moment = moment()): Promise<void> {
	return new Promise((resolve) => new JournalModal(plugin, date, resolve).open());
}
