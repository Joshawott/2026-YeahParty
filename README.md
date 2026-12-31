# 2026-YeahParty: Jingle Jeopardy

A Christmas quiz game: board on the TV, buzzers on everyone's phone, and full controls on the host's phone.

## Run it

1. Install [Node.js](https://nodejs.org) (version 20 or newer) on the computer plugged into the TV.
2. Double-click `start-windows.bat` or `start-mac-linux.command`. If your Mac blocks the file, open Terminal in this folder and run `npm install`, then `npm start`.
3. In the window that opens, scan the code with the **host's** phone. Keep that code private, because it unlocks the answers.
4. On the computer, open `http://localhost:3000/tv`, click once for sound, and press F for full screen.
5. Guests scan the code on the TV.

Keep that window open and the computer awake. Closing it takes the game offline.

**Links.** `npm start` (and the double-click files) asks Cloudflare for a free temporary public address, so guests can join on Wi-Fi or mobile data without anyone needing an account. While it's running, anyone with the address can join. The address changes each time you start the game, so don't send it out ahead of time. If it can't get one, it uses your Wi-Fi address and guests need to be on the same Wi-Fi. If phones can't reach it then, allow Node.js through the computer's firewall. To stay on Wi-Fi only, run `npm run local`.

**Restarting.** Scores, players and drawings are saved in `data/` and come back when you start again. Phones reconnect by themselves on Wi-Fi. If the public address changed, guests scan the new code and enter the same name to get their score back.

## Or run it online with Render

1. Sign in at [render.com](https://render.com) with GitHub.
2. Choose New, then Blueprint, and pick this repository.
3. When it asks for `HOST_PIN`, make up a private number of 6 or more digits.
4. When it's live, open the site's address with `/tv` on the end on the TV, and `/host` on the host's phone.

Free plans sleep when idle, so open the site a few minutes early. A restart or new deploy there erases scores and edited clues: download your clues from the editor first, and use Load file to bring them back.

## Clues

Open the editor from the host's phone (More tab) or the address in the window. Changes apply to the next game you start. Each clue can have a picture, a sound (you start it from the host's phone) and an answer picture that appears with the answer. Download keeps a copy with all of them inside, and Load file brings it back on any computer.

## Fixing mistakes mid-game

- **Undo**, at the top of the host's phone, reverses the last tap.
- **More → Contingency board editor** reverses any boxes from any point in the game. Pick them, check the score changes, and they go back on the board with their points reversed.

## Music

The Final music is an original 30-second tune. To use your own, save it as `public/audio/think.mp3`.

## House rules

They're all at the top of `lib/game.js`: 5 seconds to buzz, 10 to answer, 30 for Final, half a second of lockout for buzzing early.

- Teams share one score, one Final bet and one Final answer. After a miss, the whole team sits out that clue.
- In Final, everyone can bet up to their score or $3,000, whichever is higher.
- The first buzz to reach the computer wins.

Run the rule tests with `npm test`.
