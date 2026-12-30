# Changes

What is new in each release of Playnode Studio, the newest first. A release's own page has the part under its version.

## 0.1.0

The first release. It is an early version: a later one may change how things work, so keep a copy of the tracks that matter to you.

- **Making tracks:** sections and clips, a pattern grid and a piano roll, chords and scales, recording from the keyboard, automation, a mixer with groups and two return tracks, and an undo history that is kept with the track.
- **Instruments:** The Dunt (drum machine, with The Skelp as a second kit), The Girn (bass and lead synth, with a step sequencer) and The Haar (synth of many voices, with a wide chorus).
- **Effects:** EQ, Compressor, The Threap (tape echo) and The Kirk (reverb).
- **Save as audio:** the whole track as a WAV file.

Not here yet: sending a track to Playnode.

### Opening it the first time

The apps are not signed with a paid developer certificate, so macOS and Windows warn about them.

- **macOS:** open the disk image (`arm64` for Apple silicon, `x64` for Intel) and drag Playnode Studio to Applications. Open it
  from there. The first time, macOS says **"Playnode Studio" Not Opened** and that Apple could not verify it:
  1. Press **Done**, not "Move to Bin".
  2. Open **System Settings → Privacy & Security**, and scroll down to Security.
  3. Beside the line about Playnode Studio press **Open Anyway**, and confirm. The button is there for about an hour after the
     first try.

  This is once for each version.
- **Windows:** if it says it protected your PC, press **More info**, then **Run anyway**.
- **Linux:** make the AppImage executable (`chmod +x`), then run it.
