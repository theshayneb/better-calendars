# Changelog

## [1.8.4] - 2026-12-31

- Save a place from Google Maps: a short link on its own (maps.app.goo.gl/…) is read more ways: the address it leads to, the place link hidden in Google's page (also behind a consent page), the page's title, and, asked again as a desktop browser, the page Google sends computers. When only the spot can be read, it lists the places at that spot to pick from.
- When it still can't tell which place it is, it says what Google sent back (also in "Show diagnostics"), so it can be fixed.

## [1.8.3] - 2026-12-31

- New command "Save a place from a Google Maps link". In Google Maps, tap Share on a place and copy it (or copy its link), then run the command: what you copied is already in the box. It finds the place, best match first, and makes its place note the same way a check-in does (address, Geolink, the Google Maps link you shared in Link), with your tags and rating, but no visit. If you already have a note for it, it fills in what that note is missing. The new note opens when it's saved.
- For Android automations: `obsidian://better-calendars-save-place?text=…` opens the same thing with the shared text filled in.

## [1.8.2] - 2026-12-29

- Settings: the same layout as the other plugins. Settings that belong to one part, such as its property names and word lists, are now under **More** in that part (Event notes, Journal, Check-ins and Steps) instead of under Advanced. **Advanced** keeps what's for the whole plugin: the daily note folder, format and template, and Maintenance. Nothing you've set changes.
- "Expand all" and "Collapse all" buttons at the top of the settings.

## [1.8.1] - 2026-12-29

- Settings: what's inside a heading now lines up under the heading's text, one step further in per level. Before, headings sat further in than their own settings. Closed headings are closer together, and group headings are a size smaller than section headings.

## [1.8.0] - 2026-12-29

- Settings: a shorter page. The settings you use most are in view, and the rest are in closed groups under **Advanced**. Every setting is still there, and nothing you've set changes.
  - **This device** comes first, with "Run background tasks on this device".
  - **Accounts** has the sign-ins for Google Health, Swarm and Place search. Each heading says whether it's connected; open it for the keys and sign-in steps.
  - **Advanced** has Property names, Word lists (feelings, tags, ratings, tag per category), Fine-tuning (including the daily note folder, format and template) and Maintenance (one-time jobs).
  - "Create daily notes ahead" is now under Calendar view.
- Every heading folds, and each device remembers which ones you've folded.
- Clearer names, such as "Folder for event notes" instead of "Folder".

## [1.7.2] - 2026-12-28

- The evening check-in asks one of your 1–5 questions a day, picked at random. They take turns: each comes up once before any comes back, and never two days running. "Ask me a different one" swaps it until you've answered.
- The question goes in **Daily_Question** and your 1–5 answer in **Rating**, so Insights Dashboard can show the ratings for each question: Track Rating, Compare with Daily_Question. Both property names are in the settings (Journal → Questions), where questions are now just their wording. Notes that already have Present or Self_Care keep them.

## [1.7.1] - 2026-12-28

- Typing "[[" in the check-ins' text boxes lists your notes that match what you type, as in the editor; pick one to put the link in. Works in the evening check-in's answer and One good thing, the quick mood check's line, and the check-in note (Swarm gets the words without the brackets).
- The Swarm review has a button at the bottom right that ends it: "Next" when it's part of Media Manager's daily check-in, so you move on rather than closing the box with ×; "Done" on its own. Beside it, how many check-ins are left.

## [1.7.0] - 2026-12-28

