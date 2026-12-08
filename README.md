# League of Tokens for Orca

> **This plugin is discontinued.** It is no longer listed in Orca's community catalog and gets no more updates. Use [League of Tokens for Mac, Windows and Linux](https://leagueoftokens.kohanacloud.com/) instead: it reads the same logs, and your account and records carry over when you sign in.

Formerly AI Token Ranking. The plugin id stays `quddlr9015.ai-token-ranking`, so existing installs keep updating. The same account and leaderboard are in [League of Tokens for macOS and Windows](https://github.com/quddlr9015/league-of-tokens) and the Herdr mod.

![League of Tokens](assets/cover.jpg)

## Install

League of Tokens is listed in Orca's community catalog. [Open in Orca](https://orca.dev/plugins/quddlr9015.ai-token-ranking?catalog=community) installs it from there (Orca asks once to add the community catalog), or after adding that catalog in Settings → Plugins, search for **AI Token Ranking**. It also installs straight from this repository:

```sh
orca plugin install quddlr9015/ai-token-ranking
```

The plugin runs a worker with your user account's access (to read AI tool logs and git history), so Orca asks you to approve it once.

## What it does

AI token usage, estimated cost and leaderboards in Orca, for every model maker: Claude, GPT, Gemini, Grok, DeepSeek, Qwen, Kimi, GLM, Mistral, Llama and others. It reads the logs of Claude Code, Codex, OpenCode, Gemini CLI and Qwen Code; a model counts under its maker whichever tool ran it. It uses the same Token Rank server and accounts as Bellwether for Herdr, so both clients count as one account and one machine.

- **Status bar**: today's tokens, estimated cost, this week's rank and the tokens left to pass the person above you. Clicking it shows the panel in the right sidebar and rescans behind it; **League of Tokens: Refresh usage** in the command palette only rescans. Orca plugins cannot open a popover from the status bar yet ([stablyai/orca#48088](https://github.com/stablyai/orca/issues/48088)); once they can, the same panel will open there too.
- **Notifications**: when someone passes you, when you pass someone, and when you use an AI for the first time this month. They can be turned off in Settings.
- **AI explorer**: how many of the ten AI makers you used this month, with a rank from Starter to Master.
- **Usage tab**: today, this week and this month, the last 30 days stacked by AI, each AI's share and this month's top models.
- **Ranking tab**: daily, weekly and monthly boards for all models or one maker, by tokens or (all models) by commits, with rank changes and earlier periods. Two menus pick the AI and the region: worldwide, or one country's board, which ranks the people there who show their flag.
- **Countries** (in the Ranking tab): a flat world map (Equal Earth) shaded by usage in five steps, or coloured by the AI each country uses most. Total or Per member ranks the countries, shades the map and shows amounts by each country's total or by the average of its members. Clicking a country or its row opens a card with its tokens, cost, per-member usage and split by AI; the country ranking follows. Small countries and city-states are shown as dots. The map zooms with Cmd/Ctrl + scroll, a trackpad pinch, a double-click or its + and − buttons, and pans by dragging; picking a country from the ranking zooms to it. Needs the ranking server's `/v1/countries`.
- **Leagues** (in the Ranking tab): make a private league, send its invite link or code, and rank only its members, with the same AI, period and metric choices. Members see each other even if they keep off the public boards. The owner can delete the league and members can leave it. A league holds up to 100 people and one account can be in up to 20 leagues. Needs the ranking server's `/v1/leagues`.
- **Settings tab**: sign-in, your username and profile picture, your sign-ins, the panel's language, leaderboard visibility, commit sharing, counting toward your country, showing your flag beside your login (off by default), notifications, sign out and data deletion.
- **Sign-in and username**: sign in with GitHub or, when the server offers it, Google. A GitHub account starts with its GitHub login as its username; a Google account starts with a made-up one and is asked to pick its own. Usernames are 3 to 39 letters, digits or hyphens and unique regardless of case.
- **Sign-ins**: connect GitHub and Google to the same account, and remove either while the other stays. Connecting a sign-in that already has its own ranking account offers to merge it: its usage moves into this account and it is deleted, and where both uploaded the same machine's day the newer upload counts.
- **Profile picture**: the picture others see on the leaderboard is your GitHub avatar (your Google one when GitHub is not connected), an image you upload, or your initial. Click your picture or drop an image on it; PNG, JPEG and WebP are cropped to a 128 px square and sent as WebP of at most 64 KB. An uploaded picture is public to everyone who sees the board.

The panel speaks English, Korean, Japanese, Simplified and Traditional Chinese, Spanish, French and German. It follows Orca's language until you pick another under Settings → Language, and the status bar and notifications follow the same choice.

Nothing leaves the machine until you sign in. After that the worker uploads, every 10 minutes, per-UTC-day model token counts, hashed commit ids and a machine id. Today and yesterday are always sent; older days only when they changed.

## Sharing with the Herdr mod

- The machine id in `~/.local/state/herdr-token-rank/device_id` is reused, so the server does not count this machine twice.
- A first scan starts from the Herdr ledger instead of rereading every log.
- If Herdr is signed in, its session is used until you sign in here. Signing out here stops using it without signing Herdr out.

## Develop

```sh
orca plugin validate .
orca plugin dev load . --approve <fingerprint>
orca plugin shot local.ai-token-ranking --panel ai-token-ranking
orca plugin shot local.ai-token-ranking --status-bar
```

The panel is plain HTML, CSS and JavaScript in `panel/` (no build step; d3-geo, topojson-client and the Natural Earth 1:110m world map are vendored in `panel/vendor/`, see its LICENSES.md) and asks the worker (`src/worker.ts`) for everything through `orca.plugin.request`. Colours follow Orca's `--orca-*` theme variables, so it reads in light and dark themes.

State lives in `~/.local/state/ai-token-ranking/ledger.json`; the session token is in the plugin's encrypted secrets.






Prices come from the ranking server's table (Claude, GPT, Gemini, Grok, Kimi, GLM, DeepSeek). Makers without prices there (Qwen, Mistral, Llama, other) count tokens at no cost. Rows from OpenCode, Gemini CLI and Qwen Code are uploaded only to a server whose `/v1/health` lists those tools.



