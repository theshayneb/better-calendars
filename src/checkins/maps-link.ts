// Reading what Google Maps shares for a place: a link, often with the place's name and address
// (Android's share sheet: "Name\nAddress\nhttps://maps.app.goo.gl/…"). Pure, so it can be tested.
import { FsqPlace, LatLng, distanceMetres } from "./logic";

export interface SharedPlace {
	/** The Google Maps link, as shared. */
	url: string | null;
	name: string;
	address: string;
	/** Where it is, when the link says. */
	at: LatLng | null;
}

const URL_RE = /https?:\/\/[^\s<>"]+/i;

/** Whether `url` is a Google Maps link (full or short). */
export function isMapsLink(url: string): boolean {
	return /^https?:\/\/(?:(?:www\.|maps\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(url);
}

/** A short link (maps.app.goo.gl/…, goo.gl/maps/…), which has to be followed to learn anything. */
export function isShortLink(url: string): boolean {
	return /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(url);
}

function plusDecode(s: string): string {
	try {
		return decodeURIComponent(s.replace(/\+/g, " ")).trim();
	} catch {
		return s.replace(/\+/g, " ").trim();
	}
}

/** The name, address and coordinates a full Google Maps link holds. */
export function readMapsUrl(url: string): { name: string; address: string; at: LatLng | null } {
	let name = "";
	let address = "";
	const place = url.match(/\/maps\/place\/([^/@?]+)/);
	if (place) {
		const parts = plusDecode(place[1]!).split(",").map((p) => p.trim());
		name = parts[0] ?? "";
		address = parts.slice(1).join(", ");
	}
	let at: LatLng | null = null;
	// The place's own pin (!3d lat !4d lng) beats where the map was centred (@lat,lng).
	const pin = url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
	const centre = url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
	const ll = pin ?? centre;
	if (ll) at = { lat: Number(ll[1]), lng: Number(ll[2]) };
	if (!name) {
		const q = url.match(/[?&](?:q|query)=([^&]+)/);
		if (q) {
			const text = plusDecode(q[1]!);
			const coords = text.match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);
			if (coords) at = at ?? { lat: Number(coords[1]), lng: Number(coords[2]) };
			else {
				const parts = text.split(",").map((p) => p.trim());
				name = parts[0] ?? "";
				address = parts.slice(1).join(", ");
			}
		}
	}
	return { name, address, at };
}

/** What was pasted: a link alone, or Google Maps' shared text with the name and address. */
export function parseShared(text: string): SharedPlace {
	const url = text.match(URL_RE)?.[0]?.replace(/[).,]+$/, "") ?? null;
	const rest = text
		.replace(URL_RE, "\n")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	const fromUrl = url && !isShortLink(url) ? readMapsUrl(url) : { name: "", address: "", at: null };
	return {
		url,
		name: rest[0] ?? fromUrl.name,
		address: rest.slice(1).join(", ") || fromUrl.address,
		at: fromUrl.at,
	};
}

/**
 * What the page a short link leads to says: its address (Google puts the full link in the page)
 * and its title ("Name · Address" in og:title).
 */
export function readMapsPage(html: string): { name: string; address: string; at: LatLng | null } {
	const full = html.match(/https:\/\/www\.google\.[a-z.]+\/maps\/place\/[^"\s<>\\]+/i)?.[0];
	if (full) {
		const r = readMapsUrl(full);
		if (r.name) return r;
	}
	const title = html.match(/<meta[^>]+(?:property|itemprop)="(?:og:title|name)"[^>]+content="([^"]+)"/i)?.[1]
		?? html.match(/<meta[^>]+content="([^"]+)"[^>]+(?:property|itemprop)="(?:og:title|name)"/i)?.[1];
	if (title) {
		const text = title.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
		const [name, ...address] = text.split(" · ");
		if (name && !/^google maps$/i.test(name.trim())) {
			return { name: name.trim(), address: address.join(", ").trim(), at: null };
		}
	}
	return { name: "", address: "", at: null };
}

function plain(s: string): string {
	return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Search results with the one most like the shared place first (same name, street number, spot). */
export function rankFound(places: FsqPlace[], shared: Pick<SharedPlace, "name" | "address" | "at">): FsqPlace[] {
	const name = plain(shared.name);
	const number = shared.address.match(/^\s*([\d-]+)\s/)?.[1];
	const score = (p: FsqPlace) => {
		let s = 0;
		const n = plain(p.name);
		if (name && n === name) s += 3;
		else if (name && (n.includes(name) || name.includes(n))) s += 1;
		if (number && p.street.trim().startsWith(`${number} `)) s += 2;
		if (shared.at && distanceMetres(shared.at, p) < 150) s += 2;
		return s;
	};
	return places
		.map((p, i) => ({ p, i, s: score(p) }))
		.sort((a, b) => b.s - a.s || a.i - b.i)
		.map((x) => x.p);
}
