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

/** HTML text with its character references made plain ("Joe&#39;s" → "Joe's"). */
function unescapeHtml(s: string): string {
	return s
		.replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");
}

/** The page's text with the ways scripts and links hide "/" and ":" undone, so a place link can be found in it. */
function unhidden(html: string): string {
	return html
		.replace(/\\\//g, "/")
		.replace(/\\u0026/gi, "&")
		.replace(/\\u003d/gi, "=")
		.replace(/%3A/gi, ":")
		.replace(/%2F/gi, "/")
		.replace(/%2B/gi, "+")
		.replace(/%40/g, "@")
		.replace(/%2C/gi, ",");
}

function metaContent(html: string, names: string[]): string {
	for (const n of names) {
		const esc = n.replace(/[.:]/g, (c) => `\\${c}`);
		const a = html.match(new RegExp(`<meta[^>]+(?:property|itemprop|name)=["']${esc}["'][^>]*content=["']([^"']+)["']`, "i"));
		const b = html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|itemprop|name)=["']${esc}["']`, "i"));
		const v = a?.[1] ?? b?.[1];
		if (v) return unescapeHtml(v).trim();
	}
	return "";
}

/**
 * What the page a short link leads to says: the full place link Google puts in it (also inside
 * scripts, or a consent page's "continue" address), else its title ("Name · Address" in og:title,
 * or "Name - Google Maps"), and where it is (the place link's pin, or the preview map's centre).
 */
export function readMapsPage(html: string): { name: string; address: string; at: LatLng | null } {
	const text = unhidden(html);
	let at: LatLng | null = null;
	for (const m of text.matchAll(/https:\/\/(?:www\.)?google\.[a-z.]+\/maps\/place\/[^"\s<>\\]+/gi)) {
		const r = readMapsUrl(unescapeHtml(m[0]));
		if (r.name && !/^google maps$/i.test(r.name)) return r;
		at = at ?? r.at;
	}
	const centre = text.match(/[?&](?:amp;)?center=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
	if (!at && centre) at = { lat: Number(centre[1]), lng: Number(centre[2]) };
	let title = metaContent(html, ["og:title", "name", "twitter:title"]);
	if (!title) title = unescapeHtml(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "").trim();
	title = title.replace(/\s+[-–·]\s+Google Maps$/i, "").trim();
	if (title && !/^google maps$/i.test(title) && !/^before you continue/i.test(title)) {
		const [name, ...address] = title.split(/\s+·\s+/);
		const desc = address.length ? "" : metaContent(html, ["og:description", "description"]);
		return { name: (name ?? "").trim(), address: address.join(", ").trim() || (/\d/.test(desc) ? desc : ""), at };
	}
	return { name: "", address: "", at };
}

/** A few words on what came back, for when nothing could be read from it. */
export function describePage(status: number, html: string): string {
	const title = unescapeHtml(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "").trim();
	return `Google answered ${status} with ${Math.round(html.length / 1024)} KB${title ? ` titled "${title.slice(0, 80)}"` : ", no title"}.`;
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
