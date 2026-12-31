// @vitest-environment jsdom
import "./dom";
import { describe, expect, it } from "vitest";
import { visibleText } from "./dom";
import { DEFAULT_SETTINGS } from "../src/settings";
import { SavePlaceModal } from "../src/checkins/save-place-modal";
import type { FsqPlace } from "../src/checkins/logic";

const place: FsqPlace = {
	id: "venue-1", name: "Joe's Pizza", lat: 40.7306, lng: -74.0022, street: "7 Carmine St",
	address: "7 Carmine St, New York, NY 10014", categories: [{ id: "cat-pizza", name: "Pizzeria" }], website: "", distance: null,
};

function modal() {
	const app = {
		vault: { getMarkdownFiles: () => [], getFileByPath: () => null, getAbstractFileByPath: () => null },
		metadataCache: { getFileCache: () => null },
	};
	const plugin = { app, settings: { ...structuredClone(DEFAULT_SETTINGS), placesFolder: "Travel" }, saveSettings: async () => {} };
	const m = new SavePlaceModal(plugin as never) as unknown as {
		pwShared: unknown; pwFound: FsqPlace[]; pwShowResults(p: FsqPlace[], msg: string): void; contentEl: HTMLElement;
	};
	m.pwShared = { url: "https://maps.app.goo.gl/AbC123", name: "Joe's Pizza", address: "7 Carmine St, New York, NY 10014", at: null };
	m.pwFound = [place];
	m.pwShowResults([place], "");
	return m.contentEl;
}

describe("saving a place from a Google Maps link", () => {
	it("lists what it found, best match first, then the place with its note name, tags and Save", () => {
		const el = modal();
		const text = visibleText(el);
		expect(text).toContain("Best match");
		expect(text).toContain("Paste another link");
		(el.querySelector(".bc-ci-row") as HTMLButtonElement).click();
		const place = visibleText(el);
		expect(place).toContain("Note name");
		expect(place).toContain("Save place");
		expect(place).not.toContain("visit");
	});
});