- Journal check-ins, so your daily notes get your thoughts without you having to remember to write them:
  - **Evening check-in** (command "Evening check-in"; Media Manager's daily check-in can end with it). Three short steps: how the day felt (tap feeling words, and your Mood for the day), one question about your day (a place you went or an event, with your events, places and steps shown; "Ask me something else" for another), and one good thing plus your 1–5 questions. Saved all at once at the end; Later saves nothing.
  - **Quick mood check** during the day: a small card in the corner on a computer (a sheet at the bottom on a phone) that doesn't block typing. Tap a word or two and Save. Every 3 hours between 9 am and 9 pm, at most 3 a day, only while you're using that device. Also the smiley in the ribbon and the command "Quick mood check".
  - Missed the evening check-in? The next morning, the first time you use Obsidian, it asks about yesterday (once).
- Where it goes in the daily note: feeling words in **Feelings** (a list), your **Mood** only when it's empty or you pick one, each 1–5 answer in its own property (Present, Self_Care to start), entries like "04:42pm: …" in **Notes** (so your Journaling callout shows them), and the tag **good_thing** with one good thing.
- Settings, under Journal: the property names, the feeling words (good, in between, hard), the quick check words, your Mood choices (best first, for the suggestion; "Fill in from my notes" gets them from your notes), how often the quick check comes, and the questions. Changing them never changes notes you already have.

## [1.6.3] - 2026-12-26

- Bases Calendar view: taller day boxes (about half again as tall, on phones too), so the whole month is longer and each day shows up to 5 items before "+N more".

## [1.6.2] - 2026-12-23

- Settings: every section heading (Calendars, Event notes, Daily notes, Calendar view, Check-ins, Steps, and the Place search, Swarm, Place notes subsections) can be folded with a click or Enter. The "Tag per category" list is its own folded section and starts folded. What you fold is remembered on each device, not synced.

## [1.6.1] - 2026-12-23

- The Swarm history review is laid out like Media Manager's check-in pop-ups: one line saying which check-in it is and when, the place in a card with its note (Create note, or Change… for one it has), the daily note, and "As plain text, not a link" always in view, then tags and rating. Applying to every visit at a place is under "More options". The buttons are Later, Skip (skips the place) and Save.

## [1.6.0] - 2026-12-15

- Steps from Google Health: each day's step total from the Google Health API (Fitbit and Pixel Watch, plus phone steps counted by the Fitbit app) goes into the Steps property of that day's daily note.
  - At 11:59 pm, on the device with "Run background tasks on this device" on, while Obsidian is open. Later background runs correct the past week if more steps synced afterwards, and fill in days that were missed.
  - Only into daily notes that exist, and never over a number you typed: only an empty Steps, or one still holding the number the plugin wrote, is filled in or updated.
  - Set up in the settings under Steps: your Google Cloud OAuth client ID and secret, Sign in, then paste the address Google sends you to. If the sign-in stops working, the settings say so.
  - New command "Fill in steps from Google Health" (also a button in the settings): today and the past 7 days, right away, on any device.

## [1.5.6] - 2026-12-15

- New command "Move event notes into their folders" (also a "Review" button in the settings, under File name). The folder and file name settings are only used when a note is created, so notes made before you switched to year folders stayed where they were. This lists the event notes still in the plain event folder, each with the folder it would get now (such as `Calendar/2027`), with a checkbox for each. Only the ticked notes move. Notes you've put somewhere else yourself aren't listed.
- The File name setting now says that a calendar with its own file name uses that instead.

## [1.5.5] - 2026-12-14

- New command "Link guest emails in People to person notes" (also a "Review" button in the settings, under People folder). It finds People entries in all your notes that are a guest's email matching a person note's Email property, wherever the person note is, and shows them all for review: each note, each email, and the link it would become, with a checkbox for each. Only the changes you leave ticked are made. This fixes older notes whose guests weren't linked because the person notes were outside the People folder.

## [1.5.4] - 2026-12-14

- Year folders for event notes: a "/" in the file name makes folders, and variables work in the folder setting. For example, the file name `{{date:YYYY}}/{{title}} ({{date}})` puts each note in a folder for its event's year. When an event moves to another year, its note moves to that year's folder, unless you've moved the note yourself.
- Guests are linked to your person notes by their Email property wherever those notes are, not only in the People folder. (Name and alias matching still uses the People folder only.) Emails are read however they're written: one or a list, "Name <a@b.com>", or a mailto: link. Event notes that got a plain email before are updated to the link on the next import.

## [1.5.3] - 2026-12-14

- "Days ahead" now goes up to 3650 days (about 10 years); the limit was 90. Typing a bigger number used to keep only the digits typed before it went over (180 became 18). Now a number that's too big becomes the maximum when you leave the box, and the box shows what was saved.
- Repeating events are no longer cut off after 500 occurrences, so a daily event gets a note for every day of a long range.

## [1.5.2] - 2026-12-06

- Calendar view for Bases: outfits are listed at the bottom of each day again. All-day events and visits still come first, then timed entries.

## [1.5.1] - 2026-12-06

- Calendar view for Bases: all-day entries (all-day events, and visits and outfits without a time) are now listed first on each day, before the timed ones.

## [1.5.0] - 2026-12-06

- New "Calendar" view for Bases. In a Base, add a view and choose Calendar to see a month of:
  - events, on their Date (through End_Date for events that last several days);
  - places (tag `place`), once for each line in their Visits list, with the time and note of the visit;
  - outfits (tag `outfit`), on each daily note linked in their Dates list;
  - other notes with a Date property, if you turn them on; they're labelled by their folder or first tag.
- Each kind has its own icon and color. Tap a day to list what's on it, and tap an entry to open the note. The chips at the top hide or show a kind. The Base's filters decide which notes are included.
- The view's settings (in the Base's view options) let you turn each kind on or off and change the tag or property names.
- Needs Obsidian 1.10 or newer, with the Bases core plugin on.

