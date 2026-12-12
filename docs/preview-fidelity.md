# Preview fidelity

What the live preview renders for each part of a message, why we believe Discord renders it the same way, and where the two knowingly differ. The fixtures below run as unit tests (`apps/web/src/preview/fidelity.fixtures.ts`, `fidelity.test.tsx`), so this table and the code can't drift apart without a failing test.

## What it was checked against

| Source | Version / date | What it settles |
|---|---|---|
| Discord developer docs, [message formatting reference](https://docs.discord.com/developers/reference#message-formatting) | read 27 November 2026 | Mention, custom emoji and timestamp syntax; the seven timestamp styles |
| Discord support, [Markdown Text 101](https://support.discord.com/hc/en-us/articles/210298617-Markdown-Text-101-Chat-Formatting-Bold-Italic-Underline) | read 27 November 2026 | The markdown grammar in message text |
| Discord developer docs, [embed object](https://docs.discord.com/developers/resources/message#embed-object) | read 29 November 2026 | Field names and limits only; it says nothing about which parts render markdown |
| [Carl-bot embed documentation](https://github.com/botlabs-gg/carlbot-docs/blob/master/docs/embeds.md) | read 27 November 2026 | Community observations: titles have "limited" markdown support (it groups author and footer with titles, so it doesn't settle those) |
| [Pycord guide, embeds](https://github.com/Pycord-Development/guide/pull/229/files) | read 29 November 2026 | A coarse yes/no table from bot makers: titles and field names take markdown but not links (bold shown); field values take both; author name and footer text take none. It doesn't name the individual styles |
| Discord support community, [named links in embed field names](https://support.discord.com/hc/en-us/community/posts/360055176452-Allow-Named-Links-in-the-name-of-an-embed-field) | read 29 November 2026 | A feature request confirming masked links in field names show as typed |
| Discord desktop client, screenshots of real messages beside the same messages in the preview | 29 November 2026 (client build not recorded) | Embed width, where the large image and footer sit beside a thumbnail, list spacing and footer text (the *Layout* rows marked *compared*). The markdown fixtures haven't been checked against a client yet; whoever does should record the build here (Settings, bottom of the left column, e.g. "Stable 412345") and correct any row marked *observed* or *assumed* that disagrees. |

Discord publishes the grammar for messages but no per-field matrix for embeds (its embed object reference lists the parts and limits only), so every row says where its expectation comes from:

- **documented**: stated in Discord's own docs above.
- **observed**: widely reported by bot makers (and consistent with how Discord's clients have behaved for years), but not stated by Discord.
- **assumed**: our best reading, to be confirmed against a client.
- **compared**: measured on screenshots of a real Discord client next to the preview.
- **client code**: read from the Discord desktop client's own stylesheet and embed component (sources in `docs/decisions.md`, Milestone 4).

## Which parts get which formatting

| Part | Formatting | Evidence |
|---|---|---|
| Message text | Full grammar (below), including masked links | documented |
| Embed description, field values | Full grammar, including masked links, headings, lists and subtext | observed |
| Embed title, field names | Bold, italic, underline, strikethrough, inline code, spoilers, custom emoji, timestamps. Links, mentions, headings, subtext, quotes, lists and code blocks show as typed; triple backticks on one line make inline code | observed (bold, italic, links, mentions); observed for the part as a whole only, not per style (underline, strikethrough, inline code); assumed (spoilers, timestamps, triple backticks) |
| Author name, footer text | No formatting at all; shown exactly as typed | observed (Pycord guide) |

### Formatting tools per part

The composer offers a part only the formatting it renders. Message text, the description and field values get the full toolbar (styles, link, code block, quote, list, heading, mention, timestamp, emoji). The title and field names get a compact toolbar with just the inline styles: bold, italic, underline, strikethrough, inline code, spoiler and emoji, with Ctrl/⌘ + B, I and U. Spoiler is the one assumed style among them: no client check confirms that Discord hides it in a title or field name, so the preview's spoiler bar there is our expectation, not a confirmed match. If Discord doesn't render it, readers see the `||` markers as typed. Emoji render in both, so both toolbars end with an Emoji picker that inserts the character for a Unicode emoji and `<:name:id>` or `<a:name:id>` for a server's custom emoji. Timestamps also render in the title and field names but have no button there; typing them still works. Author name, footer text and button labels get no toolbar.

## Fixtures

Expected output is the markup the preview renders, without class names. `ID` stands for the 18-digit test ID `123456789012345678`.

### Message text, description and field values (`rich`)

| Fixture | Input | Renders as | Evidence |
|---|---|---|---|
| rich-bold | `**bold**` | bold | documented |
| rich-italic | `*one* _two_` | both italic | documented |
| rich-underline | `__under__` | underlined | documented |
| rich-strike | `~~gone~~` | struck through | documented |
| rich-nested | `***__all three__***` | bold, italic and underlined | documented |
| rich-inline-code | ``run `npm *i*` now`` | code span; the asterisks inside stay literal | documented |
| rich-code-block | `Before` / ` ```js ` / `const a = 1;` / ` ``` ` / `After` | code block on its own lines, no blank line before "After" | documented (block); observed (spacing) |
| rich-quote | `> quoted` / `not quoted` | one quoted line, then plain text | documented |
| rich-quote-rest | `>>> every` / `line after` | everything after `>>>` quoted | documented |
| rich-quote-mid-line | `a > b` | plain text | documented |
| rich-masked-link | `[patch notes](https://example.com/notes)` | link labelled "patch notes" | documented |
| rich-link-label-is-url | `[https://example.com](https://example.org/real)` | one link to the target; the address in the label is plain text, not a second link | observed (one link per label); the target is in the tooltip |
| rich-bare-link | `see https://example.com` | the address as a link | documented |
| rich-unsafe-link | `[x](javascript:alert(1))` | shown as typed, not a link | observed (Discord only links web addresses) |
| rich-headings | `# One` … `#### Four` | three heading sizes; `####` stays as typed | documented |
| rich-heading-mid-line | `a # b` | plain text | documented |
| rich-subtext | `-# small **print**` | small muted line, still formatted | documented |
| rich-list | `- one` / `  - nested` / `- two` / `1. first` / `after` | bulleted list with a nested list, then a numbered list, then text | documented (lists, nesting); assumed (bullets then numbers splitting into two lists) |
| rich-list-start | `3. three` / `4. four` | numbered list starting at 3 | documented |
| rich-list-mid-line | `a - b` | plain text | documented |
| rich-spoiler | `\|\|the **end**\|\|` | hidden until clicked, then formatted | documented |
| rich-mentions | `<@ID> <@!ID> <@&ID> <#ID> @everyone @here` | mention chips: "@unknown-user" twice, "@deleted-role", "#unknown", "@everyone", "@here" | documented (syntax); assumed (labels, see below) |
| rich-short-id | `<@123>` | shown as typed (IDs are 17 to 20 digits) | documented |
| rich-emoji | `<:wave:ID> <a:dance:ID>` | Discord's CDN images, the animated one requested animated | documented |
| rich-emoji-short-name | `<:a:ID> <a:b:ID>` | the emoji images: any name of 1 to 32 characters renders, though the parser package asks for 2 or more | observed |
| rich-unicode-emoji | `ship it 🚀 :rocket:` | the emoji character; `:rocket:` stays as typed | observed (bots' shortcodes aren't converted) |
| rich-escape | `\*not italic\*` | literal asterisks | documented |
| rich-command | `</help:ID>` | shown as typed | not covered, see differences |
| rich-line-breaks | `one` / (blank) / `two` | blank line kept | documented |

### Embed title and field names (`inline`)

| Fixture | Input | Renders as | Evidence |
|---|---|---|---|
| inline-styles | ``**b** *i* __u__ ~~s~~ `c` \|\|sp\|\|`` | each style, spoiler hidden | observed (bold, italic); whole-part only (underline, strikethrough, code); assumed (spoiler) |
| inline-nested | `***__all three__***` | bold, italic and underlined | observed |
| inline-escape | `\*not italic\*` | literal asterisks | observed |
| inline-code-block | ` ```const a = 1;``` ` | inline code, not a code block | assumed |
| inline-subtext | `-# small **print**` | the `-#` as typed; the bold still applies | observed (no block syntax in titles); assumed (subtext) |
| inline-link | `[docs](https://example.com) https://example.com` | shown as typed | observed |
| inline-mention | `<@ID> <#ID>` | shown as typed | observed |
| inline-blocks | `# Not a heading` / `> not a quote` / `- not a list` | shown as typed, line by line | observed |
| inline-emoji | `<:wave:ID>` | the emoji image | observed |
| inline-emoji-short-name | `<:a:ID>` | the emoji image | observed |

### Author name and footer text (`plain`)

| Fixture | Input | Renders as | Evidence |
|---|---|---|---|
| plain-everything | `**b** <@ID> [a](https://example.com) <t:1700000000:R> <:wave:ID>` | exactly as typed | observed |

### Timestamps

`<t:seconds:style>` is shown in the reader's own language and time zone, so the preview uses the operator's browser settings. With no style, Discord uses `f`. A value too large to be a date stays as typed. Hovering shows the long form, as in Discord.

| Style | en-US example (tested) | Evidence |
|---|---|---|
| `t` | 10:13 PM | documented |
| `T` | 10:13:20 PM | documented |
| `d` | 11/14/2023 (de-DE: 14.11.2023) | documented |
| `D` | November 14, 2023 | documented |
| `f` (default) | November 14, 2023 at 10:13 PM | documented (style); assumed ("at", which recent clients show) |
| `F` | Tuesday, November 14, 2023 at 10:13 PM | documented (style); assumed ("at") |
| `R` | 3 hours ago, in 2 days, 2 months ago; 59.5 minutes ahead reads "in 1 hour" and 364 days "next year" (rounded before the unit is chosen) | documented (style); assumed (exact wording, from the browser's relative-time formatter) |

## Layout

Sizes are CSS pixels at Discord's default zoom and the browser's default font size.

| Behaviour | Evidence |
|---|---|
| An embed is as wide as its content needs, up to 516px of padded content plus the 4px colour bar (520px); it doesn't stretch across the message. The same message (a heading, four fields, a thumbnail and a footer) measured about 383px in Discord and 407px in the preview: 24px (6%) wider, because the stand-in font sets the longest line wider (see *Font* below) | client code; compared |
| Inside the embed: 8px padding at the top, 16px right and bottom, 12px left of the text. The thumbnail is fitted into 80 by 80px without being enlarged, top right, 10px below the embed's top edge and 16px from the text | compared |
| The large image is fitted into 400 by 300, keeping its proportions and never enlarged, and shrinks with the embed in a narrow chat. A tall 400 by 1000 picture is shown at 120 by 300 | client code |
| An image fitted 300px wide or more caps the embed at the image plus 32px (bar and padding), however long the text: a full embed (thumbnail, long fields, a code block, a list, a landscape image, a footer) is 432px wide in both, and its text wraps beside the thumbnail at the same words. A narrower image leaves the width to the text | client code; compared |
| With a thumbnail, the large image runs under it across the whole embed, starting at the text's left edge, and the footer follows it there | compared |
| With a thumbnail and no large image, the footer stays in the text column beside the thumbnail | assumed |
| List items sit 4px apart (18px lines, a new item every 22px) | compared |
| Inline code is a box padded 0.2em on every side with a 3px radius, at 85% size; inside an embed it sits on the embed's darker code colour with no border | client code (no border in embeds); observed (padding, radius and size, as community renderers copy Discord's markup) |
| Bold is one fixed weight (700) wherever it sits, so in a title or field name, which are already semibold (600), bold is only a little heavier than the text around it | assumed |
| Footer text is 12px semibold in the body text colour, not the muted grey of the message time | compared |
| Up to three inline fields share a row, with or without a thumbnail; each row's fields split the width evenly | client code (rows); assumed (even split) |
| Inline fields don't widen the embed beyond what their text needs, so an embed of short inline fields can be narrow | assumed |
| A field that isn't inline takes the full row and ends the run of inline fields before it | observed |
| Colour bar on the left; thumbnail top right beside the text; image below the fields; footer last, with its icon and the time after a bullet | observed |
| All ten embeds a message can carry are shown, in order | documented (limit) |
| A picture whose link doesn't load is replaced by a grey placeholder of the same size; a broken author or footer icon becomes an empty grey circle | observed (Discord's broken-image box); assumed (icons) |
| The preview's colours are its own choice beside it (Discord's dark by default, or light; darker and darkest approximate Discord's deeper dark appearances), independent of the app theme | documented in `DESIGN.md` |

## Known differences

Deliberate, or not covered yet:

- **Font.** Noto Sans stands in for Discord's own typeface. It sets the same text about 10% wider, so line breaks can fall in slightly different places, an embed sized by its text comes out a little wider, and description and field text looks a touch larger. Code uses the system's monospace font.
- **Links are always underlined.** Discord underlines embed links only on hover by default (`.embedLink:hover { text-decoration: underline }` in the client's stylesheet; an accessibility setting underlines them always). The link colour stands only 1.9:1 (dark) and 2.2:1 (light) off body text, below the 3:1 that colour alone needs, so the preview keeps the underline: accessibility comes first.
- **Chips in a linked title.** A timestamp, inline code or revealed spoiler in a title with a link uses a lighter tint than elsewhere, so the link-coloured text keeps AA contrast.
- **Light-theme mention ink** is a little darker than Discord's so it passes AA contrast on the embed, like the light link colour.
- **Mention names.** With no server context, user, role and channel mentions show Discord's fallback labels ("@unknown-user", "@deleted-role", "#unknown"). The ID is in the chip's tooltip. Readers in the server see the real names.
- **Narrow inline fields** (assumed; not checked against a client). When the message is too narrow to give the fields 20rem (a narrow preview beside the editor on a tablet), inline fields sit two per row instead of three, so ordinary words don't split mid-word in columns too thin to hold them.
- **Theme greys.** Dark and light are Discord's default dark and light chat colours; darker and darkest are approximations, and a client skin shows its own greys.
- **Embed border.** Current clients draw a faint 1px border around the embed; the preview doesn't, so its image column is 1px wider than Discord's.
- **Image size before loading.** Discord knows a picture's size from the message; the preview learns it when the picture loads, so a large image starts in the 400px box and the embed settles to its width a moment later.
- **Code blocks** aren't syntax-highlighted.
- **Unicode emoji** use the system emoji font, not Discord's emoji images, and are not enlarged when a message is only emoji.
- **Slash-command and server-navigation links** (`</name:id>`, `<id:customize>`) show as typed; they need a server to resolve.
- **Relative timestamps** are worked out when the preview renders and don't tick while it is open.
