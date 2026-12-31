# Cici: the HamApps Discord bot

Cici, the club's box-cat mascot, runs the HamApps Discord: she verifies new members, answers commands and questions, keeps a mod log and plays music. **The full list of commands and features is in [COMMANDS.md](COMMANDS.md).**

## How it's built

Cici has two halves on AWS (us-east-2). If the always-on half goes down, verification and commands keep working.

| Part | Where | What it does |
| --- | --- | --- |
| `src/verify.ts` | Lambda at https://verify.hamapps.dev | The **Verify** button, Hamilton Google sign-in, the interest menu, and all `/commands` (Discord sends every click and command here) |
| `src/commands.ts`, `src/commands.json` | same Lambda | The `/commands`. Slow ones reply "thinking…" and are finished by the **Followup** Lambda (`src/followup.ts`) |
| `src/cleanup.ts` | Lambda, every 5 minutes | Backup kick: people who joined after go-live and still aren't verified after 25 hours (the bot normally kicks at 24) |
| `bot/index.mjs` | EC2 instance `cici-live` (t4g.nano, always on) | Online status, the 📌・whos-on-what project board, private DM greeting, 12-hour reminder and 24-hour kick for unverified joiners, tour DM, mod log, raid alert, @Cici AI replies (Claude), event reminders |

### Verification

