/* global currentTime */
// steadyclock.js — runs in the audio thread of a track being saved as audio (export.js), before the engine does. The engine sets its notes'
// clock by the computer's, and fades in after a wait, taking it for a gap in the sound. Here time is what has been worked out and not
// what has passed, so the clock it reads goes by that.
const start = Date.now(), from = currentTime;
Date.now = () => start + (currentTime - from) * 1000;
