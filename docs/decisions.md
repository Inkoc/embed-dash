# Decisions

Choices that shaped the code, with the reason and what would change them.

## Preview markdown: discord-markdown-parser plus a list rule (27 November 2026)

**Decision.** The preview parses Discord markdown with [discord-markdown-parser](https://github.com/ItzDerock/discord-markdown-parser) 1.3.1 (Apache-2.0) and renders its syntax tree to React elements with our own renderer (`apps/web/src/preview/Markdown.tsx`). We add one rule of our own, for bulleted and numbered lists, which the package doesn't have.

**Why.** The package's grammar matched every fixture in `docs/preview-fidelity.md` except lists: inline styles, code, quotes, masked links, headings, subtext, spoilers, escapes, mentions with real 17 to 20 digit IDs, custom emoji and timestamps. The list gap was small and could be fixed with an extra rule, so a custom parser, with its grammar and security upkeep, wasn't justified. Discord's restricted embed parts (title, field names) use a subset of the package's rules; author and footer aren't parsed at all.

**Safety.** The package only produces a tree; nothing it parses becomes HTML. Link targets come through unfiltered (`javascript:` included), so the renderer turns only `http:` and `https:` targets into links and shows anything else as typed.

**Revisit if** a client check finds behaviour the package's rules can't express, or the package stops being maintained.

## Milestone 1 (27 November 2026)

One line per decision that shaped M1; the PRs hold the detail.

- **Discord REST only, no Gateway.** Listing servers and channels and posting need no Gateway connection or privileged intents.
- **Three access modes.** `none` answers only loopback hosts and shows a permanent warning; `password` uses Argon2id with a rate limit; `discord` asks for the `identify` scope only, checks an allowlist on every request and revokes Discord's tokens right after the user lookup.
- **Sessions.** Only a SHA-256 hash of the session id is stored; nothing is written before sign-in; every state-changing request needs a CSRF token and a same-origin request.
- **Uploads.** Stored under generated names; only sniffed raster images are served back, behind the session, with `nosniff`. Files a send refers to are kept; files only a draft uses are removed after `UPLOAD_RETENTION_DAYS` (default 14).
- **Sending runs in the background.** `POST /api/sends` stores the send and answers `202`; the browser follows it by id. A client-chosen id makes a repeated request return the same send, so a dropped connection can't post twice.
- **Each post is marked before it goes out.** After a crash only that target is unconfirmed; untouched targets stay retryable. Unconfirmed targets are never retried automatically.
- **Main channel of a server** is its system channel, else its first postable announcement channel, else its first postable text channel.
- **Forum channels were initially listed without selection.** Milestone 3 enables new posts with titles and tags.
- **`@fastify/static` upgraded to 11.0.0** to clear a path-traversal advisory found by the milestone audit. The one remaining advisory is development-only (an `esbuild` copy inside `drizzle-kit`, whose dev server this project never runs).

## Milestone 2

- **Edit runs have durable client IDs.** Repeated save requests return the recorded run; retry uses the current send and failed copies without creating another run; copies keep their original message IDs. Interrupted edits become retryable failures because a full-state PATCH cannot create a duplicate message; interrupted posts retain their unconfirmed delivery status.
- **Attachment retention follows Discord IDs.** Create and edit responses persist each copy’s Discord attachment IDs, filenames and upload IDs. Kept files use those IDs without fetching the message or re-reading disk; replacement uploads get new IDs even when filenames match. Discord leaves a file an embed shows out of a reply’s `attachments`, so such a file has no stored ID and the next edit uploads it again.
- **Destinations and mention settings stay fixed during edits.** Only existing copies are patched; deleted copies are recorded permanently and excluded from retries.
- **The editor protects unsaved work.** Route navigation and browser unload ask before discarding changes, while the ordinary composition draft stays separate.
- **Templates hold on to their files.** The upload sweep and a draft's clear skip any file a template names, as they already did for sends; saving keeps only files the server still has, and a file lost anyway (a wiped data directory) is flagged on the template and in the composer when a message is started from it.
- **Legacy copies re-upload retained files on their first edit.** Copies without stored Discord attachment IDs send an explicit replacement attachment list from the retained local uploads. Missing required uploads refuse the edit before any copy changes; the operator can remove or replace them. This avoids requesting Read Message History and never silently drops a retained file.
- **Delivery and edit outcomes are independent.** History filters use the original delivery status; edit results use separate fields and list only existing copies. Undelivered copies stay retryable as sends of the current payload, and a shared transaction lock excludes overlapping sends, retries and edits.
- **Edit mode has one primary action.** The composer’s desktop action and mobile sticky action save updates directly; the edit heading names the message and fixed destinations, and closing restores the earlier draft.
- **Update failures stay visible after closing the editor.** History shows update attention separately from delivery status, and reopening restores only unfinished copies from the last run; retries apply the saved version without changing the delivery record.
- **History search is case-insensitive in any script.** Searchable text is stored lowercased (Unicode-aware) when a send is recorded, existing rows were backfilled by migration, and the send creation time is indexed; a leading `#` is ignored, as in the channel picker.
- **History shows local time with the zone named.** The browser turns date filters into exact local-midnight bounds, so a send just after midnight lands on the day the operator expects.
- **Message JSON follows Discord's message object.** Empty values written by common community builders (`null` content, embeds or colour, empty attachment lists) are treated as absent; anything the composer can't hold is listed instead of dropped; uploaded files are never exported.
- **Empty embeds never leave the composer.** An embed with no content is left out of every send, edit, template and export, however it was created.
- **Failures read as sentences.** One client mapping turns server and Discord errors into specific copy, with status and code behind a Details disclosure; a refused sign-in behind an unconfigured HTTPS proxy names the settings to set.
- **The top bar holds four views.** Below about 640 px the views move to their own row; at larger text sizes the bar sheds the brand name, then the bot name, one step at a time. Layout breakpoints are in em so they follow the browser's text size.
- **Dependency audit (milestone 2).** Production dependencies have no known advisories; the one remaining moderate advisory is in a build-time tool used only to generate migrations and was accepted again.

## Milestone 3

- **Link buttons use legacy action rows.** The draft stores Discord-shaped rows and URL buttons, with editor keys removed at the boundary. Shared validation enforces the row, button, text, URL and emoji rules. Unfinished buttons stay local to the composer and are omitted from templates and exports; edits always replace the component list, including clearing the last row. Legacy components preserve message text and embeds without the Components V2 flag.

- **Scheduling uses the delivery engine.** UTC due instants live on sends; each timer tick claims due rows in a SQLite transaction before invoking ordinary delivery. A one-second timer also picks up overdue entries after startup.
- **Scheduled targets have not started.** Restart settlement excludes them; claimed deliveries retain the existing posting/unknown recovery rules and never repost uncertain copies automatically.
- **Schedules remain mutable until claimed.** Content, due time and destinations change together under the same transaction lock; cancellation excludes the payload from upload retention while completed deliveries retain files for retries.
- **Scheduler tests control time without production endpoints.** Integration tests inject a clock; only the fake-Discord e2e harness exposes an authenticated, CSRF-protected one-minute advance endpoint and uses a 50 ms tick.
- **A scheduled send takes its send time when claimed.** Delivery, subsequent edits and retries, previews and history bounds share that persisted instant; the Scheduled filter orders waiting entries by due time.
- **Listing outages have a bounded delay.** Scheduler listing failures log fixed codes and back off from five seconds to one minute. Permanent refusals fail immediately; transient failures fail due entries only after fifteen continuous minutes of listing failure, allowing an explicit retry. Recovery resets that interval, so downtime does not consume the retry window.
- **Plans extend at most one year ahead.** Shared validation and the browser enforce a 365-day horizon; missing scheduled files produce an explicit upload failure before posting.
- **Channel groups add to the selection.** Selecting a group ticks its available channels on top of the ticked ones, like the other quick picks, with Undo; replacing would silently drop channels the operator just ticked. Groups store each channel with its server and name as saved, so a channel that has gone can still be named; availability is worked out in the browser against the listing it shows, so it follows Refresh without another request, and the server refuses to save a channel the bot can’t post to.
- **Channel groups are bounded and uniquely named.** At most 50 groups of at most 500 channels; names are unique ignoring case, checked by the server on save and rename and at the field before asking. Groups stay listed when the bot has no readable server, so they can still be managed.
- **Forum posts share durable delivery.** Titles and per-forum tags travel with immediate and scheduled payloads. The returned thread ID identifies both the post and its starter message, so edits patch that starter. Interrupted creation remains unknown and is never reposted automatically. Media channels remain excluded.
- **Publishing is a secondary outcome.** Announcement publication is opt-in and recorded separately from successful posting. Failed or interrupted publication can be retried without creating another message; long rate limits explain the per-channel allowance. Own-message publication uses Send Messages, without requesting Manage Messages.
- **Forum permissions and tags are checked before delivery.** Forum creation uses Send Messages alongside View Channel and the message’s embed/file permissions; the forum-create endpoint does not require Create Public Threads or Send Messages in Threads. The latter governs replies within an existing thread, which this app does not send. [Discord’s forum endpoint](https://docs.discord.com/developers/resources/channel#start-thread-in-forum-or-media-channel) documents the creation rule. Tags remain visible with a permission reason when unavailable; Manage Threads permits moderated tags. Required tags and current tag access are checked both before saving and when delivering.

- **Publication recovery confirms the existing copy.** Discord’s already-crossposted response confirms success after an interrupted publication. Unexpected publication recording failures settle immediately without changing confirmed delivery; failed posts retain their publication intent for delivery retry but never show a publishing spinner.
- **Forum context remains on the record.** The saved payload includes tag-name snapshots, and results, History and editing identify the original post title and tags. History searches include post titles, including older stored sends. Archived starters report a specific request to unarchive in Discord; editing does not implicitly alter archive or lock state.
- **Bulk selection states the forum requirement.** All postable still includes forums, with a visible reminder below the quick-pick row that titles and sometimes tags must be entered. Confirmation lists forum titles/tags and publication destinations in independent rows, only for the selected channel kinds.

- **Delivery status remains primary.** History labels always describe posting outcomes; publication failures have a separate note. When posting and publishing both fail, the tray retains both retry hints. Forum validation names the destination, and a removed tag directs the operator to a new composition with current tags.
- **Secrets are one line of text in an encoding that says what it is.** Secret files are decoded from UTF-8 (with or without BOM) or UTF-16 with a BOM, so files from Windows shells and editors work. UTF-16 without a BOM is not guessed at, since some UTF-8 files would read as a different but clean value; a file that isn't valid UTF-8 or holds a NUL is refused with advice to save it as UTF-8. Surrounding whitespace is never part of a secret, for the password too, from a file or a variable; spaces inside a password are kept. Anything else invisible is refused at startup.
- **A wrong token is reported, not fatal.** The server checks the token with Discord once after it starts listening and logs the outcome; it keeps running, since the network may recover, and the top bar names the same reason. Too many sign-in attempts answer with their own code, so a paused sign-in never reads as a wrong password.
- **Dependency audit (milestone 3).** Production dependencies have no known advisories; the one remaining moderate advisory is still in a build-time tool used only to generate migrations, and was accepted again.
