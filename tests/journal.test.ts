import { describe, expect, it } from "vitest";
import moment from "moment";
import {
	asList,
	entry,
	entryTime,
	feelingsEntry,
	keyFor,
	linkText,
	prompts,
	propertyFrom,
	quickDue,
	questionsForDay,
	suggestMood,
	union,
	valuesByUse,
	withTag,
} from "../src/journal/logic";

const words = {
	good: ["happy", "calm", "focused"],
	between: ["tired", "scattered", "meh"],
	hard: ["anxious", "sad"],
};

describe("journal entries", () => {
	it("look like the owner's own: 04:42pm: text", () => {
		expect(entryTime(moment("2026-12-28 16:42", "YYYY-MM-DD HH:mm"))).toBe("04:42pm");
		expect(entryTime(moment("2026-12-28 09:05", "YYYY-MM-DD HH:mm"))).toBe("09:05am");
		expect(entry("04:42pm", " Good day ")).toBe("04:42pm: Good day");
	});

	it("say how you felt, with the line typed with it", () => {
		expect(feelingsEntry(["scattered", "tired"])).toBe("Feeling scattered, tired");
		expect(feelingsEntry(["calm"], "coffee helped")).toBe("Feeling calm. coffee helped");
		expect(feelingsEntry([], "just a line")).toBe("just a line");
	});
});

describe("Mood suggestion", () => {
	const choices = ["great", "good", "okay", "meh", "bad"];
	it("points best-first choices by the share of good and hard feelings", () => {
		expect(suggestMood(["happy", "calm"], words, choices)).toBe("great");
		expect(suggestMood(["happy", "tired", "scattered"], words, choices)).toBe("good");
		expect(suggestMood(["tired"], words, choices)).toBe("okay");
		expect(suggestMood(["anxious", "sad"], words, choices)).toBe("bad");
	});
	it("suggests nothing without choices or known feelings", () => {
		expect(suggestMood(["happy"], words, [])).toBeNull();
		expect(suggestMood(["unknown"], words, choices)).toBeNull();
	});
	it("Mood values from notes, most used first", () => {
		expect(valuesByUse(["Good", "Great", "good", ["Great", "Okay"], null, "Great"])).toEqual(["Great", "Good", "Okay"]);
	});
});

describe("questions about the day", () => {
	it("asks about places, then events, then general things, without repeats", () => {
		const list = prompts({
			events: [{ title: "Dentist", time: "10:00am" }, { title: "Joe's Pizza", time: "" }],
			places: ["Joe's Pizza", "joe's pizza"],
		});
		expect(list[0]).toEqual({ label: "Joe's Pizza", question: "You went to Joe's Pizza. How was it?" });
		expect(list[1]).toEqual({ label: "Dentist", question: "How did Dentist go?" });
		expect(list[2].label).toBe("");
	});
	it("reads place names from links", () => {
		expect(linkText("[[Travel/Joe's Pizza]]")).toBe("Joe's Pizza");
		expect(linkText("[[Joe's Pizza|Joe's]]")).toBe("Joe's");
		expect(linkText("Joe's Pizza")).toBe("Joe's Pizza");
	});
});

describe("frontmatter helpers", () => {
	it("reads lists, text and keys in any case", () => {
		expect(asList("a, b")).toEqual(["a", "b"]);
		expect(asList(["a", ["b"]])).toEqual(["a", "b"]);
		expect(asList(null)).toEqual([]);
		expect(keyFor({ mood: "x" }, "Mood")).toBe("mood");
		expect(keyFor({}, "Mood")).toBe("Mood");
		expect(union(["Tired"], ["tired", "calm"])).toEqual(["Tired", "calm"]);
	});
	it("adds a tag once, never nested", () => {
		expect(withTag(["daily"], "#good_thing")).toEqual(["daily", "good_thing"]);
		expect(withTag("daily, good_thing", "good_thing")).toEqual(["daily", "good_thing"]);
		expect(withTag(undefined, "good_thing")).toEqual(["good_thing"]);
	});
	it("names a question's property", () => {
		expect(propertyFrom("Did I do my best to be present?")).toBe("Present");
		expect(propertyFrom("Did I take care of myself?")).toBe("Care_Of_Myself");
		expect(propertyFrom("Drink water")).toBe("Drink_Water");
	});
});

describe("quick mood check timing", () => {
	const at = (s: string) => moment(s, "YYYY-MM-DD HH:mm");
	const day = "2026-12-28";
	it("comes every few hours in the day's hours, a few times a day", () => {
		const last = at("2026-12-28 10:00").valueOf();
		expect(quickDue(at("2026-12-28 12:59"), { day, count: 1, last }, 3, 3)).toBe(false);
		expect(quickDue(at("2026-12-28 13:00"), { day, count: 1, last }, 3, 3)).toBe(true);
		expect(quickDue(at("2026-12-28 13:00"), { day, count: 3, last }, 3, 3)).toBe(false);
		expect(quickDue(at("2026-12-28 21:30"), { day, count: 0, last: 0 }, 3, 3)).toBe(false);
		expect(quickDue(at("2026-12-28 08:30"), { day, count: 0, last: 0 }, 3, 3)).toBe(false);
		// A new day starts the count again.
		expect(quickDue(at("2026-12-29 09:00"), { day, count: 3, last }, 3, 3)).toBe(true);
		expect(quickDue(at("2026-12-29 09:00"), { day, count: 0, last: 0 }, 0, 3)).toBe(false);
	});

	it("takes turns with the 1–5 questions: one a day, each once per round, never two days running", () => {
		const qs = Array.from({ length: 10 }, (_, i) => `Q${i}`);
		const days = Array.from({ length: 60 }, (_, i) => moment("2027-01-01").add(i, "days").format("YYYY-MM-DD"));
		const picks = days.map((d) => questionsForDay(qs, d, 1));
		expect(picks.every((p) => p.length === 1)).toBe(true);
		for (let i = 1; i < picks.length; i++) expect(picks[i]![0]).not.toBe(picks[i - 1]![0]);
		// The same day always gets the same question.
		expect(questionsForDay(qs, days[5]!, 1)).toEqual(picks[5]);
		// Over 60 days each comes up about as often (6 times, give or take a round's edge).
		const counts = new Map<string, number>();
		for (const [q] of picks) counts.set(q!, (counts.get(q!) ?? 0) + 1);
		expect(Math.min(...counts.values())).toBeGreaterThanOrEqual(5);
		expect(Math.max(...counts.values())).toBeLessThanOrEqual(7);
	});

	it("keeps an answered question, and 0 or enough asks them all", () => {
		const qs = ["A", "B", "C", "D"];
		expect(questionsForDay(qs, "2027-03-03", 1, (q) => q === "C")).toEqual(["C"]);
		expect(questionsForDay(qs, "2027-03-03", 0)).toEqual(qs);
		expect(questionsForDay(qs, "2027-03-03", 4)).toEqual(qs);
		expect(questionsForDay(qs, "2027-03-03", 2)).toHaveLength(2);
	});
});
