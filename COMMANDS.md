# Cici's commands and features

Type `/` in any channel to see these in Discord. `/help` shows the same list, and a guide post is pinned in each ➤ Submit forum.
Commands are defined in `src/commands.json` and handled in `src/commands.ts`.

## Everyone (after verifying)

| Command | What it does |
| --- | --- |
| `/help` | Lists everything Cici can do (works before verifying too) |
| `/links` | HamApps website, HamEats, Scheduler, GitHub, the invite (works before verifying too) |
| `/officers` | Who the officers are |
| `/status` | Whether hamapps.dev, the Scheduler, HamEats and Cici's verify page are up |
| `/menu [hall] [meal]` | Today's dining menu (Commons or McEwen), from the same source as HamEats. Defaults to the next meal |
| `/poll question option1 option2 … [hours] [multiple]` | A Discord poll with up to 5 answers, open 1 to 168 hours (default 24) |
| `/meet title [project] [length] [from] [to] [place] [ping]` | Finds a meeting time. You pick the days, everyone marks when they're free on their own sign-up grid (a web page), the poll shows the best times, and the organizer or an officer clicks **Add my availability** and uses the private **Pick the final time** menu to make the Discord event. With a project, it shows who hasn't answered; it only pings them if `ping` is on |
| `/project project action [member]` | Joins or leaves a project. Everyone is listed in **📌・whos-on-what**, where the **Edit my projects** button does the same. Only officers can change someone else |
| `/idea idea [app]` | Posts your idea in **💡・ideas** (forum), tagged by app or "New app", with 👍/👎 for voting |
| `/issue app problem [steps] [screenshot]` | Reports a bug in **🐛・issues**, tagged by app (Scheduler, HamEats, hamapps.dev, Cici). Others ➕ if it happens to them too |
| `/request title details [from]` | Asks the club to build or take over something, in **💡・ideas** |
| `/ask question [topic] [screenshot]` | Opens your own question thread in **❓・help**, tagged Code / Setup / Other |
| **@Cici** *message* | Cici answers in character with AI (Claude). 20 questions per person per day |

### How the ➤ Submit forums work

Members can read and reply in 💡・ideas, 🐛・issues and ❓・help, but can't start posts there: Cici does that from the commands above, so every post has the same shape and a tag. The person who used the command is added to the thread so they see replies. Officers can post directly and set the status tags only officers can use: **Planned / Shipped** (ideas), **Confirmed / Fixed / Won't fix** (issues). Officers also mark answered questions **Solved**.

## Officers only

Discord hides these from people without the matching permission. Everything is logged in #mod-log.

| Command | What it does |
| --- | --- |
| `/project-add name` | Adds a project to **📌・whos-on-what**. It doesn't need a GitHub repo or a channel |
| `/project-remove project` | Takes a project off the list. Its channel stays, and who was on it is saved in #mod-log |
| `/warn member reason` | DMs the member a warning from Cici |
| `/dm member message` | Sends the member a private message from Cici, signed with the officer's name. Tells you if their DMs are closed |
| `/timeout member minutes reason` | Mutes the member for 1 minute to 7 days |
| `/purge count` | Deletes the last 1 to 100 messages in the channel (Discord only allows messages under 14 days old) |

## Automatic (no command)

| When | What Cici does |
| --- | --- |
| Someone joins | Greets them in ✅・verify and points at **Verify**. Warns officers in #mod-log if the account is under 7 days old |
| 5 or more joins in 2 minutes | Raid alert: pauses invites for 2 hours and pings Officers in #mod-log |
| 10 minutes without verifying | Reminder DM (about 5 minutes left) |
| 15 minutes without verifying | Removed, with a DM containing the invite (only people who joined after go-live) |
| **Join GitHub** in 🐙・join-github (Development role only) | Personal link → GitHub sign-in → invited to the HamAppsDev org (accepted for them when GitHub allows), logged in #mod-log |
| Someone verifies | Member role, real-name nickname, welcome in 💬・general, tour DM, greeting in ✅・verify cleaned up |
| A member leaves | Notice in #leadership |
| Messages deleted or edited, kicks, bans, role changes | Logged in #mod-log |
| A scheduled Discord event is 1 hour away | Reminder in 💬・general |
| Someone joins or leaves a project, or an officer changes the list | Redraws the board in 📌・whos-on-what |
| Always | Online, with a rotating status |

## Discord's own protections (AutoMod, set up in Server Settings → AutoMod)

These run even if Cici is offline; hits are reported in #mod-log.

- **Slurs & sexual content**: blocked.
- **Mention spam**: 5 or more mentions is blocked, with a 10-minute timeout; raid protection on.
- **Spam**: blocked.
- **Other server invites**: blocked, except our own invite and Officers.
- **Scams** (fake Nitro, fake Steam and similar): blocked, with a 1-hour timeout.

Server settings: Community server (Onboarding off: Cici's Verify is the only way in), verification level Medium, explicit-image filter for everyone, and only Officers can create invites or ping @everyone.