## [1.4.3] - 2026-11-27

- The settings page opens even if part of it fails: that part shows the error instead, and the rest is drawn. Before, an error anywhere (for example a remembered category tag saved without a name) kept the whole page from opening, with no message on a phone.
- Category tags without a name and "tags that add another tag" stored as plain text no longer break the page.
- New command "Show diagnostics": the plugin and Obsidian versions, whether the settings page was drawn, the size of each settings list, and any errors from this plugin this session, with a Copy button. It contains no keys, tokens or note text.

## [1.4.2] - 2026-11-27

- Fixed Obsidian freezing on phones when opening Better Calendars' settings:
  - The settings page is no longer redrawn every time the settings file changes on disk. When settings arrive from another device while it's open, it says so at the top; reopen it to see them.
  - Changes to the settings file that come in bursts are handled once, a couple of seconds after the last one, and skipped entirely when nothing actually changed.
  - Fixed two devices rewriting the settings file back and forth for ever once 5,000 check-ins had been posted from Obsidian (the list is no longer trimmed).
  - Safety valve: if the settings file keeps changing and this device keeps answering, it stops answering for 10 minutes instead of keeping the app busy.
  - A settings file read or write that never finishes (it happens on phones) is given up on after 30 seconds, so later saves aren't held up.
- Changing "Create daily notes ahead" no longer creates daily notes on a phone or tablet where background tasks are off.

## [1.4.1] - 2026-11-27

- Fixed the settings freezing Obsidian on phones and tablets. Since 1.4.0 every save re-reads and merges the settings file, and text fields saved on every keystroke, so typing queued one full merge (and one upload through Sync) per letter. Settings are now saved once you pause typing, when you close the settings, or when the app goes to the background; saves that pile up are combined into one, and the merge itself is much faster with a big Swarm history.

## [1.4.0] - 2026-11-18

Made for several devices on Obsidian Sync, where a phone or tablet that syncs every few hours or days used to overwrite the desktop's work.