New members join with the permanent invite (https://discord.gg/q3nxWrMpXd) and can only see ✅・verify (formerly #welcome) and 📖・rules until they verify:

1. They click **Verify** in ✅・verify. Cici privately replies with a personal 15-minute link.
2. The link signs them in with Google. Only Hamilton accounts (`hd` = `hamilton.edu`) pass.
3. They get the **Member** role, their server nickname becomes their real name, and Cici welcomes them in #welcome and points them to #roles.
4. In 🎭・roles, Cici's menu gives interest roles (💻 Development, 🎨 Design, 📋 Product, 📣 Marketing, 🤝 Community for people who just want to hang out).

### Who's working on what

There's no list in the code: every role named `Project: …` is a project, and holding the role is the only record of who works on it. A project doesn't need a repo or a channel; if a channel in ➤ Projects has the same name (ignoring emoji and punctuation), the board links to it.

- Everyone: **Edit my projects** in 📌・whos-on-what, or `/project` (`src/projects.ts`).
- Officers: `/project-add` and `/project-remove` (up to 25 projects). Creating, renaming or deleting a `Project: …` role by hand works too.
- `bot/index.mjs` redraws the board whenever any of this changes.

### Finding a meeting time

`/meet` (`src/meet.ts`) asks the organizer which of the next 14 days to use, then posts a poll. **Add my availability** gives each person a private 24-hour link to a sign-up grid at https://verify.hamapps.dev/meet (`src/meet-page.ts`), in Hamilton time. The poll ranks start times by how many people are free for the whole meeting. **Schedule it** makes a Discord event in 🎙️ Meeting, or at the `place` given, and the bot posts its usual reminder an hour before.

Answers are in the DynamoDB table `Meets`, one item per person, and are deleted about a week after the poll's last day. Cici's role needs **Create Events**.

### Bug reports to GitHub Issues

Every `/issue` post in 🐛・issues gets a **🐙 Send to GitHub (officers)** button. Code: `src/github-issues.ts`.

1. An officer clicks it (anyone else is told only officers can). Cici says "thinking…" and the Followup Lambda takes over.
2. Cici creates an issue labeled `bug` in that app's repo (Scheduler → HamiltonScheduler, HamEats → hameats, hamapps.dev → homepage, Cici → cici). It holds the problem, the steps and a link to the Discord thread. **No names**: the repos are public. Screenshots stay in Discord.
3. The button turns into a **View on GitHub** link (so it can't be sent twice), Cici posts the link in the thread, and it's logged in #mod-log.

Needs the GitHub App **HamApps Cici** to have *Repository > Issues: read and write* and access to those four repos.

### Joining the GitHub org

Members with **💻 Development** see 🐙・join-github (in ➤ Start Here). Code: `src/github.ts`.

1. They click **Join GitHub**. Cici checks they have Member and Development, then privately replies with a personal 15-minute link.
2. The link signs them in with GitHub, so Cici learns their GitHub username without anyone typing it.
3. Cici checks their Discord roles again, invites them to **HamAppsDev** as a plain member, and tries to accept the invite for them. If GitHub doesn't allow that, they get a button to https://github.com/orgs/HamAppsDev/invitation.
4. The invite is logged in #mod-log, and their GitHub sign-in is thrown away.

People already in the org (including owners) are never touched: GitHub's invite call would change their role, so Cici checks first. GitHub allows about 50 invites a day; after that Cici asks people to try tomorrow. Removing someone's Development role does **not** remove them from the org; do that on GitHub.

The new-member base permission in the org is **Read**, so members can't push to any repo until they're given more.

People who joined **before** go-live (`/cici/DISCORD_VERIFY_GO_LIVE`) are never kicked. Delete that parameter to stop all kicks.

### The EC2 instance

- No open ports and no SSH. For a shell: AWS Console → Systems Manager → **Session Manager** → `cici-live`.
- Logs: `journalctl -u cici -n 100` in that shell. Restart: `sudo systemctl restart cici`.
- Security updates install automatically every day. Node.js 24 is in `/usr/local`; the bot is in `/opt/cici/app`.
- Bot updates (`/usr/local/bin/cici-update`, run by `./deploy.sh`) download and build in `/opt/cici/build` and delete it afterwards. Not in `/tmp`: there it's a 208 MB slice of memory, and the old script filled it up (fixed 2026-11-27; the live instance has the same script, old one saved as `cici-update.bak-2026-11-27`).
- Cost: about $7 a month (server, disk and public IP address).

## Secrets

All secrets are in AWS Parameter Store (us-east-2) as encrypted SecureStrings. Never commit them.

| Parameter | What |
| --- | --- |
| `/cici/DISCORD_MASCOT_BOT_TOKEN` | Cici's bot token (Developer Portal → Cici → Bot → Reset Token) |
| `/cici/GOOGLE_OAUTH_CLIENT_SECRET_VERIFY` | Google OAuth client "HamApps Discord verify" |
| `/cici/VERIFY_LINK_SECRET` | Random string that signs the verify links |
| `/cici/ANTHROPIC_API_KEY` | Claude API key for @Cici replies (console.anthropic.com) |
| `/cici/DISCORD_VERIFY_GO_LIVE` | Go-live date (not secret) |
| `/cici/GITHUB_APP_CLIENT_SECRET` | GitHub App "Cici" → Client secrets (only the Verify Lambda can read it) |
| `/cici/GITHUB_APP_PRIVATE_KEY` | GitHub App "Cici" → Private keys, the whole `.pem` text (only the Verify Lambda can read it) |
| `/cici/LOFI_STREAM_URL` | Music stream for Lofi Lounge (not secret; optional). Use only a stream you have the rights to share |

Server, role and channel IDs, Cici's public key and the Google client ID are public and live in `sst.config.ts` and `bot/index.mjs`.

After changing a secret, restart the EC2 bot (`sudo systemctl restart cici`); the Lambdas pick it up within about 15 minutes.

## Deploy

```bash
aws login --profile hamapps
npm install
(cd bot && npm install)
./deploy.sh
```

`deploy.sh` deploys the Lambdas and the instance, registers the `/commands` with Discord, and installs the new bot code on the instance. It reads every secret it needs from Parameter Store, so nothing secret is saved on disk.

## Settings outside this repo

- Discord Developer Portal → Cici → General Information → **Interactions Endpoint URL** = `https://verify.hamapps.dev/interactions`. Bot → **Server Members Intent**, **Message Content Intent** and **Presence Intent** on.
- Google Cloud → OAuth client "HamApps Discord verify" → redirect URI `https://verify.hamapps.dev/callback`.
- GitHub → HamAppsDev → Settings → Developer settings → GitHub Apps → **Cici**: only permission Organization → Members (read and write), installed on HamAppsDev only, callback URL `https://verify.hamapps.dev/github/callback`, webhook off. Its client ID is `GITHUB_APP_CLIENT_ID` in `sst.config.ts`.
- Discord Server Settings → Roles: Cici must stay above Officer, Member, the interest roles and the project roles.
