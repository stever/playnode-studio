// The Girn: a synth of one voice, for bass lines and leads. One oscillator with a sub oscillator and noise, a filter, one
// envelope, an LFO and a glide. Its curves are worked out from the values of an analogue circuit's parts (some are given
// in brackets below) and, for the filter, from others' published measurements: see NOTICES.md.
//
// There is one voice. The first note's synth is that voice, and lives until the last key
// is up and the sound gone; a note that comes while it lives is only a key: it hands over its pitch and its own dials
// through control buses found from the channel's (`out`). So the oscillator, the filter and the envelope run on from note
// to note, without a break. Each new synth goes before the older ones, so that within one block the newest key speaks
// first and the voice last. Should the voice be killed, a key that is down takes its place.
//
// A `slideFrom` below 0 is a step tied to the one before: it glides from there and does not start the envelope again.
{ |name, p|
	SynthDef(name, {
		var c = { |n| NamedControl.kr(n, p[n]) };
		var dials = [\tune, \rate, \lfoWave, \vib, \range, \pw, \pwmMode, \pulse, \saw, \sub, \subMode, \noise, \cutoff, \res, \env, \mod, \kybd,
			\vcaGate, \gateMode, \attack, \decay, \sus, \rel, \volume, \porta, \portaMode, \transpose, \keyShift];
		var gate = \gate.kr(1), freq = \freq.kr(110), amp = \amp.kr(1), slideFrom = \slideFrom.kr(0), out = \out.kr(0);
		var mine = [freq, amp, slideFrom] ++ dials.collect(c), junk = 3950;
		var bus = 4000 + (((out - 64) / 2).clip(0, 90) * 40);   // phase, alive, keys down, spoken, new keys, level, pitch, random; then what the key says, and how long it has been down
		var first = Impulse.kr(0), dur = ControlDur.ir, down = gate > 0;
		var log2 = { |x| x.max(1).log2 };
		// A logarithmic pot: 15% of the way round by the middle.
		var taper = { |v| ((v * 0.347).exp - 1) / 31.1 };
		var age, lead, alive, dead, voice, keys, spoken, wins, vals, v, news, isNew, any, legato, trig, off, lfoMode, onA, offA, held, begun;
		var hz, phase, wrap, tri, lfo, key, moved, glide, from, pitch, f, start, attTau, attTime, tOn, tOff, env, envAt, level, gated, last;
		var width, src, cut, res, k, sig, sing;

		// ---- the keys and the one voice ----
		alive = In.kr(bus + 1);              // (set to 1 by the voice each block; counted up by the keys, so that a voice that has gone shows)
		dead = alive > 60;
		voice = (Latch.kr(alive < 0.5, first) + (PulseCount.kr(dead) > 0)) > 0.5;
		keys = In.kr(bus + 2) + down;
		spoken = In.kr(bus + 3);
		// GATE+TRIG: the last key counts, and of keys pressed together the highest. GATE and LFO: the lowest.
		age = Sweep.kr(0, 1); lead = In.kr(bus + 39) - age;
		wins = down * ((spoken < 0.5) + Select.kr(c.(\gateMode).round > 0.5, [
			(lead > 0.003) + ((lead.abs <= 0.003) * (freq > In.kr(bus + 8))), freq < In.kr(bus + 8)]) > 0.5);
		ReplaceOut.kr(Select.kr(wins, [junk, bus + 39]), age);
		ReplaceOut.kr(Select.kr(wins, [junk, bus + 8]), mine);
		vals = Select.kr(wins, [In.kr(bus + 8, mine.size), mine]);
		v = { |n| vals[dials.indexOf(n) + 3] };
		news = In.kr(bus + 4) + (first * (1 - voice));
		ReplaceOut.kr(bus + 2, keys * (1 - voice));
		ReplaceOut.kr(bus + 3, max(spoken, wins) * (1 - voice));
		ReplaceOut.kr(bus + 4, news);
		isNew = ((Changed.kr(news) + first) > 0) * voice;
		any = keys > 0.5; legato = keys > 1.5;

		// ---- the LFO, a triangle that never stops, 0.1 to 30 Hz (VR10 100kA); a key starts it again where it repeats the envelope ----
		lfoMode = v.(\gateMode).round > 1.5;
		hz = 30 * (taper.(v.(\rate)) + 0.0033);
		phase = Phasor.kr((isNew * lfoMode) + first, hz * dur, 0, 1, Latch.kr(In.kr(bus), first) * (1 - lfoMode));
		wrap = (HPZ1.kr(phase) < 0) * (1 - first);
		tri = 1 - ((phase * 4 - 2).abs);
		last = Latch.kr(WhiteNoise.kr, wrap + (first * (In.kr(bus + 7).abs < 1e-9)));
		last = Select.kr((PulseCount.kr(wrap) > 0) + (In.kr(bus + 7).abs < 1e-9) > 0.5, [Latch.kr(In.kr(bus + 7), first), last]);
		lfo = Select.kr(v.(\lfoWave).round.clip(0, 3), [tri, (phase < 0.5) * 2 - 1, last, WhiteNoise.kr]);

		// ---- pitch: the key, 1 V an octave, through the portamento (2 M and 0.33 uF at most) ----
		key = log2.(vals[0]) + v.(\transpose).round + (v.(\keyShift).round / 12);
		moved = (Changed.kr(key) + isNew) > 0;
		glide = Select.kr(v.(\portaMode).round.clip(0, 2), [0, legato + (1 - isNew) > 0, 1]) * (In.kr(bus + 6) > 0.1);
		from = Select.kr((vals[2].abs > 0) * isNew, [Select.kr(glide, [key, In.kr(bus + 6)]), log2.(vals[2].abs) + v.(\transpose).round + (v.(\keyShift).round / 12)]);
		pitch = key + ((Latch.kr(from, moved) - Latch.kr(key, moved)) * (Sweep.kr(moved, 1).neg / (0.66 * taper.(v.(\porta))).max(0.0002)).exp);
		f = 2 ** (pitch + (v.(\range).round.clip(0, 3) - 1) + (v.(\tune) / 24) + (lfo * 1.33 * taper.(v.(\vib))));
		f = f.clip(4, 14000);

		// ---- the envelope: 4.7 uF through 1 M pots; the attack aims past the top, all four from wherever it stands ----
		trig = any * ((isNew * (((v.(\gateMode).round < 0.5) * (vals[2] >= 0)) + (1 - legato) > 0.5)) + (lfoMode * wrap) + (HPZ1.kr(any) > 0)) > 0;
		off = (HPZ1.kr(any) < 0) + ((1 - any) * first) > 0;
		start = Latch.kr(In.kr(bus + 5), trig + off).clip(0, 1);
		attTau = 0.0013 + (4.7 * taper.(v.(\attack)));
		// The level a stage starts from is held at audio rate (a Phasor that only jumps), one for the attack and one for the
		// release: a control-rate number slides to its new value over a block, which cut the sound at every key let go: a click.
		held = { |t| Phasor.ar(t, 0, 0, 2, start) };
		envAt = { |on, away, ny, start, left|
			attTime = attTau * ((1.8 - start) / 0.8).log;
			Select.perform(if(on.rate == \audio) { \ar } { \kr }, ny, [
				left * (away.neg / (0.001 + (4.7 * taper.(v.(\rel))))).exp,
				Select.perform(if(on.rate == \audio) { \ar } { \kr }, on < attTime, [
					Lag.kr(v.(\sus) / 10, 0.01) + ((1 - Lag.kr(v.(\sus) / 10, 0.01)) * ((on - attTime).max(0).neg / (0.001 + (4.7 * taper.(v.(\decay))))).exp),
					1.8 - ((1.8 - start) * (on.neg / attTau).exp)])]) };
		tOn = Sweep.kr(trig, 1); tOff = Sweep.kr(off, 1);
		onA = Sweep.ar(K2A.ar(trig), 1); offA = Sweep.ar(K2A.ar(off), 1);
		begun = K2A.ar(PulseCount.kr(any) > 0);
		env = envAt.(onA, offA, (onA <= offA) * begun, held.(K2A.ar(trig)), held.(K2A.ar(off))).clip(0, 1);
		level = envAt.(tOn + dur, tOff + dur, any, start, start).clip(0, 1);   // where it will stand when the next block begins
		gated = LagUD.ar(K2A.ar(any), 0.004, 0.011);
		// Gone once every key is up and the sound with it.
		FreeSelf.kr(Select.kr(voice, [1 - down, (1 - any) * (Select.kr(v.(\vcaGate) > 0.5, [level, A2K.kr(gated)]) < 0.0003) * (tOff > 0.012)]));
		[Select.kr(voice, [bus, junk]), bus + 1, bus + 5, bus + 6, bus + 7].do { |b, i|
			ReplaceOut.kr(Select.kr(voice, [junk, bus + [0, 1, 5, 6, 7][i]]), [phase,
				1 - ((1 - any) * (Select.kr(v.(\vcaGate) > 0.5, [level, A2K.kr(gated)]) < 0.0003) * (tOff > 0.012)), level, pitch, last][i]) };
		ReplaceOut.kr(Select.kr(voice, [bus + 1, junk]), Select.kr(dead, [alive + 1, 1]) * (alive > 0.5));

		// ---- the VCO and the source mixer (820k, 470k, 680k, 150k) ----
		width = 0.5 - (0.045 * v.(\pw) * Select.ar(K2A.ar(v.(\pwmMode).round.clip(0, 2)), [K2A.ar(lfo * 0.5 + 0.5), DC.ar(1), env]));
		src = (Pulse.ar(f, width) * 0.87 * v.(\pulse) / 10) + (Saw.ar(f) * v.(\saw) / 10)
			+ (Select.ar(K2A.ar(v.(\subMode).round.clip(0, 2)), [Pulse.ar(f / 2, 0.5), Pulse.ar(f / 4, 0.5), Pulse.ar(f / 4, 0.25)]) * 0.75 * v.(\sub) / 10)
			+ (WhiteNoise.ar * 0.62 * v.(\noise) / 10);

		// ---- the VCF: four equal poles, 1.25 octaves a step, singing at 268 Hz with FREQ in the middle ----
		cut = 268.4 * (2 ** (((v.(\cutoff) - 5) * 1.2464) + (env * 0.74 * v.(\env)) + (lfo * 3 * taper.(v.(\mod))) + (v.(\kybd) / 10 * (pitch - 6.031))));
		cut = cut.clip(7, 18000);
		res = v.(\res).clip(0, 10);
		k = LinSelectX.kr(res / 2.5, [0, 1.23, 2.41, 3.72, 3.9]);
		sig = MoogFF.ar((src * 0.7).tanh / 0.7, cut, k) * LinSelectX.kr(res / 2.5, [1, 1.45, 1.68, 2.02, 2.4]);   // (part of the low end lost is made up)
		// From about 8 it sings by itself; what comes through holds that down.
		sing = LinSelectX.kr((res - 8).max(0) * 2, [0, 0.62, 0.74, 0.81, 0.88]);
		sig = sig + (SinOsc.ar(cut) * (1 - (Amplitude.ar(sig, 0.005, 0.05) * 0.8)).max(0) * sing);
		sig = (sig * 0.3).tanh / 0.3;

		sig = sig * Select.ar(K2A.ar(v.(\vcaGate) > 0.5), [env, gated]) * ((v.(\volume) / 10) ** 1.5) * Lag.kr(vals[1], 0.003);
		[\arp, \arpMode, \arpSync].do(c);   // the arpeggio's dials do nothing here: whoever plays the notes reads them (web/js/arp.js)
		Out.ar(out, LeakDC.ar(sig * voice * 0.42, 0.9995) ! 2);
	})
}
