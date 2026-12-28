import { describe, expect, it } from "vitest";
import { matchNotes, openLink, putLink, withoutLinks } from "../src/util/link-text";
import { swarmShout } from "../src/checkins/logic";

describe("[[links]] in text boxes", () => {
	it("finds the open [[ before the cursor", () => {
		expect(openLink("Lunch with [[mo", 15)).toEqual({ start: 11, query: "mo" });
		expect(openLink("Lunch with [[Mom]] ", 19)).toBeNull();
		expect(openLink("no link", 7)).toBeNull();
	});

	it("puts the picked note in, closing the link", () => {
		expect(putLink("Lunch with [[mo and more", 15, "Mom")).toEqual({ text: "Lunch with [[Mom]] and more", caret: 18 });
		expect(putLink("Lunch with [[mo]]", 15, "Mom").text).toBe("Lunch with [[Mom]]");
	});

	it("lists names starting with what's typed first, then containing it", () => {
		const notes = ["Grandmom", "Mom", "Moma Museum", "Tom"].map((basename) => ({ basename }));
		expect(matchNotes(notes, "mom").map((n) => n.basename)).toEqual(["Mom", "Moma Museum", "Grandmom"]);
	});

	it("gives Swarm the words, not the brackets", () => {
		expect(withoutLinks("At [[Places/Joe's Pizza]] with [[Mom|my mom]]")).toBe("At Joe's Pizza with my mom");
		expect(swarmShout("With [[Mom]]")).toBe("With Mom");
	});
});
