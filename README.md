# Pitched

Pitched is daily ear training for Reddit, whether you're a musician or not. There are two short games each day, the same ones in every subreddit:

- **Memory**: listen to a short melody, then play it back on a piano from memory.
- **Tuning**: open the case to find the day's mystery instrument, then tune it by ear.

Each game is worth up to 2,000 points, and you get one go at each. A new puzzle comes out every day at 00:00 UTC. If you've started one by then, you can still finish it.

## Memory

1. Turn your sound on, open today's post and tap **Play**.
2. Tap **Start listening**. You can't change your difficulty settings after this.
3. Listen up to three times. The chord at the start tells you the key.
4. Tap **I'm ready to play**, then play all 8 notes. Every key you press counts!

Each note gets a 🟩 (the right key), 🟨 (one or two keys away, or the right note in another octave) or 🟥 (wrong).

A perfect run is worth 1,000 points, and each mistake costs more than the one before. To raise your multiplier, turn off some aids in **Settings**:

| Setting        | What it does                                              | When off  |
| -------------- | --------------------------------------------------------- | --------- |
| Key highlights | Keys light up as the melody plays                         | +0.5x     |
| Sheet music    | The melody is written on a staff as it plays              | +0.3x     |
| Note names     | The name of each note shows up as it plays                | +0.2x     |
| Guide note     | With all three off, the first note is marked on the piano | No change |
| Key labels     | Note names printed on the keys                            | No change |

**Zen** is endless practice. Each short phrase plays once, you wait a bar, then you play it back. Get less than 60% right and you lose one of your three lives.

## Tuning

1. Want a challenge? In **Hard mode** you only get a note for the lowest string, but your points are doubled.
2. Tap **Open the case**. The clock starts, and you'll see which of seven instruments you've got.
3. Drag a peg up or down to turn it, tap a string to pluck it, and tap a note below to hear how it should sound.
4. Tap **Lock in my tuning** to stop the clock.

Each string gets a 🎯 (within 3 cents), 🟩 (within 10), 🟨 (within 25) or 🟥 (further off). A cent is a hundredth of a semitone.

Your score is 1,000 × accuracy × speed. Speed is full for the first 7.5 seconds per string, then drops slowly to 0.4 at 4 minutes, so accuracy matters most.

## After a game

- **Streak**: finish either game each day to keep it going.
- **Share**: **Post my score** shares it in the comments, and **Add a message** lets you say something first. It never gives the puzzle away:

  > ^(Pitched #12 | Tuning | Score: 1,104/2,000 | Average: 8¢ off | Time: 0:52 | Hard mode off | 🟩🎯🟩🟨)

  A score on its own goes under the pinned scores comment. With a message, it gets its own comment. It comes from your Reddit account, and only when you tap.

- **Join**: joins the subreddit, so new puzzles show up in your feed.
- **Practise it**: play the same puzzle as many times as you like, even on days you missed. It never changes your score.

The **Stats** tab has leaderboards for each game, all-time points and Zen. The most points win, and the faster player wins a tie. Each subreddit has its own.

## Without logging in

You can play everything, but nothing counts until you log in. When you do, that day's games come with you, even if you're halfway through one.

## Reminders

Tap the bell to get a nudge when your streak is about to end. It's one a day at most, and never at night. You'll only see the bell once Reddit has approved Pitched for notifications.

## On a computer

In Memory, `A S D F G H J K L ;` are the white keys and `W E T Y U O P` are the black keys. In Tuning, press Tab to select a peg and use the arrow keys to turn it (hold Shift for bigger turns).

## For moderators

- Pitched posts a puzzle as soon as you install it, then a new one every day.
- Each new puzzle is pinned in place of the last. To stop that, turn off **Pin the daily post** in the app's settings. Your other pinned posts stay as they are.
- If you delete a daily post, Pitched won't post it again. To get it back, use **Post today's Pitched** in the subreddit menu.

## Help and policies

Something not working? Tap **?** in the game, then **Report a problem**, or message the moderators of r/PitchedGame.

To delete your data, tap **?**, then **Delete my data**. Deleting your Reddit account does it too. The details are in the [privacy policy](https://github.com/SevereAneurysm/pitchedgame/blob/main/PRIVACY.md) and [terms](https://github.com/SevereAneurysm/pitchedgame/blob/main/TERMS.md). Both are in the game under **?** too.

## Development

Built with Devvit Web (React, Tailwind, Hono, Redis) and Tone.js.

- `npm run dev`: playtest on your test subreddit
- `npm run test:types`, `npm run lint`, `npm run test:unit`, `npm run build`: checks
- `npm run deploy`: upload a new version; `npm run launch`: submit for review

Settings, each set with `npx devvit settings set <name>`:

- `launchDate`: the day of Pitched #1 in UTC, like `2027-01-05`. Until then, scores don't count.
- `puzzleSecret`: some long, random text, so every subreddit gets the same puzzles.
- `reminders`: turns on the bell. Leave it off until Reddit has approved Pitched for push notifications, and the wording in `src/server/core/reminders.ts`.

Set the first two before launch, then leave them alone.

Fonts: Young Serif and Noto Music, both under the SIL Open Font License.
