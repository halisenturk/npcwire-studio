# NPCWire Studio: a video studio that fits on a laptop

The [NPCWire](https://npcwire.com) social accounts answer the questions GTA 6 players ask, in about half a minute.
Each video, voice included, is produced **by my home server from two text files**. The voice is synthetic. All production tools are
free; the only subscription is Claude Code. I choose the direction, approve the rules and post on TikTok and Instagram myself.

> **Built with Claude Code.** I run the pipeline with an AI coding assistant: it writes and runs the code under rules I set and
> approve. **Replies to comments are automated** ([how](#5-comments-the-evening-round)).

This repository is a **showcase**: how the whole system works, and real pieces of it. The full pipeline stays private.

| | |
|---|---|
| Started | 20 November 2026 |
| Pace | 2 videos a day, 3 during the holidays |
| Views | ~520,000 in 35 days, all platforms (25 December 2026) |
| One video | ~30 s, 1,600–1,900 frames, 60 fps |
| Platforms | TikTok, YouTube, Instagram, Facebook, Threads |
| Tools | Node.js, resvg, sharp, ffmpeg, Qwen3-TTS (Kokoro as fallback), Whisper, official platform APIs |

## The loop

```mermaid
flowchart LR
  R["1 Trend radar<br/>what is rising?"] --> C{"2 Three sources<br/>agree?"}
  C -- no --> X["No video"]
  C -- yes --> S["3 Studio<br/>two text files → video"]
  S --> P["4 Publish<br/>APIs and phone"]
  P --> K["5 Comments<br/>evening round"]
  K --> M["6 Scorecard<br/>24 h, 72 h, 7 days"]
  M --> R
```

## 1. Trend radar: what is rising now

The first version of the research looked at total views, so it kept finding what had been big at launch. The radar runs every day
before planning and asks four questions instead:

| Question | How |
|---|---|
| Which new videos beat their own channel? | A watch list of channels. Each recent video is compared with the **median of its channel**, so a small channel's hit counts as much as a big one's |
| What is growing fastest? | Short videos of the last three days, by **views per hour** |
| What did people start typing? | A daily snapshot of search suggestions, compared with the day before |
| What brings people to us? | Our own search terms, the last three days against the week before |

A named character or mission that shows up here moves to the front of the queue. → [`samples/trend-radar.mjs`](samples/trend-radar.mjs)

## 2. No agreement, no video

The answer must be the same in **three independent sources**. If they contradict each other, the topic is dropped, even when it is popular.
Some rising topics were never made for that reason.

## 3. The studio: two text files in, one video out

```mermaid
flowchart LR
  F["decision.json + voice.json"] --> TTS["Qwen3-TTS<br/>voice lines"]
  TTS --> W["Whisper listens<br/>to each line"]
  W -- too different --> TTS
  W -- ok --> R["Frame renderer<br/>SVG → resvg, worker threads"]
  R --> FF["ffmpeg<br/>frames + voice + effects"]
  FF --> QA["Frozen-frame check"]
```

**Every frame is a calculation.** There is no editing software. For each moment the program answers one question: *what should be on
screen at second t?* It writes an SVG, turns it into pixels, moves on. No frame depends on the previous one, so the CPU's worker
threads render in parallel. The server's GPU is too weak, so the CPU does everything: the voice takes 4–11 minutes, the video about 4.

**The "decision screen".** The most-watched videos ask a choice: spare or kill, accept or refuse. The screen itself became that choice:
two torn halves, each option always in the same colour. A video is described like this:

```json
{ "a": { "word": "KILL",  "end": "CASH" },
  "b": { "word": "SPARE", "end": "CAR" },
  "scenes": [
    { "side": "mid" },
    { "side": "b", "notif": { "from": "Felipe", "body": "Left you his car" } }
  ] }
```

**The voice checks itself.** The speech model sometimes swallows a name or adds a word. A second model (Whisper) listens to every line
again and compares it with the script. Lines that are not similar enough are flagged and read again.

**Captions come for free.** The text of the voice lines is cut into short pieces and timed to the audio, for people who watch without sound.

→ [`samples/decision.mjs`](samples/decision.mjs), [`samples/voice-check.py`](samples/voice-check.py)

## 4. Publishing

YouTube and Threads go out through their official APIs. TikTok and Instagram are posted by hand from my phone: the server sends the
finished file straight to it over the [private network](https://github.com/halisenturk/homelab).

"Scheduled" does not mean "published", so recent posts are read back from the APIs. Before a retry, the first attempt is checked too:
nothing is posted twice. For the posts that depend on me, a check runs near the planned time and pings my phone.

## 5. Comments: the evening round

Around 19:00 the assistant opens the accounts, reads the new comments and answers briefly. It is automated, and it has rules I wrote:

- every comment gets an answer, including criticism and single emojis;
- answers are short;
- **it never deletes or hides a comment**: that would need my approval.

## 6. Scorecard: judge every post at the same age

Views after "a few days" cannot be compared. Every post is therefore measured at **24 hours, 72 hours and 7 days**. The counters are
read about twice a day, so the value is interpolated between two readings, and left empty when they are too far apart.
No verdict before 72 hours. → [`samples/scorecard.mjs`](samples/scorecard.mjs)

## What I learned (measured on this account, in this period)

- **The topic decides, not the packaging.** A clear choice in a named mission, covered for the first time, did about 30× better than a
  generic tip. The launch month explains a large part of it: in December the gap was 7×, on six posts only.
- **83% of TikTok views come from search.** People don't stumble on these videos, they look for them.
- **Photos beat video** in TikTok's feed: median 549 against 216.
- **Patience.** Search-driven videos grow on day two and three; one went from 264 to 8,394 views.

| Experiment | Result | Decision |
|---|---|---|
| With voice or silent | 4,658 against 3,163 views, four videos each | Always with voice |
| Background music on YouTube | No clear trend | No music |
| Four posts a day | No more views per post in the feed | Back to two (three for the holidays, when new players are expected) |

Small samples: they give a direction, not a proof.

## What went wrong

- **Four days of posts that never went out.** The platform was waiting for an account verification and said so nowhere.
  → Every post is checked after sending. *Check the result, not the promise.*
- **A format condemned too early.** The first day looked bad, so it "didn't work". → The 72-hour rule. *Know how long a number takes to ripen.*
- **Total views went down.** Impossible: the counter only read the last 100 posts, and post 101 had just arrived. → It reads them all.
  *A strange number? Suspect the instrument first.*
- **A phone that refused the videos.** One cause was audio at 96 kHz, now 48. *The last link of the chain is the phone: test there too.*
- **One line that hid a folder.** A `.gitignore` rule was too wide, so the scripts had never been in Git and the measurements were not in the
  nightly backup. I found it while writing this documentation. *Explaining what you built is a check as well.*

## Code samples

| File | What it shows | Tested here |
|---|---|---|
| [`samples/trend-radar.mjs`](samples/trend-radar.mjs) | Videos that beat their own channel's median, official YouTube API | with a fake API |
| [`samples/scorecard.mjs`](samples/scorecard.mjs) | Views at 24 h / 72 h / 7 days from irregular readings | runs its own checks |
| [`samples/decision.mjs`](samples/decision.mjs) | The renderer: frame-by-frame SVG in worker threads → resvg → ffmpeg. Dense production code, shown as is; needs the private media folder to run | syntax only |
| [`samples/voice-check.py`](samples/voice-check.py) | Whisper (faster-whisper, CPU) transcribes each synthetic line and compares it with the script; exit code 1 if one is too different | syntax only |

The radar and the scorecard are rewritten for readability from the production scripts.

## En français

Un studio vidéo sans logiciel de montage : à partir de deux fichiers texte, mon serveur calcule chaque image, produit une voix de synthèse et la fait
réécouter par un second modèle. Un radar repère les sujets qui montent, trois sources doivent être d'accord, et chaque publication est
mesurée au même âge. Les réponses aux commentaires sont automatisées, selon des règles que j'ai écrites.

## License

Code in `samples/` is MIT-licensed. The NPCWire name, the videos, texts and the game images are not covered.

Unofficial fan project. Not affiliated with Rockstar Games or Take-Two Interactive.
