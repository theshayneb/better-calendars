# Better Calendars: notes for Claude Code

An Obsidian plugin (id `better-calendars`), installed by the owner through BRAT. Keep the plugin id: changing it orphans the installed plugin and its `data.json`.

## Workflow

- Push finished, checked work straight to `main`.
- Every change that ships gets a new version and a GitHub release (BRAT installs from releases):
  1. Bump the version in `manifest.json`, `package.json` and `package-lock.json` (top-level `version` and `packages[""].version`), and add it to the top of `versions.json` mapped to `minAppVersion`.
  2. Add a `## [x.y.z] - YYYY-MM-DD` entry at the top of `CHANGELOG.md`; the release workflow uses it as the release notes and fails without it.
  3. Commit and push to `main`, then push the tag `x.y.z` (no `v` prefix), or, where tag pushes are blocked, run the "Release Plugin" workflow on `main` with `version: x.y.z`.
  4. Tell the owner the version number. They use the GitHub web interface, not git.
- Never reuse a version number.

## Screen tests

`tests/review-screen.test.ts` draws the history review in jsdom (`tests/dom.ts` adds Obsidian's DOM helpers, `tests/obsidian-mock.ts` a fake Modal) and checks what's visible. Add a case there when changing a screen: a misplaced block (1.2.3, 1.2.4) compiled fine but only these tests caught it.

## Checks before pushing

```
npm run lint   # eslint + tsc
npm test
npm run build
```

## Things to know

- Event notes are recognized by `event_id` in their frontmatter: the ICS UID for one-off events, `UID::YYYY-MM-DD` (original slot) for occurrences of recurring events.
- The event's date lives in the owner's own property (`settings.eventDateProperty`, default `Date`); 1.0.0 notes may still have `event_date`, which is read as a fallback and removed when the event moves.
- `{{end_date}}` is inclusive (all-day DTEND is exclusive); `settings.eventEndDateProperty` (default `End_Date`) is updated on reschedule but never added.
- New notes are created through `createNote` in `src/util/templater.ts`: it runs one note at a time (Templater shares one `tp` state), marks the path as pending for Templater (so its on-create trigger skips it; re-added after the run for 2 s, since Templater clears it), waits for the metadata cache, then runs `overwrite_file_commands`, so `tp.frontmatter` works.
- Event templates may just list empty properties (`Date:`, `People:` ...); `fillEmptyProperties` fills them by name (`propertyValues` in the importer). The owner's template works this way.
- With `includeTimes`, Date/End_Date of timed events are `YYYY-MM-DDTHH:mm`; `movedValue` updates them (date or time change) keeping their shape.
- Daily note settings fall back to Periodic Notes (daily enabled), then the core Daily notes plugin.
- Attendees: parsed with their PARTSTAT (rooms/resources skipped), filtered and matched to person notes (email property, then name, then alias) in `src/util/attendees.ts`. Since 1.5.4 a note anywhere in the vault matches by `Email` (`emailsIn`), names/aliases only in the People folder (`inFolder`); People-folder notes win.
- `People` sync: `syncPeople` (attendees.ts) with `settings.peopleAdded[eventId]` = entries the plugin added (still wanted); only those are removed, and they are never re-added. Notes from before 1.0.11 get their current guest entries as the starting record.
- Title changes: `settings.noteNames[eventId]` = {name the plugin gave the file, title it was made from}; `followTitle` swaps old title for new in the file name only if the file still has that name. Pre-1.0.12 notes get their current name/title as the starting record (no rename on first sight).
- Check-ins (`src/checkins/`): Places API search (`places-api.foursquare.com`, header `X-Places-Api-Version: 2025-06-17`, API key as Bearer), Swarm via v2 (`api.foursquare.com/v2`, OAuth code flow with redirect `obsidian://better-calendars-swarm`, token as Bearer). Pure logic in `logic.ts`; notes written in `place-notes.ts` (match by `fsq`, else same name within 150 m; only fill empty properties; `Visits` append-only). The owner's place notes use `Geolink`, `Link` as a list, tags `place` + `food`, and `Projects`/`Rating` they fill themselves.
- Swarm posts that fail transiently go to `settings.swarmQueue` and are retried only by the device that queued them (`deviceId` in local storage). Swarm ids posted from Obsidian go to `swarmPostedIds` (for the history review in 1.2.0).
- Swarm history review (`review-modal.ts`, `history.ts`, `history-logic.ts`): history cached per device in `<plugin dir>/swarm-history.json` (not synced settings); synced progress is `settings.swarmReviewed` (ids, saved every 10 reviews and on close). Queue = history minus reviewed minus `swarmPostedIds`, newest first. Background pull only on the import device and only once its cache exists. `recordVisit` skips a visit whose date+time is already in `Visits`, and remembers notes it just created (`justCreated`) because the metadata cache lags.
- Review buttons: Later (session-only `pwLater`, not saved), Skip place (`settings.swarmSkippedPlaces`, venue ids: every visit to that place is excluded, new ones too; `swarmSkipped` holds old per-check-in skips, migrated to places when the review loads), Save and next (`swarmReviewed`). "Bring skipped back" clears both. The queue excludes reviewed + skipped + skipped places + posted-from-Obsidian.
- Rating chips come from `settings.ratingOptions` (owner's list: 💣, ⭐⭐, ⭐⭐⭐, ⭐⭐⭐⭐, 🩷), not from the vault.
- `getDailyNote` falls back to a note with the date's name anywhere (daily folder first) via a name index cleared on vault create/delete/rename; the owner's older daily notes aren't all at the configured path.
- `fsq` may be a list: Swarm's old venue ids and Places API ids differ for some places. Matching: id, else same name within 150 m (any id), else the only blank same-name note.
- Chains share names: a same-name note without coordinates or fsq is only adopted when its Address matches (`sameAddress`). `recentWrites` in place-notes.ts overlays what was just written (fsq, Geolink, Address) so a just-adopted note doesn't look blank while the metadata cache catches up.
- Rating: `ratingField` (tag-picker.ts) shows `settings.ratingOptions` (plus the note's own rating if it isn't one of them); `recordVisit` writes `rating` only when non-empty (numbers as numbers). Review screen: `NoteSearchModal` picks a target note (`pwPicked`, keyed by check-in id), passed as `target` to `recordVisit`, which then adds the place's id to its `fsq`.
- `ask()` resolves null when closed with X; callers treat that as cancel and write nothing.
- The tag chips and Projects field are one component, `TagPicker` (`tag-picker.ts`), used by both the check-in and the review screens. Category tags are looked up by id, then by category name.
- The owner's check-in tags include `nyc` (they tag everything local to NYC); `nycTagAdded` makes the one-time addition stick if they remove it.
- The `event_id` property is hidden with the body class `bc-hide-event-id` (setting `hideEventId`).
- `settings.imported` remembers which events already got a note, so deleted notes aren't recreated.
- Don't give subclasses of Obsidian classes members that may clash with internals; use a `pw` prefix.
- Multi-device sync (1.4.0): the desktop is the hub. Background work (imports, renames/reschedules, People sync, daily notes ahead, Swarm pulls) runs only where "Run background tasks on this device" is on (`backgroundOnThisDevice`, local storage `better-calendars-background`; default on for `Platform.isDesktopApp`, off on mobile; old `better-calendars-import-here` = "off" keeps it off), and only once `SyncSettle.settled()` (src/sync/settle.ts: 3 min after start or a resume after 5+ min away, 60 s without vault changes, core Sync not `syncing`). Mark the plugin's own vault writes with `markOwnWrite(path)` so they don't count as sync activity. Manual actions (Import now, clicking an event or a day) work on every device.
- data.json is never saved blindly: `saveSettings` and `onExternalSettingsChange` both run `syncSettings` (re-read, `syncStep` in src/sync/merge.ts, write only if the merge changed the disk copy). Edits are found by diffing memory against `baseline` (last synced copy) and stamped in `_sync`; per plain key and per collection entry (`COLLECTIONS`) the newest edit wins, removals are tombstones (`_sync.gone`, 180 days), `UNIONS` merge as unions, ties go to the disk copy. Mutate settings in place (the object is shared); a new collection-like setting must be added to `COLLECTIONS`/`UNIONS`. Tests: tests/sync.test.ts simulates devices. A save costs a full read-merge-write (slow on phones with a big Swarm history), so the settings tab saves through `pwSaveSoon` (800 ms after the last change; flushed on `hide()` and when the app goes to the background), and `syncSettings` joins a run that hasn't started yet. Don't save on every keystroke (1.4.0 froze mobile that way). `onExternalSettingsChange` is debounced (2 s), skips work when neither disk nor memory changed, has a safety valve (5+ answering writes a minute → quiet 10 min), file calls time out after 30 s, and it never redraws the open settings tab (`pwChangedElsewhere` shows a note instead): redrawing on every external change froze Android (1.4.2). Never cap a `UNIONS` list: devices trimming differently rewrote each other forever. The settings page draws in sections (`pwSection`): an error shows in that section and goes to `recordProblem`; the "Show diagnostics" command (src/ui/diagnostics.ts) lists versions, settings sizes and recorded problems, since phones have no console.
- Per-device state never goes in data.json: last check-in location (`lastLocation()`, local storage), last background run, device id. The Swarm history cache is in IndexedDB (src/util/idb.ts, one db per vault); the old plugin-folder file is moved over and deleted.
- Bases "Calendar" view (1.5.0, needs Obsidian 1.10, so minAppVersion is 1.10.0): pure logic in `src/bases/calendar-logic.ts` (`itemsFor`: classify first, event = has `event_id` > place tag > outfit tag > other; then drop kinds turned off), view in `src/bases/calendar-view.ts`. Outfits' `Dates` are links to daily notes, parsed with the daily note format. Month, selected day and hidden kinds are memory-only: never `config.set` (it rewrites the synced .base file). Tests: tests/bases-calendar.test.ts, tests/bases-calendar-screen.test.ts.
- Event note paths (1.5.4): `eventNotePath` (template.ts) renders the folder and the file name pattern; "/" in the file name makes subfolders (`{{date:YYYY}}/{{title}}`), folder parts without variables are kept as typed. On reschedule, `pwFollowFolder` moves a note to its new date's folder only if it's still in the folder computed for the old date.
- "Link guest emails in People to person notes" (1.5.5, command + settings button): `findEmailLinks` (importer) proposes, `LinkPeopleModal` (src/ui/link-people-modal.ts) shows every change with a checkbox, `applyEmailLinks` makes only the ticked ones (`linkEmailEntries` with `approved`) and moves `peopleAdded` along. The owner asked to approve such bulk fixes before they happen.
- "Move event notes into their folders" (1.5.6, command + settings button under File name): `findFolderMoves` proposes event notes that sit in the plain event folder (calendar's folder pattern with no file-name subfolders) but whose folder under the current settings differs; notes elsewhere are never proposed. `MoveNotesModal` reviews with checkboxes; `applyFolderMoves` moves the ticked ones. Patterns only apply when a note is created, so this is how existing notes follow a pattern change.
