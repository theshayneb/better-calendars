import { Attendee } from "../types";

/** Which guests go into event notes, by their reply to the invite. */
export type AttendeeFilter = "accepted" | "accepted-maybe" | "not-declined" | "all";
/** How an unlinked guest is written: display name (email when there is none), or email. */
export type AttendeeFormat = "name" | "email";

/** A guest as written into a note. */
export interface AttendeeText {
	/** Plain text: the person note's name, the display name or the email. */
	text: string;
	/** "[[Note]]" when linked, otherwise the same as `text`. */
	link: string;
}

/** A person note that guests can be matched to. */
export interface PersonNote {
	/** What goes between [[ ]] to link to it. */
	linktext: string;
	basename: string;
	aliases: string[];
	emails: string[];
	/**
	 * In the People folder. Notes elsewhere are matched by email only, so a
	 * stray note that happens to share a guest's name isn't linked.
	 */
	inFolder?: boolean;
}

const EMAIL = /[^\s<>()"'[\],;:]+@[^\s<>()"'[\],;:]+\.[^\s<>()"'[\],;:]+/g;

/**
 * The email addresses in a note's frontmatter: every property named Email,
 * E-mail, Emails (any capitalization), one value or a list, written plainly,
 * as "Name <a@b.com>", or as a mailto: link.
 */
export function emailsIn(frontmatter: Record<string, unknown>): string[] {
	const out: string[] = [];
	const add = (v: unknown) => {
		if (Array.isArray(v)) v.forEach(add);
		else if (typeof v === "string") out.push(...emailsInText(v));
	};
	for (const [key, value] of Object.entries(frontmatter)) {
		if (/^e-?mails?$/i.test(key.trim())) add(value);
	}
	return [...new Set(out)];
}

/** The email addresses in a piece of text, lowercased. */
export function emailsInText(text: string): string[] {
	return Array.from(text.matchAll(EMAIL), (m) => m[0].toLowerCase());
}

export interface PeopleIndex {
	byEmail: Map<string, PersonNote>;
	byName: Map<string, PersonNote>;
	byAlias: Map<string, PersonNote>;
}

export function buildPeopleIndex(notes: PersonNote[]): PeopleIndex {
	const index: PeopleIndex = { byEmail: new Map(), byName: new Map(), byAlias: new Map() };
	const add = (map: Map<string, PersonNote>, key: string, note: PersonNote) => {
		const k = key.trim().toLowerCase();
		if (k && !map.has(k)) map.set(k, note);
	};
	// People-folder notes first, so they win when an email is in two notes.
	const ordered = [...notes.filter((n) => n.inFolder !== false), ...notes.filter((n) => n.inFolder === false)];
	for (const note of ordered) {
		for (const e of note.emails) add(index.byEmail, e, note);
		if (note.inFolder === false) continue;
		add(index.byName, note.basename, note);
		for (const a of note.aliases) add(index.byAlias, a, note);
	}
	return index;
}

export function findPerson(a: Attendee, index: PeopleIndex): PersonNote | null {
	const email = a.email.replace(/^mailto:/i, "").trim().toLowerCase();
	const name = a.name.trim().toLowerCase();
	return (
		(email && index.byEmail.get(email)) ||
		(name && (index.byName.get(name) ?? index.byAlias.get(name))) ||
		(email && index.byAlias.get(email)) ||
		null
	);
}

export interface AttendeeOptions {
	filter: AttendeeFilter;
	format: AttendeeFormat;
	/** Comma- or line-separated names/emails to leave out (e.g. yourself). */
	exclude: string;
	/** Link guests without a person note as [[Name]] instead of plain text. */
	linkUnmatched: boolean;
}

