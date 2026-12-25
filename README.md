# Pitched

Pitched is daily ear training for Reddit, for musicians and non-musicians alike. Each day there are two short games, the same ones in every subreddit:

- **Memory**: listen to a short melody, then play it back on a piano keyboard from memory.
- **Tuning**: open the case to find the day's mystery instrument, and tune it by ear.

Each game is worth up to 2,000 points, and you get one attempt at each. A new puzzle is posted every day at 00:00 UTC. If you'd already started, you can still finish.

## Memory

1. Turn your sound on, open today's post and tap **Play**.
2. Tap **Start listening**. This locks your difficulty settings for today.
3. Listen up to three times. A short chord plays first to set the key.
4. Tap **I'm ready to play** (automatic after the third listen), then play all 8 notes. Every key you press counts, and there is no undo.

Each note is marked 🟩 (the right key), 🟨 (one or two keys away, or the right note in another octave) or 🟥 (wrong). Afterwards, **Play answer** and **Play mine** replay the melody and your attempt.

A perfect run is worth 1,000 points at 1.0x. Each mistake costs more than the last. Turn aids off in **Settings** (the sliders icon) to raise the multiplier:

| Setting        | What it does                                                      | When off  |
| -------------- | ----------------------------------------------------------------- | --------- |
| Key highlights | Keys light up as the melody plays                                 | +0.5x     |
| Sheet music    | The melody is written out as it plays                             | +0.3x     |
| Note names     | Note names appear as the melody plays                             | +0.2x     |
| Guide note     | With all three aids off, the first note is marked on the keyboard | No change |
| Key labels     | Note names printed on the keys (Auto, On or Off)                  | No change |

**Zen** is endless practice for Memory. Each short phrase plays once, then after a bar of silence you play it back. A phrase under 60% accuracy costs one of your three lives. Only your best run is kept.

## Tuning

1. Choose **Hard mode** if you want it: only the lowest string has a note to match, and points are doubled.
2. Tap **Open the case**. The clock starts and you see the instrument: a violin, viola, cello, double bass, bass guitar, electric guitar or acoustic guitar.
3. Drag a peg up or down to turn it. Tap a string to pluck it, and tap a note below to hear how it should sound.
4. Tap **Lock in my tuning** to stop the clock.

Strings are measured in cents, hundredths of a semitone. They're marked 🎯 (within 3), 🟩 (within 10), 🟨 (within 25) or 🟥 (further off).

Your score is 1,000 × accuracy × speed, doubled in hard mode. Speed is full for the first 7.5 seconds per string, then drops slowly to 0.4 at 4 minutes, so accuracy counts most.

## Sharing your result

After a game, tap **Share as a comment**. You can add your own words, and Pitched adds a small line underneath, like:

> ^(Pitched #12 | Tuning: Viola | Score: 1,104/2,000 | Average: 8¢ off | Time: 0:52 | Hard mode off | 🟩🎯🟩🟨)

With your own words, it's a comment on the post. Without any, it's a reply to the pinned scores comment. It comes from your Reddit account, only when you tap **Post comment**. **Join** joins the subreddit from your account. Both are optional, and Reddit may ask your permission first.

## Stats and leaderboards

Finishing either game keeps your daily streak, and both add to your lifetime points. The **Stats** tab has leaderboards for today's Memory and Tuning, all-time points and Zen. Each subreddit keeps its own.

## Playing without logging in

Anyone can play both daily games without a Reddit account. Nothing counts until you log in: no streak, points or leaderboard place. If you log in on the same browser afterwards, that day's games move to your account and keep your streak going, but they add no points or leaderboard place, since a logged-out player can try a puzzle more than once. Zen, sharing and Join need an account.

## Daily reminders

Once Reddit has approved Pitched for push notifications, the bell at the top turns on a daily reminder. If you haven't played by 6 pm where you are, Pitched sends one notification: "Play now to keep your 5-day streak going." At most one a day, and the bell turns it off again.

## Playing on a computer

In Memory, `A S D F G H J K L ;` are the white keys and `W E T Y U O P` the black keys. In Tuning, press Tab to reach a peg, then turn it with the arrow keys (hold Shift for bigger steps).

## For moderators

- Installing Pitched posts today's puzzle straight away, then a new one every day.
- Each new puzzle is pinned in place of the last one. To stop this, turn off **Pin the daily post** in the app's settings. Your other pinned posts are left alone.
- If you delete a daily post, Pitched won't repost it. To bring it back, use **Post today's Pitched** in the subreddit menu.
- Reminders are only sent to players who have played in your subreddit, and link to your subreddit's daily post.

## What Pitched stores

Only what the game needs, linked to your Reddit user ID and kept separately per subreddit: your settings, points, streaks and best Zen run, whether you used the Join button, the hour for your reminder if you turned it on, and your attempts and results (deleted after 30 days). Games played without logging in are kept under a random ID for 2 days, or until you log in. When Reddit no longer knows an account, all of its data is deleted.

## Help and policies

Something wrong? Tap **?** in the game, then **Report a problem**, or message the moderators of r/PitchedGame.

- [Privacy policy](https://github.com/SevereAneurysm/pitchedgame/blob/main/PRIVACY.md)
- [Terms](https://github.com/SevereAneurysm/pitchedgame/blob/main/TERMS.md)

Both are also in the game under **?**, with the licences of the libraries and fonts it uses.

## Development

Built with Devvit Web (React, Tailwind, Hono, Redis) and Tone.js.

- `npm run dev`: playtest on your test subreddit
- `npm run test:types`, `npm run lint`, `npm run test:unit`, `npm run build`: checks
- `npm run deploy`: upload a new version; `npm run launch`: submit for review
- `npx devvit settings set launchDate`: set the day of Pitched #1 in UTC, like `2027-01-05`. Until then, scores don't count.
- `npx devvit settings set puzzleSecret`: set a long random text, so every subreddit gets the same puzzles.

Set both before launch, then leave them alone.

- `npx devvit settings set reminders`: turns on streak reminders (the bell, and the hourly job that sends them). Push notifications are a gated Reddit beta: leave this off until Reddit has accepted Pitched and approved the wording in `src/server/core/reminders.ts`.

Fonts: Young Serif and Noto Music, both under the SIL Open Font License.