- New "Run background tasks on this device" (replaces "Import on this device", stored per device): importing events, following renames and reschedules, updating People, creating daily notes ahead and pulling Swarm check-ins happen only where it's on. It's on for desktop and off for phones and tablets by default; if you had turned "Import on this device" off, it stays off. Elsewhere the calendar is for viewing and what you do by hand (clicking an event or a day, "Import now").
- Background work now waits until Obsidian Sync has caught up: a few minutes after Obsidian starts (or comes back after a while), with no file changes for a minute and Sync not busy. If Sync gets busy halfway, no new event notes are created until it settles, so two devices don't make the same note.
- Settings are merged instead of overwritten: every save re-reads the settings file and merges it, and settings arriving from another device are merged in right away. Per setting and per entry (calendars, the import records, skipped places, category tags, ...) the latest edit wins, and removals are remembered, so a device's old copy can't undo what another device did or drop what it added. Nothing is written when nothing changed.
- Clicking an event whose note was created before (on another device and not synced yet, or deleted) now asks before creating it again.
- The last check-in place and the Swarm history cache stay on each device (the cache moved from the plugin folder to the app's own storage).
- Update every device: older versions still import on every device and don't record edit times.

## [1.3.1] - 2026-11-12

- Swarm history review: "Skip" is now "Skip place": none of that place's visits are shown again, including new check-ins there from the Swarm app. Places you skipped before this update are turned into skipped places the next time you open the review. "Bring skipped back" in the settings undoes all skips.
- Rating chips are now a fixed list you set in the settings ("Rating choices"), shown in that order. The default is 💣, ⭐⭐, ⭐⭐⭐, ⭐⭐⭐⭐, 🩷. A note's existing rating that isn't one of them is still shown.

## [1.3.0] - 2026-11-11

- Rating: the check-in and history review screens have a Rating field with the ratings you already use in your notes' `Rating` property (most used first) as chips, plus "+ new". It starts on the note's current rating and is saved to the place note; leaving it empty never removes a rating.
- Swarm history review: "Link to an existing note…" / "Link to a different note…" searches all your notes (places folder first), so a visit can go to a note that's named differently. That note then gets the place's Foursquare id, so the next visit finds it by itself. "Undo" goes back to the automatic match.
- The section headers (Note name, Tags, Projects, Rating) are bigger and bold.

## [1.2.7] - 2026-11-11

- Fixed different locations of a chain (e.g. Chili's in Queens and Chili's in Reno) ending up in one place note. A note with the same name but no coordinates is now only used when its Address matches the place's street (or postcode and city), and a note the plugin has just updated is never mistaken for an empty one while Obsidian is still re-reading it.

## [1.2.6] - 2026-11-11

- New "Note name" field when checking in or reviewing a place that has no note yet: the suggested name, which you can change. Characters Windows and Obsidian don't allow (\\ / : * ? " < > | # ^ [ ]) are removed, and the field shows how the name will be saved when you type one.
- Note names are also kept from starting with a dot, ending with a dot or space, or being a name Windows reserves (CON, NUL, ...).

## [1.2.5] - 2026-11-11

- Fixed the Swarm history review: "Apply to all N visits here" (and its list of visits) only appeared after pressing "Create … from your template" since 1.2.3. It's shown again whenever a place has more than one visit to review.
- Fixed "Add the name as plain text (not a link)" showing while "Add to daily note" was unticked.

## [1.2.4] - 2026-11-11

- Swarm history review: new option under "Add to daily note": "Add the name as plain text (not a link)". Off by default; when ticked, the daily note's `Places` gets the place's name without making it a link.

## [1.2.3] - 2026-11-11

- Swarm history review: ticking "Apply to all N visits here" now lists those visits (date, time, your note) and whether each day has a daily note, and the daily note checkbox reads "Add to the daily notes of all N visits", saying how many days have no daily note yet (you're asked about those when you save).

## [1.2.2] - 2026-11-11

- Swarm history review: new "Later" button. It moves on without recording anything; the check-in comes back at the end of this session and the next time you open the review.
- "Skip" still means "don't show again", but skipped check-ins are now kept apart: Settings → Check-ins → Swarm history → "Bring skipped back" puts them in the queue again. (Check-ins skipped with 1.2.0 or 1.2.1 can't be told apart from saved ones, so they can't be brought back.)

## [1.2.1] - 2026-11-11

- Daily notes are found even when they aren't at the exact path from the daily note settings (e.g. older notes moved into year folders): Better Calendars looks for a note with that date's name, preferring the daily notes folder. This also keeps it from creating a second daily note for such days.
- Existing place notes are recognised better: a note with the same name within about 150 m is the same place, even when it already has a different Foursquare id (Swarm's old ids and the Places API's can differ). Both ids are kept in `fsq`. Place notes outside the places folder are found too, by their `Geolink` or `fsq`.
- Closing a question with X now cancels: nothing is saved (a live check-in isn't saved or posted; a past check-in stays in the review). Closing the review while "Apply to all" is saving stops after the current visit; the rest stay in the review.

## [1.2.0] - 2026-11-11

Swarm history.

- New command "Catch up on Swarm history": go through your past Swarm check-ins one at a time, newest first, and choose what to bring into the vault. Each shows the date and time (in the place's local time), the place, its address, suggested tags, your original note, and your progress ("1,204 of 6,830").
- For each check-in: "Create or link place note" (on), "Add to daily note" (on when that daily note exists; a button creates it when it doesn't), and "Apply to all N visits here" to save every visit to that place at once. When some of those days have no daily note, you're asked whether to create them.
- Skip or Save and next; close any time. Your progress syncs, so you continue where you left off on any device.
- Check-ins you make in the Swarm app join the same queue: the device with "Import on this device" pulls them on every refresh (once you've opened the review there). Check-ins you made from Obsidian never show up.
- A visit that's already in a place note (same date and time) isn't added again.
- The history itself is cached on each device (not in the synced settings), so saving your progress stays quick.

## [1.1.3] - 2026-11-11

- New link `obsidian://better-calendars-checkin` opens the check-in screen, so you can start a check-in from Tasker, a home-screen shortcut or any other app. Add `?vault=Your%20Vault` to pick a vault.

## [1.1.2] - 2026-11-11

- Added `nyc` to the tags you can choose when checking in. It's added to your tag list once; if you remove it under "Your tags", it stays removed.

## [1.1.1] - 2026-11-11

- Check-in settings are clearer: "Place search" needs a Service API Key (developer console → your project → Service API Keys), "Swarm" needs the Client ID and Client Secret. A warning shows when the Service API key field holds the Client Secret, and the check-in screen says so too.
- New "Check key" button that tries one place search.
- When Foursquare rejects the key it breaks off its answer, which Android reported as "unexpected end of stream". Better Calendars now explains that the key was rejected and what to use instead.
- Swarm check-ins are sent as a form body (Android can fail a POST without one), and a queued Swarm check-in is given up after 20 tries.

## [1.1.0] - 2026-11-11

Check-ins, Swarm/Foursquare style.

- New "Check in" command and ribbon icon. On your phone it lists the places around you (GPS), nearest first, with their category and how often you've been there; search by name on any device.
- Each check-in records a visit in the place's note (in the places folder, default `Planning & Productivity/Travel`): `tags`, `Address`, `Geolink`, `Projects`, `Link` (website and Google Maps), `Visits` and `fsq`. Existing place notes with the same name nearby are used instead of creating new ones; their values are kept and only empty properties are filled.
- Tags: `place` on every place note, a remembered tag per Foursquare category (you're asked the first time, "no tag" can be remembered too), tags that bring others along (pizza, tea and dessert also add `food`), and extra tags per place.
- `Projects` suggests values you've already used in the vault.
- The place is added to the daily note's `Places` list once per day; if today's daily note doesn't exist yet, you're asked.
- Optionally posts the check-in to Swarm (public, your note as the shout). Failed posts are queued and retried on the next refresh.
- New "Check-ins" settings: Foursquare API key, Swarm connection (client ID, secret, connect/disconnect), places folder, property names, hide `fsq`, your tags and the tag per category.

## [1.0.13] - 2026-11-11

- New command "Test location (GPS)": shows whether this device gives Better Calendars its location, ahead of the check-in feature. On Android it should ask for location permission the first time.

## [1.0.12] - 2026-10-13

- When an event is renamed in the calendar, its note's file name follows: the old title in the file name is replaced by the new one. A `Title` property that still holds the old title is updated too. Notes you renamed yourself keep their name.

## [1.0.11] - 2026-10-11

- `People` now stays up to date (setting "Keep people up to date", on by default). Guests who accept later are added, linked to their person note as usual. Guests the plugin added are removed when they decline or are taken off the invite. People you added yourself are never removed, and a guest you removed by hand isn't added again. Only notes that have the `People` property are touched.

## [1.0.10] - 2026-10-11

- `Date` and `End_Date` now include the time for timed events, e.g. `2026-10-14T15:00` (an Obsidian date & time property). All-day events still get just the date. Setting "Include times" (on by default).
- When an event's time changes, even on the same day, its note's `Date` and `End_Date` are updated.

## [1.0.9] - 2026-10-11

- Event notes: properties your template leaves empty are now filled in by name (setting "Fill empty properties", on by default). `Date`, `End_Date` and `People` (names set in the settings), plus `Title`, `Start`, `End`, `Time`, `Location`, `Link`, `Organizer`, `Calendar` and `Description`. A template with just `Date:`, `End_Date:`, `People:` no longer gives empty properties. Properties with a value or a `{{variable}}` are left as they are.
- New setting "People property" (default `People`).

## [1.0.8] - 2026-10-11

- Renamed the command "Refresh calendars and import events" to "Refresh calendars, import events and create daily notes ahead", since it also creates the daily notes set under "Create daily notes ahead". The refresh button and "Import now" setting say so too. Hotkeys assigned to the command keep working.

## [1.0.7] - 2026-10-11

- Fixed daily notes getting another day's template when several notes are created in a row (create in advance, auto-create, event import). Templater's own "trigger on new file creation" could run on the previous note while Better Calendars ran Templater on the next one; Templater shares one `tp` state, so `tp.file.title` could belong to the wrong note. New notes are now handled one at a time, and Templater's trigger stays off them for two seconds after they're done.

## [1.0.6] - 2026-10-11

- Templater now runs on new daily and event notes only after Obsidian has read the note's properties, so templates that use `tp.frontmatter` (for example a meta template that picks a layout from the `Date` property) see the note's own date instead of nothing. Templater's own "trigger on new file creation" no longer processes these notes early.

## [1.0.5] - 2026-10-11

- New template variable `{{end_date}}`: the day the event ends (`YYYY-MM-DD`, or any format like `{{end_date:D MMM}}`). For all-day events it gives the last day of the event, not the day after.
- New setting "End date property" (default `End_Date`): when an event moves, this property is updated along with the date property. It is never added to notes that don't have it.

## [1.0.4] - 2026-10-11

- The built-in event template puts the guests in a `People` property instead of `Attendees`. In your own template, any property name works: `People: {{attendees_property}}`.

## [1.0.3] - 2026-10-11

- New setting "Hide event_id property" (on by default) hides `event_id` in the properties panel. The property stays in the note.
- Attendees: event notes now list the guests who accepted the invite (setting "Attendees": accepted, accepted or maybe, everyone who didn't decline, or everyone). Meeting rooms are left out, and you can leave out people such as yourself.
- Guests are linked to your person notes: a note in the People folder (setting) whose email property, name or alias matches the guest. Guests without a note are plain text, or links if you turn on "Link guests without a note".
- New template variable `{{attendees_property}}` for a list property, e.g. `Attendees: {{attendees_property}}`. The built-in template now uses it.

## [1.0.2] - 2026-10-11

- "Import now" explains why no notes were created: it now says when events were skipped because their notes were deleted earlier (and how to get them back), or when there are no events in the import window.

## [1.0.1] - 2026-10-11

- Daily notes now also use the template, folder and format from the Periodic Notes plugin (when its daily notes are on), and from the core Daily notes plugin even when it is turned off. Before, new daily notes could come out empty in those setups.
- The Daily notes settings now say which template is used, or that none was found.
- Event notes no longer get an `event_date` property. The event's date goes in your own date property instead (setting "Date property", default `Date`), which is added only if your template doesn't set it, and is updated when an event moves. Only `event_id` is still added.

## [1.0.0] - 2026-10-11

First release of Better Calendars, combining a stripped-down Calendar (Liam Cain) and Meetings Plus (Jacob Holm).

- Month calendar in the right sidebar. Click a day to open its daily note, or create it from your template (also for future days). Dots show which days have a daily note and which have events.
- "Create daily notes in advance" command: create the daily notes for a range of days at once. Optionally keep daily notes created automatically for the next N days.
- Daily note templates support `{{date}}`, `{{time}}`, `{{title}}`, `{{date:FORMAT}}`, `{{date+1d:FORMAT}}`, `{{yesterday}}` and `{{tomorrow}}`, all relative to the note's date. Templater commands run too.
- Subscribe to Google calendars (or any ICS feed) with the secret iCal address. Event notes are created automatically for the next days (default 7), with no clicking needed. A deleted event note is not created again.
- Moved events update their note's date and file name; moved or cancelled single occurrences of recurring events are handled.
- The selected day's events are listed below the calendar; click one to open its note (or create it, for calendars that don't import automatically).