export function selectAttendees(
	list: Attendee[],
	opts: AttendeeOptions,
	people: PeopleIndex | null
): AttendeeText[] {
	const excluded = new Set(
		opts.exclude
			.split(/[,\n]/)
			.map((s) => s.trim().toLowerCase())
			.filter(Boolean)
	);
	const out: AttendeeText[] = [];
	for (const a of list) {
		if (!passes(a, opts.filter)) continue;
		if (
			(a.email && excluded.has(a.email.toLowerCase())) ||
			(a.name && excluded.has(a.name.toLowerCase()))
		) {
			continue;
		}
		const person = people ? findPerson(a, people) : null;
		let entry: AttendeeText;
		if (person) {
			entry = { text: person.basename, link: `[[${person.linktext}]]` };
		} else {
			const text = opts.format === "email" ? a.email || a.name : a.name || a.email;
			if (!text) continue;
			entry = { text, link: opts.linkUnmatched ? `[[${text}]]` : text };
		}
		if (!out.some((o) => o.link === entry.link)) out.push(entry);
	}
	return out;
}

function passes(a: Attendee, filter: AttendeeFilter): boolean {
	switch (filter) {
		case "accepted":
			return a.status === "accepted";
		case "accepted-maybe":
			return a.status === "accepted" || a.status === "tentative";
		case "not-declined":
			return a.status !== "declined";
		default:
			return true;
	}
}

/** Compare links loosely: "[[People/Ann Lee|Ann]]" and "[[Ann Lee]]" are the same person. */
export function personKey(value: string): string {
	let v = value.trim();
	const link = /^\[\[([^\]]+)\]\]$/.exec(v);
	if (link?.[1]) {
		v = link[1].split("|")[0] ?? "";
		v = v.slice(v.lastIndexOf("/") + 1).replace(/\.md$/i, "");
	}
	return v.trim().toLowerCase();
}

export interface PeopleSync {
	/** The new property value. */
	list: string[];
	/** Guests the plugin has added and that are still wanted (kept even if you removed them, so they aren't added again). */
	added: string[];
	changed: boolean;
}

/**
 * Bring a People list up to date with the calendar:
 * - add wanted guests the plugin hasn't added before;
 * - remove guests the plugin added that are no longer wanted (declined,
 *   taken off the invite).
 * Entries the plugin didn't add are never removed, and a guest you removed
 * by hand is not added again.
 */
export function syncPeople(current: string[], wanted: string[], added: string[]): PeopleSync {
	const wantedKeys = new Set(wanted.map(personKey));
	const addedKeys = new Set(added.map(personKey));
	const list = current.filter((v) => {
		const k = personKey(v);
		return wantedKeys.has(k) || !addedKeys.has(k);
	});
	const present = new Set(list.map(personKey));
	const toAdd = wanted.filter((v) => {
		const k = personKey(v);
		return !present.has(k) && !addedKeys.has(k);
	});
	list.push(...toAdd);
	return {
		list,
		added: [...added.filter((v) => wantedKeys.has(personKey(v))), ...toAdd],
		changed: list.length !== current.length || toAdd.length > 0,
	};
}

/**
 * Replace People entries that are a guest's email ("bob@x.com",
 * "[[bob@x.com]]", "Bob <bob@x.com>") with a link to the person note that
 * has that email. Other entries are kept as they are; an entry whose person
 * is already linked in the list is dropped instead of duplicated.
 * `replaced` maps each old entry to its link.
 */
export function linkEmailEntries(
	list: string[],
	people: PeopleIndex,
	/** Only make these changes (old entry → link); all when left out. */
	approved?: Map<string, string>
): { list: string[]; replaced: Map<string, string> } {
	const replaced = new Map<string, string>();
	const linkFor = (entry: string) => {
		const emails = emailsInText(entry);
		const person = emails.length === 1 ? people.byEmail.get(emails[0] ?? "") : undefined;
		const link = person ? `[[${person.linktext}]]` : null;
		if (link && approved && approved.get(entry) !== link) return null;
		return link;
	};
	// Entries that stay as they are, so a new link doesn't duplicate one.
	const kept = new Set(list.filter((e) => linkFor(e) === null).map(personKey));
	const out: string[] = [];
	const added = new Set<string>();
	for (const entry of list) {
		const link = linkFor(entry);
		if (link === null) {
			out.push(entry);
			continue;
		}
		replaced.set(entry, link);
		const key = personKey(link);
		if (kept.has(key) || added.has(key)) continue;
		added.add(key);
		out.push(link);
	}
	return { list: out, replaced };
}
