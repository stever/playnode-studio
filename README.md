# Playnode Studio

A studio for making tracks that play on [Playnode](https://github.com/stever/playnode). It plays through the same
engine as Playnode does, [SuperSonic](https://github.com/samaaron/supersonic) (SuperCollider's scsynth compiled to
WebAssembly), so a track sounds here as it will there.

A track is made of sections, each with clips for its instruments. Notes are written in a pattern grid or a piano roll,
or recorded from the keyboard; every dial can be automated; and there is a mixer with an echo, a reverb and a desk.
Every step can be undone, also after the studio has been closed.

| Instrument | What it is |
|---|---|
| The Dunt | A drum machine of twelve analogue sounds, with a second kit, the Skelp, that has a ride and a crash |
| The Girn | A synth of one voice, for bass lines and leads, with a step sequencer |
| The Haar | A synth of many voices with a wide chorus |

| Effect | What it is |
|---|---|
| EQ | Low cut, two shelves, three bells and a high cut. Each band can move while another channel sounds |
| Compressor | For evening out a channel, or making it duck under another |
| The Threap | A tape echo with three heads and springs |
| The Kirk | A digital reverb: halls, plates, a chamber and a room |

They go on any channel, group or return track, or on the whole mix. A new track has The Threap on its echo return and The Kirk
on its reverb return.

**Save as audio…**, in the menu under a track's name, makes a WAV file of the whole track (24-bit, 48 kHz), faster than it
plays. It goes in the track's folder, in `audio/`, and never over one made before. Channels that are muted are left out;
solo makes no difference.

**Not here yet:** sending a track to Playnode.

## Getting the app

This is an early version. The apps for Linux, macOS and Windows are on the
[releases page](https://github.com/stever/playnode-studio/releases); where there is none there yet, run it from source, as below.

The apps are not signed with a developer certificate, so the first time one is opened:

- **macOS:** open the disk image (`arm64` for Apple silicon, `x64` for Intel) and drag Playnode Studio to Applications. Open it
  from there. The first time, macOS says **"Playnode Studio" Not Opened** and that Apple could not verify it:
  1. Press **Done**, not "Move to Bin".
  2. Open **System Settings → Privacy & Security**, and scroll down to Security.
  3. Beside the line about Playnode Studio press **Open Anyway**, and confirm. The button is there for about an hour after the
     first try.

  This is once for each version.
- **Windows** may say it protected your PC. Press "More info", then "Run anyway".
- **Linux:** make the AppImage executable (`chmod +x`), then run it.

## Where tracks are kept

In `Playnode Studio`, in your documents folder: a folder for each track, of plain JSON and Markdown files. Set
`STUDIO_DIR` to keep them somewhere else. A track's `2-studio/studio.json` may be changed by hand while it is open:
the studio notices, loads it again, and the change can be undone.

## Licence

Playnode® Studio is free software under the GNU Affero General Public License, version 3 or later (see
`LICENSE`). The work of others that it includes is listed in [`NOTICES.md`](NOTICES.md).

"Playnode" is a registered trade mark of Steven Robertson. The licence covers the code, not the name or the logo:
see [`TRADEMARKS.md`](TRADEMARKS.md).

## Running it from source

It needs Node 22.12 or later, and nothing else.

```bash
npm ci
npm start        # for a browser, at http://127.0.0.1:8379 (PORT changes that)
npm run app      # or in a window of its own
npm test
```

It listens on your own machine only, and answers no page but its own.

## Building the app

```bash
npm run dist
```

makes the app for the system it is run on, in `dist/`:

| On | Makes |
|---|---|
| Linux | An AppImage, and the same program in a `.tar.gz` |
| macOS | A disk image for Apple silicon and one for Intel |
| Windows | An installer, and a portable `.exe` that runs without installing |

`node tools/check-app.js` then starts that app, makes a track in it and sees that it sounds.

## Making a release

Nothing is built or released by itself. For a new version:

1. `npm version 0.2.0 --no-git-tag-version` (the number you want), which writes it in `package.json` and `package-lock.json`.
2. Say what is new in `CHANGELOG.md`, under `## 0.2.0`. `npm test` fails while there is nothing there.
3. Commit and push that to `main`.
4. On GitHub: Actions, "Release", "Run workflow". It builds and checks the app on Linux, macOS and Windows, and makes a
   draft release with the files, their checksums and that part of the change log. Run again before it is published, it
   replaces the files on the draft.
5. Try the files, then press "Publish release" on the draft. That makes the tag, `v0.2.0`; a version that has one is not
   built again.

Versions are `major.minor.patch`. While the first is 0, a new minor version may change how things work, and a patch only mends.

## Instruments

An instrument is a folder in `instruments/`. Only those named in `instruments/approved.json` may be there, and only the
effects it names may be in `effects/`: the studio does not start, and the tests and the build fail, if there is any other.
Steven Robertson approves each one before it is brought in.

`instrument.json` is its card (its name, its dials and where they start, its starting sounds), `instrument.scd` its
circuit in SuperCollider, and `synthdefs/` the circuit compiled, which is what the studio plays. The mixer's synths, and
those the page listens with, are in `synths/` in the same way, and the effects in `effects/`. After a change to any of
them run `tools/compile`, which needs SuperCollider. Nothing else does.
