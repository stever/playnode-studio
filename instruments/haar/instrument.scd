// The Haar: a synth of many voices with one LFO and one wide chorus over all of them. Its curves are measured from
// recordings of a real analogue synth, one control at a time (Andy Harman's, MIT licence: see NOTICES.md).
//
// A note is one voice: DCO (saw, pulse, sub, noise), VCF, VCA, envelope. What there is one of,
// the notes of a channel share, through four control buses found from the channel's own (`out`): the LFO, the time since
// the first key went down (its delay), the number of keys down, and the chorus's sweep. A note picks each up where the
// others have it and carries it on. Delays that sweep together add up to one delay of the sum, so a chorus in every note
// is one chorus.
{ |name, p|
	SynthDef(name, {
		var c = { |n| NamedControl.kr(n, p[n]) };
		// A slider's curve through what was measured at 0, 2.5, 5, 7.5 and 10: straight lines between them, in ratios.
		var curve = { |v, pts| LinSelectX.kr((v / 2.5).clip(0, 4), pts.log).exp };
		var line = { |v, pts| LinSelectX.kr((v / 2.5).clip(0, 4), pts) };
		var gate = \gate.kr(1), freq = \freq.kr(220), amp = \amp.kr(1), out = \out.kr(0);
		var bus = 1700 + ((out - 64).clip(0, 90) * 2), junk = 1699, first = Impulse.kr(0);
		var latch = { |b| Latch.kr(In.kr(b), first) };
		var down = gate > 0, others = latch.(bus + 2) > 0.5;
		var since, phase, lfo, depth, f, width, mode, src, env, gated, level, oct, cut, res, k, sig, sing, ch, tri, wet, hp, low;
		// The LFO never stops: a rounded triangle. On AUTO it comes in after the delay, counted from the first key of a
		// phrase; on MAN only while LFO TRIG is on.
		phase = (Sweep.kr(0, curve.(c.(\rate), [0.3, 0.84, 3.41, 11.65, 22.12])) + latch.(bus)).wrap(0, 1);
		ReplaceOut.kr(bus, phase);
		since = Sweep.kr(0, 1) + (latch.(bus + 1) * others);
		ReplaceOut.kr(Select.kr(down, [junk, bus + 1]), since);
		Out.kr(bus + 2, down);
		depth = Select.kr(c.(\lfoMan) > 0.5, [
			((since - line.(c.(\delay), [0, 0.064, 0.85, 1.2, 2.786])) / line.(c.(\delay), [0.001, 0.053, 0.188, 0.348, 1])).clip(0, 1),
			Lag.kr(c.(\lfoOn) > 0.5, 0.02)]);
		lfo = (((phase * 4 - 2).abs - 1) * 2.2).tanh / 2.2.tanh * depth;
		// The envelope. The decay takes as long whatever the sustain, as measured.
		env = EnvGen.ar(Env([0, 1, \sus.kr(p[\sus]) / 10, 0], [curve.(c.(\attack), [0.002, 0.033, 0.205, 0.635, 3.2]),
			curve.(c.(\decay), [0.012, 0.137, 1.42, 6, 22.5]), curve.(c.(\rel), [0.012, 0.137, 1.42, 6, 22.5])], [-1, -4.6, -4.6], 2), gate);
		gated = EnvGen.ar(Env([0, 1, 0], [0.0025, 0.0057], [-1, -3.9], 1), gate);
		level = Select.ar(K2A.ar(c.(\vcaGate) > 0.5), [env, gated]);
		// Gone once its level is, and the last of it out of the chorus.
		FreeSelf.kr(TDelay.kr(Select.kr(c.(\vcaGate) > 0.5, [Done.kr(env), Done.kr(gated)]), 0.012));
		// The DCO. The pulse is 50% at 0 and 95% at 10.
		f = freq * ((c.(\oct).round * 12) + c.(\transpose).round + c.(\tune) + (lfo * 2.22 * ((c.(\dcoLfo) / 10) ** 1.24))).midiratio;
		mode = c.(\pwmMode).round.clip(0, 2);
		width = 0.504 + (line.(c.(\pwm), [0, 0.05, 0.19, 0.327, 0.45]) * Select.ar(K2A.ar(mode), [K2A.ar(lfo * 0.5 + 0.5), DC.ar(1), env]));
		src = (Saw.ar(f) * (c.(\saw) > 0.5)) + (Pulse.ar(f, 1 - width) * 0.95 * (c.(\pulse) > 0.5))
			+ (Pulse.ar(f / 2, 0.5) * 0.92 * (c.(\subOn) > 0.5) * ((c.(\sub) / 10) ** 1.13))
			+ (OnePole.ar(WhiteNoise.ar, exp(-2pi * 5000 / SampleRate.ir)) * 0.62 * ((c.(\noise) / 10) ** 1.2));
		// The VCF: four poles, the slider 1.64 octaves a step, the envelope 14 octaves at 10 and 5.7 at 5, the keyboard an octave an octave.
		oct = ((c.(\cutoff) - 5) * 1.64) + (env * 14 * ((c.(\env) / 10) ** 1.3) * (1 - (2 * (c.(\envInvert) > 0.5)))) + (lfo * 3.3 * ((c.(\mod) / 10) ** 1.5))
			+ (c.(\kybd) / 10 * ((f / 261.63).max(0.01).log2));
		cut = (1110 * (2 ** oct)).clip(5, 20000);
		res = c.(\res);
		k = line.(res, [0, 0.75, 2.7, 3.5, 3.65]);
		sig = MoogFF.ar(src, cut, k);
		// Near the top the filter sings by itself, at its own frequency; what comes through it holds that down.
		sing = ((res - 8.6) / 0.9).clip(0, 1);
		sig = sig + (SinOsc.ar(cut) * (1.55 - (Amplitude.ar(sig, 0.005, 0.05) * 1.3)).clip(0, 1.55) * sing);
		sig = OnePole.ar((sig * 0.28).tanh * 3.57, 0.1);
		sig = sig * level * (c.(\vca) * 2).dbamp;
		// The high-pass, one pole at one of three places, or none.
		hp = c.(\hpf).round.clip(0, 3);
		sig = sig - (OnePole.ar(sig, exp(-2pi * Select.kr(hp, [252, 252, 555, 1174]) / SampleRate.ir)) * (hp > 0.5));
		sig = LeakDC.ar(sig, 0.9995) * amp * 0.23;
		// The chorus: the plain sound with a delay swept by a triangle, upside down on the right. I+II is a fast, narrow
		// sweep, the same on both sides.
		ch = c.(\chorus).round.clip(0, 3);
		phase = (Sweep.kr(0, Select.kr(ch, [0.513, 0.513, 0.863, 9.75])) + latch.(bus + 3)).wrap(0, 1);
		ReplaceOut.kr(bus + 3, phase);
		tri = (phase * 4 - 2).abs - 1;
		low = sig - OnePole.ar(sig, exp(-2pi * 50 / SampleRate.ir));   // (the delay line loses the lowest of it)
		wet = [tri, tri * Select.kr(ch > 2.5, [-1, 1])].collect { |t|
			LPF.ar(DelayC.ar(low, 0.01, K2A.ar(Select.kr(ch > 2.5, [0.003505 + (t * 0.001845), 0.0035 + (t * 0.0002)]))), 9000) };
		[\arp, \arpMode, \arpRange, \arpRate, \arpSync].do(c);   // the arpeggio's dials do nothing here: whoever plays the notes reads them (web/js/arp.js)
		Out.ar(out, Select.ar(K2A.ar(ch > 0.5), [sig ! 2, (sig * 1) + (wet * 0.71)]));
	})
}
