# stream-engine

Listens to a TikTok LIVE and logs every chat, gift, like, follow and join to the console with a timestamp. This is the event feed the on-stream tool will be built on.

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
