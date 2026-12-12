<img src="assets/icon.svg" width="64" height="64" alt="">

# embed-dash

A self-hosted web app for building Discord embeds with a pixel-accurate live preview and sending them through your own bot. Pick channels across every server the bot is in, send to many at once, and keep a searchable history so sent messages can be edited later. Runs as a single Docker container with `docker compose`.

## Setup

Install Docker with Compose. Create `secrets/bot_token.txt` containing your Discord bot token and `secrets/admin_password.txt` containing a strong instance password, as described in [Secret files](#secret-files); the `secrets/` folder stays outside version control. Then run:

```sh
docker compose up --build
```

Open <http://127.0.0.1:8742> and sign in with the instance password. The composer starts blank ("Start from an example" fills in a sample); the top bar shows which bot is connected. Write the message, choose **Choose channels**, tick the channels (search by channel name, server name or ID), then **Send** and confirm. Each channel reports its result, with **Retry** for failures; then start the next one with **Compose a new message**, or **Keep this draft** to send it to more channels. SQLite and uploaded files live in the named `embed-data` volume and migrations run at startup. Stop with `docker compose down`; the volume persists.

The bot must already be in your servers. When you invite it, give it **View Channels**, **Send Messages** and **Embed Links**, plus **Attach Files** if you send files and **Mention @everyone, @here and All Roles** if you want those pings to notify (without it the message still posts, and the picker flags the channel); channels where it lacks these are shown but can't be ticked. To edit a message the bot posted outside this app by pasting its link (History, **Edit a message by link**), it also needs **Read Message History** in that channel; the invite link the app offers asks for it, and a bot invited earlier can be given it in the server's role settings. Mentions in a message don't notify anyone unless you allow it in the send options. Running behind an HTTPS reverse proxy? Set `TRUST_PROXY` (see below) or `PUBLIC_URL`, otherwise sign-in is refused, and the sign-in page says which of the two to set.

### Secret files

Each secret file holds one line of plain text: the bot token from the **Bot** page of your application in the [Discord developer portal](https://discord.com/developers/applications) (**Reset Token**), not the client secret or the application ID; and a password of your choice. On Linux or macOS:

```sh
mkdir -p secrets
printf '%s\n' 'paste-the-bot-token-here' > secrets/bot_token.txt
printf '%s\n' 'choose-a-strong-password' > secrets/admin_password.txt
```

On Windows, in PowerShell:

```powershell
New-Item -ItemType Directory -Force secrets | Out-Null
Set-Content -Encoding utf8 secrets\bot_token.txt 'paste-the-bot-token-here'
Set-Content -Encoding utf8 secrets\admin_password.txt 'choose-a-strong-password'
```

`-Encoding utf8` keeps accented, Cyrillic, Chinese or emoji characters in a password intact. PowerShell 7 writes plain UTF-8; Windows PowerShell 5 adds a byte-order mark, which is fine.

These commands leave the values in your shell history; clear it afterwards, or write the files with an editor instead. Files saved another way work if they are UTF-8 (with or without a byte-order mark) or UTF-16 with a byte-order mark (what `echo … > file` in Windows PowerShell 5 and Notepad's "Unicode" option write), with any line ending. UTF-16 without a byte-order mark is not supported: like any other file it is read as UTF-8, so it is usually refused at startup, but if its bytes happen to be valid UTF-8 it is read, without an error, as a different value. Save such a file as UTF-8 instead (PowerShell: `Set-Content -Encoding utf8`; Notepad: "UTF-8"). Spaces and line breaks around the value are ignored, so a password can't start or end with a space; spaces inside a password are kept. A file that is empty, holds more than one line, or contains invisible or control characters stops startup with an error naming the file (never its contents); recreate it with the commands above.

The server in the container runs as uid 1000 and must be able to read the files.

- **Linux:** Compose secret files keep their host owner and permissions, so give them to uid 1000 and make them private: `sudo chown 1000:1000 secrets/*.txt && sudo chmod 600 secrets/*.txt`. Both need `sudo` because after the `chown` the files belong to uid 1000, not to you (if `id -u` already prints 1000, `chmod 600 secrets/*.txt` alone is enough). To change a file later, write it with `sudo`, for example `printf '%s\n' 'new-value' | sudo tee secrets/bot_token.txt > /dev/null`. Avoid world-readable permissions such as 644: any account on the host could read the token.
- **Docker Desktop (macOS, Windows):** no `chown` is needed. Docker Desktop shares your files with its virtual machine and lets the container read them as they are. Keep them private to your account: `chmod 600 secrets/*.txt` on macOS; on Windows, keep the project in your user folder, which other accounts can't read.

If the server can't read a file, it stops with an error naming the file and the uid it runs as.

Secrets are read once, at startup. After changing a secret file, recreate the container: `docker compose up -d --force-recreate`.

### Troubleshooting

`docker compose logs embed-dash` (or `docker logs embed-dash`, since the container is named `embed-dash`) shows the server's log. Shortly after startup it checks the bot token with Discord once and logs one line about it; the server keeps running whatever the answer, and the top bar says the same thing as "Not connected" with the reason.

- **"Discord: connected as …"**: the token works.
- **"the bot token was refused"** (top bar: _token refused_): the token file doesn't hold a valid bot token. Copy it again from the **Bot** page in the developer portal (**Reset Token**); the client secret and the application ID from **OAuth2** or **General Information** are not the token. Save it as above and run `docker compose up -d --force-recreate`.
- **"can't reach Discord"** (top bar: _Discord unreachable_): the server can't connect to Discord. Check the host's network connection, any firewall or proxy, and DNS; inside Docker, the container uses the DNS servers Docker gives it.
- **The container exits at startup** with a message naming a secret file: the file is missing, unreadable by uid 1000, empty, not saved as UTF-8 (or UTF-16 with a byte-order mark), or not plain one-line text. The message says which; recreate the file as above.
- **"the password is incorrect"** at sign-in: the password doesn't match the one in `secrets/admin_password.txt` when the server started (surrounding spaces don't count). After five wrong attempts in a minute, sign-in says it is paused instead; wait a minute and try again.

### Development

Install [mise](https://mise.jdx.dev/) and a C++ build toolchain (Python 3, make and a C++ compiler) if a SQLite prebuild is unavailable. On Ubuntu: `sudo apt-get install python3 make g++`.

```sh
mise install && pnpm install
BOT_TOKEN_FILE=./secrets/bot_token.txt ADMIN_PASSWORD_FILE=./secrets/admin_password.txt DATA_DIR=./data pnpm dev
```

Open the Vite URL printed in the terminal (normally <http://localhost:5173>). Vite binds to `127.0.0.1` and proxies `/api` to the server on port 8742. Run the command from the repository root: relative secret and data paths resolve against pnpm's invoking directory (`INIT_CWD`), or the process working directory outside pnpm. The server defaults to `HOST=127.0.0.1`; Docker sets `HOST=0.0.0.0` inside the container while Compose publishes on localhost unless `BIND_ADDRESS` says otherwise. Environment variables are read at startup; `.env.example` documents them, and `.env` files are not loaded automatically. Compose mounts the secret and sets its own configuration.

```sh
pnpm test
pnpm test:coverage
pnpm lint
pnpm format:check
pnpm typecheck
pnpm exec playwright install --with-deps chromium
pnpm e2e
pnpm build
bash scripts/ci.sh
```

`pnpm format` applies formatting. E2E builds and starts the real app with a local fake Discord API; no real token or Discord request is needed. Coverage reports default to gitignored `coverage/` (`COVERAGE_DIR` overrides it); Playwright outputs default to gitignored `test-results/` (`PLAYWRIGHT_OUTPUT_DIR` overrides it). Tests do not capture screenshots. Take manual verification screenshots under `~/forge-artifacts/embed-dash/`.

The visual design system is described in [DESIGN.md](DESIGN.md), and bundled fonts and icons with their licences in [docs/assets.md](docs/assets.md). To serve a production build outside Docker, run `NODE_ENV=production BOT_TOKEN_FILE=./secrets/bot_token.txt ADMIN_PASSWORD_FILE=./secrets/admin_password.txt DATA_DIR=./data node apps/server/dist/index.js` after `pnpm build`.

Dependencies are locked. TypeScript 6.0.3 is retained for typescript-eslint's supported range; the other adopted packages use compatible current releases. The project is licensed under [AGPL-3.0](LICENSE).

Generate SQLite migrations with `pnpm --filter @embed-dash/server db:generate` after editing `apps/server/src/schema.ts`. The generated initial migration includes a snapshot; its journal timestamp retains the original baseline value so existing databases do not apply the equivalent initial table twice.

## Access control and ports

`AUTH_MODE=password` is the default. Set `ADMIN_PASSWORD_FILE` to a readable
secret file, or use `ADMIN_PASSWORD`; the file takes precedence. Passwords are
hashed with Argon2id at startup. Login allows five attempts per minute per client address. With proxy trust off,
this is the connection address, so clients behind a proxy share its budget.
Sessions persist in SQLite for 12 hours, rotate on login and are removed on
sign out. Cookies are HttpOnly and SameSite=Lax, with Secure enabled for HTTPS.
Proxy trust defaults to off (`TRUST_PROXY=off`). Set `TRUST_PROXY` to a
comma-separated list of the addresses the proxy connects from, as IPs or CIDR
ranges. Only those peers may supply forwarded client IPs and protocol. With
Compose, the container sees the proxy at a Docker network address, not
`127.0.0.1`: whether the proxy runs on the host (through the published port, via
the network's gateway) or in a container on the same network. That address can
change when the network is recreated, so trust the network's subnet. `docker
network inspect <project>_default --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'`
prints it, where `<project>` is the Compose project name (the checkout's folder
name by default); for example `TRUST_PROXY=172.18.0.0/16`. Without Docker, a proxy on the
same machine is `127.0.0.1,::1`.
The proxy must replace `X-Forwarded-For` and `X-Forwarded-Proto`, and direct
backend access must be blocked. Trusted forwarded client addresses receive
separate login budgets. Cookies use Secure only when the trusted request
protocol is HTTPS. Use HTTPS for remote deployments.

`AUTH_MODE=none` skips login and displays a permanent access warning. Anyone
who can reach the instance can use its bot, so keep the published address on
`127.0.0.1`, including when using Docker. Do not expose this mode to your LAN
or the internet. Invalid modes fail startup.

`PORT` sets the server listening port (default 8742). Compose publishes it on
`127.0.0.1:8742` by default; change the host port on the left of the mapping to
publish elsewhere.

### Reaching it from other devices

By default only the machine running Docker can open the app. To use it from
your LAN or over a VPN (WireGuard, Tailscale), put `BIND_ADDRESS` in a `.env`
file next to `compose.yaml` and recreate the container:

```sh
echo 'BIND_ADDRESS=0.0.0.0' >> .env
docker compose up -d --force-recreate
```

`0.0.0.0` listens on every interface; a single address (for example your
Tailscale IP) limits it to that network. Keep `AUTH_MODE=password` or
`discord` when you do this. Over a plain LAN the password travels unencrypted,
so prefer a VPN or an HTTPS reverse proxy. **Do not use `0.0.0.0` on a server
with a public IP:** Docker's published ports bypass host firewalls such as
`ufw` and `firewalld`, so the app would be reachable from the internet. Use an
HTTPS reverse proxy there instead.
If changing the container port, also update its environment, mapping and health
check. The development Vite proxy targets port 8742.

API clients first call `GET /api/session` to obtain a session cookie and
`csrfToken`, then include `x-csrf-token` on every state-changing request,
including login and logout. Include an `Origin` header matching the request
host and protocol (or `PUBLIC_URL` when configured); a same-origin `Referer`
is also accepted. Cross-site writes and writes with no origin metadata are
rejected. Fetch the session again after login to get the
rotated token. Responses from session and API routes are not cached.

E2E uses password mode by default and a fake Discord API on an ephemeral port;
a second instance in Discord login mode runs on the next port up (`E2E_PORT + 1`).
Set `E2E_PORT` to an unused high port for concurrent test runs.

No-login mode also accepts only loopback Host names (`localhost`,
`127.0.0.1`, or `[::1]`, with an optional port) to block DNS rebinding.
Binding it to a non-loopback HOST emits a startup warning; Docker still needs
its internal all-interface binding and a loopback-only published port.

For Compose local mode without creating an admin password file, use the empty
system file as the unused secret source:

```sh
AUTH_MODE=none ADMIN_PASSWORD_SECRET_FILE=/dev/null docker compose up --build
```

The bot-token secret is still required. Password mode must use a real password
file. Compose passes `PUBLIC_URL` through from the shell; the value must be an
HTTP(S) origin without credentials or a path.
Pre-login session checks use an HttpOnly CSRF cookie and do not create database
rows. Authenticated session identifiers are stored as SHA-256 hashes.

## Uploaded files

Files attached in the composer are stored under `DATA_DIR/uploads`, up to
`MAX_UPLOAD_MB` each (default 10). A file that a send uses is kept, so a failed
channel can be retried later. A file only a draft uses is kept for
`UPLOAD_RETENTION_DAYS` (default 14, a whole number of days); after that the
composer shows it as no longer on the server and asks for it again. Clear draft
deletes the draft's files at once, apart from any a send still uses.

## Sign in with Discord

`AUTH_MODE=discord` lets a team share one instance: people sign in with their
Discord account, and only the accounts you list get in. There is no instance
password in this mode.

1. In the [Discord developer portal](https://discord.com/developers/applications),
   open an application (the bot's, or a separate one) and go to **OAuth2**. Copy
   the **Client ID** and **Client secret**.
2. Under **Redirects**, add `<PUBLIC_URL>/api/auth/discord/callback`, for example
   `https://embed.example/api/auth/discord/callback`. It must match exactly:
   the server builds the redirect address from `PUBLIC_URL`, which is the
   address people type in the browser (an origin, no path). Use HTTPS for
   anything beyond your own machine.
3. Save the client secret in `secrets/discord_client_secret.txt`. With Compose,
   set `DISCORD_CLIENT_SECRET_SOURCE=./secrets/discord_client_secret.txt` so the
   file is mounted as the `discord_client_secret` secret (it is optional in the
   other modes).
4. List the approved accounts in `ALLOWED_USER_IDS`, comma-separated. In
   Discord, turn on Developer Mode (Settings → Advanced), then right-click a
   profile and choose **Copy User ID**. People who are not listed see a "Not
   allowed" screen with their own user ID to send to you.

```sh
AUTH_MODE=discord PUBLIC_URL=https://embed.example \
  DISCORD_CLIENT_ID=123456789012345678 \
  ALLOWED_USER_IDS=111111111111111111,222222222222222222 \
  DISCORD_CLIENT_SECRET_SOURCE=./secrets/discord_client_secret.txt \
  docker compose up --build
```

Outside Compose use `DISCORD_CLIENT_SECRET_FILE` (or `DISCORD_CLIENT_SECRET`;
the file takes precedence). A missing or invalid value stops startup with a
message naming the variable. The allowlist is read at startup: after you change
it, restart, and anyone you removed is signed out because their sessions stop
being accepted. Start sign-in from the `PUBLIC_URL` address; the browser keeps
the sign-in state per host, so starting from another address ends in an
"expired" message.

### What the `identify` scope can and cannot do

The instance asks Discord for the `identify` scope and nothing else. That lets
it read who the signed-in person is: their user ID, username, display name,
avatar and similar public profile fields. It cannot read their email address,
servers, friends, messages or direct messages; it cannot post, join servers or
change anything on their account.

The instance keeps only the user ID, display name and avatar address for the
12-hour session. Discord's access and refresh tokens are used once, during
sign-in, to read the profile; they are never written to the database or logs.
Right after the profile is read, the server asks Discord to revoke them, which
ends the whole authorization, so the account no longer lists the app under
**User Settings → Authorized Apps**. This also happens for accounts that are
refused. The revoke is best-effort: if Discord cannot be reached the sign-in
still completes, the failure is logged (status only, never the token), and the
person can remove the app from Authorized Apps themselves. Anyone who runs an
instance (or modifies its code) could capture the token during the moment it is
valid, so sign in only to instances run by people you trust; with `identify`,
the most that token can do is read the same profile.

Each sign-in attempt carries a random `state` that is bound to the browser that
started it, works once and expires after 10 minutes, so a callback link opened
elsewhere or replayed is rejected. The authorization code is exchanged with the
client secret; PKCE is not used.
