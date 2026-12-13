# Start-of-stream checklist (Chat vs Colin)

## 30 minutes before

1. Open Terminal and run `cd ~/stream-engine && git pull`.
2. Practice for 2 minutes with no account: `npm run fake`, then open http://localhost:4370 in Chrome and click once. Play one round and stop it with `Ctrl+C`.

## Going live

3. Start the game, even before you are live, because it waits for you: `TIKTOK_USER=colinandskyler npm start`
   - Leave this Terminal open for the whole stream. Gifts are logged there.
   - `OFFLINE ... Checking again in 60s` is normal until you go live.
4. In Chrome, open **http://localhost:4370** and **click once on the game**.
5. In a second tab or window, open **http://localhost:4370/control.html**. It's for Next game, Battle on/off and Pause.
6. In TikTok LIVE Studio:
   - The scene is portrait (9:16).
   - Add a **Window capture** of the Chrome window with the game in it, not a link source.
   - Stretch it to fill the whole canvas.
   - **Camera:** put your camera source **on top of** the game, over the empty **COLIN CAM** box in the bottom right. The box matches LIVE Studio's big camera size (left 774, top 1363). If you use the smaller size (left 841, top 1483), turn on **📷 Small cam** on the control page.
7. Go LIVE in Studio.
8. Click the game window again so it has the keyboard focus. The arrows/WASD move and Space shoots. **The keys only work while the Chrome game window is the active window.**
9. Within a minute, the Terminal should show `connected to @colinandskyler`, then CHAT / LIKE / JOIN lines. Taps should show on the game.

## During the stream

- A **TikTok battle**: press ⚔️ Battle mode on the control page, and press it again afterwards.
- If you need a break, press Pause on the control page.
- **If it freezes or the screen goes blank:** reload the game tab (`Cmd+R`) and click it once. Scores reset, but lifetime gifter memory is kept.
- **If the Terminal shows errors or disconnects,** leave it alone. It reconnects by itself within 2 minutes.

## After the stream

- Stop the game with `Ctrl+C` in the Terminal.
- The control page shows diamonds per minute for each game. Use it to decide which games to keep.
