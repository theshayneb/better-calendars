// @vitest-environment jsdom
import "./dom";
import { describe, expect, it } from "vitest";
import { visibleText } from "./dom";
import { LinkPeopleModal } from "../src/ui/link-people-modal";
import type { EmailLinkProposal } from "../src/events/importer";

const proposals: EmailLinkProposal[] = [
	{
		path: "Calendar/2026/Dinner (2026-03-01).md",
		changes: [
			{ from: "bob@x.com", to: "[[Reference/People/Robert]]" },
			{ from: "ann@x.com", to: "[[Reference/People/Ann]]" },
		],
	},
	{ path: "Calendar/2025/Lunch (2025-05-02).md", changes: [{ from: "bob@x.com", to: "[[Reference/People/Robert]]" }] },
];

function open(list = proposals) {
	const applied: EmailLinkProposal[][] = [];
	const modal = new LinkPeopleModal({ workspace: { openLinkText: async () => {} } } as never, list, async (a) => {
		applied.push(a);
		return a.reduce((n, p) => n + p.changes.length, 0);
	});
	document.body.appendChild(modal.contentEl);
	modal.open();
	const el = modal.contentEl;
	const button = () => Array.from(el.querySelectorAll("button")).find((b) => /^(Link|Nothing selected)/.test(b.textContent ?? ""))!;
	return { el, applied, button };
}

describe("link guest emails review", () => {
	it("lists every change, all ticked, and makes nothing until the button is pressed", () => {
		const { el, applied, button } = open();
		const text = visibleText(el);
		expect(text).toContain("3 guest emails in 2 notes");
		expect(text).toContain("Dinner (2026-03-01)");
		expect(text).toContain("bob@x.com → [[Reference/People/Robert]]");
		expect(el.querySelectorAll("input[type=checkbox]:checked").length).toBe(3);
		expect(button().textContent).toBe("Link 3 guests");
		expect(applied).toEqual([]);
	});

	it("applies only what's left ticked", async () => {
		const { el, applied, button } = open();
		const boxes = el.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
		boxes[1]!.click(); // ann in Dinner
		boxes[2]!.click(); // the whole Lunch note
		expect(button().textContent).toBe("Link 1 guest");
		button().click();
		await new Promise((r) => setTimeout(r, 0));
		expect(applied).toEqual([
			[{ path: "Calendar/2026/Dinner (2026-03-01).md", changes: [{ from: "bob@x.com", to: "[[Reference/People/Robert]]" }] }],
		]);
	});

	it("select none disables the button; nothing to link says so", () => {
		const { el, button } = open();
		Array.from(el.querySelectorAll("button")).find((b) => b.textContent === "Select none")!.click();
		expect(button().disabled).toBe(true);
		expect(visibleText(open([]).el)).toContain("Nothing to link");
	});
});

import { MoveNotesModal } from "../src/ui/move-notes-modal";

describe("move event notes review", () => {
	it("lists each note with its new folder and moves only the ticked ones", async () => {
		const moved: string[][] = [];
		const modal = new MoveNotesModal(
			{} as never,
			[
				{ path: "Calendar/Dinner (2026-11-02).md", to: "Calendar/2026" },
				{ path: "Calendar/Book club (2027-01-25).md", to: "Calendar/2027" },
			],
			async (a) => {
				moved.push(a.map((p) => p.path));
				return a.length;
			}
		);
		document.body.appendChild(modal.contentEl);
		modal.open();
		const el = modal.contentEl;
		expect(visibleText(el)).toContain("Book club (2027-01-25) → Calendar/2027/");
		el.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[0]!.click();
		const button = Array.from(el.querySelectorAll("button")).find((b) => b.textContent?.startsWith("Move"))!;
		expect(button.textContent).toBe("Move 1 note");
		button.click();
		await new Promise((r) => setTimeout(r, 0));
		expect(moved).toEqual([["Calendar/Book club (2027-01-25).md"]]);
	});
});
