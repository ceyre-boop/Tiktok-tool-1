# stream-engine

Listens to a TikTok LIVE and logs every chat, gift, like, follow and join to the console with a timestamp. It also serves the "Chat vs Colin" game screen that turns those events into a game show.

## Running it against a live stream

Requires Node 20+.

```bash
npm install
TIKTOK_USER=someusername npm start
```

- `TIKTOK_USER` is the TikTok handle, with or without the `@`.
- The account has to be **live right now**. If it isn't, you'll see
  `OFFLINE @someusername is not live right now. Checking again in 60s.`
  and it keeps checking every minute. You can start it before you go live.
- Stop it with `Ctrl+C`.

Example output:

```
[2026-12-10T03:41:30.221Z] STATUS  connecting to @someusername...
[2026-12-10T03:41:32.897Z] CHAT    @viewer1: hello!
[2026-12-10T03:42:34.496Z] GIFT..  @viewer2 sent Rose x1 (1 diamonds each, 1 total) [streak in progress]
[2026-12-10T03:42:37.705Z] GIFT    @viewer2 sent Rose x3 (1 diamonds each, 3 total)
[2026-12-10T03:41:32.897Z] LIKE    @viewer3 sent 15 like(s) (room total 38016)
[2026-12-10T03:41:38.248Z] JOIN    @viewer4 joined
[2026-12-10T03:41:40.000Z] FOLLOW  @viewer5 followed
```

## Chat vs Colin (the game screen)

Before a stream, follow **[CHECKLIST.md](CHECKLIST.md)**.

`npm start` also serves the game at **http://localhost:4370** (only on this computer). It is a portrait 9:16 game show: Colin plays with the keyboard and chat plays with taps, chat and gifts.

- **Start:** open it in Chrome and click once.
- **LIVE Studio:** add a **Window capture** of that Chrome window. A link source can't take your keyboard.
- **Keys:** the arrow keys or WASD move, and Space shoots.
- **Control page:** **http://localhost:4370/control.html** has Next game, start a game, battle mode on/off, pause, Small cam (the COLIN CAM box matches LIVE Studio's big camera, or the small one with this on), and a table of diamonds per minute for each game.

### Games (one round is about 2–3 minutes; chat votes the next one)

| Game | Colin | Chat |
|---|---|---|
| SPACE DODGE | flies a retro ship with the arrows and shoots with Space | Gifts launch enemy ships with the gifter's name that swoop at him (bigger gifts = tougher ships), and a hit costs a life. 100+ launches a mothership that fires at him. Taps send space junk that slows him. A ❤️ gift drops a shield. |
| BOSS FIGHT | shoots with Space | Chat *is* the boss, and the round's top gifter is its face. Every tap heals it +1 HP, and gifts heal it and fire at Colin. Type **GUARD** to switch to Colin's side for the round: your gifts throw him a shield (10+ diamonds = an extra life) and your taps hurt the boss. The boss starts stronger, fires faster and heals higher the more Colin has won lately (level 0–5 from his last 10 decided rounds, `/api/form`). |
| TUG OF WAR | cheers a side | Type 1 = PINK or 2 = BLUE. Taps pull small and gifts pull big. |
| BREAK COLIN | sits in the danger chair | Gifts fill a meter that cracks the screen. At 100% it shatters and the top gifter picks Colin's dare. |
| CHAT VOTE | reads the options | Type 1/2/3. If chat won, they pick his punishment; otherwise they pick the next game. The king's vote counts x3. |
| BATTLE (control page) | fights the TikTok battle | The game pauses. Every gift gets a shoutout and a Battle MVP board, and the MVP is crowned at the end. |

### On every screen

- **Gift moments:**
  - Small gifts float up with the @name.
  - 10–99 diamonds get a burst in the gift lane, the strip under the game (one at a time, so they never cover the game).
  - 100+ get a full-screen card.
  - 500+ **breaks Colin**, wherever he is in the game.
- **Throne:** the top gifter tonight wears the crown. Out-gifting them plays a "THRONE STOLEN" scene.
- **VIP memory:** lifetime diamonds per gifter are kept in `data/gifters.json`. The tiers are Fan 1+, Supporter 100+, Hero 1,000+ and Legend 10,000+. A Hero or Legend who joins gets a personal entrance.
- **Hook banner:** when nothing has happened for about 20s, a banner tells new viewers the cheapest way to play.
- **Voice:** off for good (Colin's call, 2026-12-11). The game makes no sound. `VOICE_ON` in `public/game/voice.js` brings it back.
- **Rules on screen:** while a game is on, the strip under the game shows its rules one line at a time.
- **Stats:** every round is appended to `data/rounds.jsonl`. The control page turns those rounds into the per-game table.

No gift ever buys a random chance at a prize. Every gift has a sure, visible result, which keeps the stream clear of TikTok's gambling rules.

### Trying it without being live

```bash
npm run fake
```

- This plays an endless made-up stream: 25 viewers, chats, taps, combos, a Legend who comes back, throne steals, quiet gaps for the hook banner, and so on.
- It writes only to `data/fake/`, so your real gifter memory is never touched.
- `FAKE_SPEED=2` plays twice as fast.
- `FAKE_PROFILE=whale|quiet|raid` changes the mood (default `normal`).

`npm test` runs the unit tests.

### Reading gift lines

Some gifts (like Rose) can be sent in a combo streak. While the streak is running you'll see `GIFT..` lines. When it ends, one final `GIFT` line has the real count. **Only count `GIFT` lines** when tallying diamonds, or streaks get counted twice.

### Disconnects

If the connection drops, it retries after 5s, then 10s, 20s and so on, up to 2 minutes between tries. A successful connection resets the wait.

### Rate limits (Euler Stream)

`tiktok-live-connector` signs its requests through a third-party service, Euler Stream. The free tier allows only a few new connections per minute. If you start and stop it a lot you'll see `Too many connections started, try again later`. The retry loop waits it out. For a higher limit, get a free API key at eulerstream.com and run:

```bash
SIGN_API_KEY=your-key TIKTOK_USER=someusername npm start
```

Don't turn on `enableExtendedGiftInfo`: it needs Euler's paid Business plan, and on the free tier it makes every connection fail.

### Known quirks (tiktok-live-connector 2.5.0)

- The event fields differ from the library's README. Handles are in `user.displayId`, chat text in `content`, gift info in `gift.name` / `gift.diamondCount`, and like counts in `count` / `total`. `src/listen.js` reads the real fields and falls back to the README names.
- `new TikTokLiveConnection(user)` with no options crashes, so always pass `{}`.
