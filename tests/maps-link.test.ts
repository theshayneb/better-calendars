import { describe, expect, it } from "vitest";
import { describePage, isMapsLink, parseShared, rankFound, readMapsPage, readMapsUrl } from "../src/checkins/maps-link";
import type { FsqPlace } from "../src/checkins/logic";

const place = (name: string, street: string, lat = 40.73, lng = -74.0): FsqPlace => ({
	id: name, name, lat, lng, street, address: `${street}, New York, NY`, categories: [], website: "", distance: null,
});

describe("reading what Google Maps shares", () => {
	it("reads Android's shared text: name, address, link", () => {
		const s = parseShared("Joe's Pizza\n7 Carmine St, New York, NY 10014\nhttps://maps.app.goo.gl/AbC123");
		expect(s).toEqual({ url: "https://maps.app.goo.gl/AbC123", name: "Joe's Pizza", address: "7 Carmine St, New York, NY 10014", at: null });
	});

	it("reads a full link's name, address and pin", () => {
		const r = readMapsUrl(
			"https://www.google.com/maps/place/Joe's+Pizza,+7+Carmine+St,+New+York,+NY+10014/@40.7305,-74.0021,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d40.730599!4d-74.002164"
		);
		expect(r).toEqual({ name: "Joe's Pizza", address: "7 Carmine St, New York, NY 10014", at: { lat: 40.730599, lng: -74.002164 } });
		expect(parseShared("https://www.google.com/maps/place/Katz's+Delicatessen/@40.72,-73.98,17z").name).toBe("Katz's Delicatessen");
		expect(readMapsUrl("https://maps.google.com/?q=Prince+Tea+House,+Forest+Hills").name).toBe("Prince Tea House");
	});

	it("knows a short link says nothing by itself", () => {
		expect(parseShared("https://maps.app.goo.gl/AbC123")).toEqual({ url: "https://maps.app.goo.gl/AbC123", name: "", address: "", at: null });
		expect(isMapsLink("https://maps.app.goo.gl/AbC123")).toBe(true);
		expect(isMapsLink("https://example.com/maps")).toBe(false);
	});

	it("reads the page a short link leads to", () => {
		expect(readMapsPage('<meta content="Joe&#39;s Pizza · 7 Carmine St, New York, NY 10014" property="og:title">').name).toBe("Joe's Pizza");
		expect(readMapsPage('x "https://www.google.com/maps/place/Katz\'s+Delicatessen/@40.72,-73.98,17z" y').name).toBe("Katz's Delicatessen");
		expect(readMapsPage("<title>Google Maps</title>").name).toBe("");
	});

	it("puts the found place most like the shared one first", () => {
		const found = [place("Joe's Pizza", "1435 Broadway"), place("Joe's Pizza", "7 Carmine St"), place("Pizza Joe", "7 Carmine St")];
		expect(rankFound(found, { name: "Joe's Pizza", address: "7 Carmine St, New York", at: null })[0]!.street).toBe("7 Carmine St");
	});

	it("finds the place in the page however Google hides it", () => {
		// Inside a script, with "/" escaped
		expect(readMapsPage('window.x="https:\\/\\/www.google.com\\/maps\\/place\\/Joe\'s+Pizza\\/@40.73,-74.0,17z"').name).toBe("Joe's Pizza");
		// A consent page's continue address, percent-encoded
		expect(readMapsPage('<input type="hidden" name="continue" value="https%3A%2F%2Fwww.google.com%2Fmaps%2Fplace%2FKatz%27s%2BDelicatessen%2F%4040.72%2C-73.98%2C17z">').name).toBe("Katz's Delicatessen");
		// Entities in the title, "·" as a number
		const p = readMapsPage('<meta property="og:title" content="Joe&#39;s Pizza &#183; 7 Carmine St, New York, NY 10014">');
		expect(p).toEqual({ name: "Joe's Pizza", address: "7 Carmine St, New York, NY 10014", at: null });
		// The page title, and the preview map's centre
		const t = readMapsPage('<title>Prince Tea House - Google Maps</title><meta content="https://maps.google.com/maps/api/staticmap?center=40.7222%2C-73.8439&amp;zoom=15" property="og:image">');
		expect(t).toEqual({ name: "Prince Tea House", address: "", at: { lat: 40.7222, lng: -73.8439 } });
		expect(readMapsPage("<title>Before you continue to Google Maps</title>").name).toBe("");
		expect(describePage(200, "<title>Google Maps</title>")).toBe('Google answered 200 with 0 KB titled "Google Maps".');
	});
});
