// The Dunt: a drum machine of twelve voices, each worked out as the analogue circuit that would make it. Nothing is
// recorded. `conga` on the toms, `claves` on the rim and `maracas` on the clap (0 or 1) are read when a hit starts.
// The cowbell, the cymbal and the hats are each one bank of oscillators behind one gate: a new hit ends the last, and a
// closed hat ends an open one that is already sounding. On the same step both are heard. Each hit tells the others
// through a control bus. `pulse` is a drum machine's trigger signal heard as a sound: a click as it goes up and one as it
// comes down. Every drum but the pulse has a second circuit, the Skelp's (`engine` at 1): a triangle for the kick, the
// snare's shells and the toms, a clap of four bursts, hats and a crash of metal and noise brought down to a few bits
// (GRAIN), and a ride where the cowbell is. It has no congas, claves or maracas. Dials run from 0 to 10. `amp` is the step's accent.
{ |names, p|
	var bus = 1900;
	var hatBus = bus, openBus = bus + 1, bellBus = bus + 2, cymbalBus = bus + 3;
	var ctl = { |voice, name| NamedControl.kr(name, p[voice][name]) };
	// A knob from 0 to 10 on an exponential scale between two values.
	var k = { |v, lo, hi| lo * ((hi / lo) ** (v / 10)) };
	// A decay that falls 60 dB in `time` seconds, the way a ringing circuit does.
	var exp60 = { |time, done = 0| EnvGen.ar(Env([1, 1, 0.001], [0.0005, time], \exp), doneAction: done) };
	// A mod whose middle leaves a thing as it is, and whose ends divide and multiply it by `most`.
	var by = { |voice, name, most| most ** ((ctl.(voice, name) / 5) - 1) };
	// DIRT: an overload that is not there at 0.
	var dirty = { |voice, sig| var d = ctl.(voice, \dirt), g = k.(d, 1, 30), wet = d.min(1); (sig * (1 - wet)) + ((sig * g).tanh / g.tanh * wet) };
	// The level knob (10 is full) and the accent, to the voice's own channel.
	var gain = { |voice, sig| Out.ar(\out.kr(0), (sig * \amp.kr(1) * (ctl.(voice, \level) / 10).squared * by.(voice, \match, 4) * 0.4) ! 2) };
	// Which circuit a voice plays. Both are worked out and one is let through.
	var two = { |voice, first, second| Select.ar(ctl.(voice, \engine).round, [first, second]) };
	// The Skelp's metal: the same six square waves a fifth higher, and more noise with them. GRAIN is how coarse its steps are.
	var metal9 = { |voice| var m = ctl.(voice, \metal) / 10, tune = by.(voice, \tune, 2);
		(Mix([263, 400, 421, 474, 587, 845].collect { |f| DelayN.ar(Pulse.ar(f * 1.5 * tune, 0.5), 0.01, Rand(0, 0.005)) }) / 4 * m.sqrt) + (WhiteNoise.ar * (0.18 + (0.5 * (1 - m).sqrt))) };
	var grain = { |voice, sig| var n = k.(ctl.(voice, \grain), 256, 4); (sig.clip(-1, 1) * n).round / n };
	// The gate. A hit is 1 on its bus for its first control block and 0 after it; a voice already sounding on that bus
	// hears the 1 and shuts in 3 ms. Its own is passed over by not listening for its first four blocks. The bus is read
	// before it is written (<! keeps that order), so it does not matter which of two hits the engine works out first.
	var shut = { |own, others|
		var old = Line.kr(0, 1, ControlDur.ir * 4) >= 1, heard = In.kr(own), hit = Impulse.kr(0) <! heard;
		var cut = heard * old;
		Out.kr(own, hit);
		// (Another voice's hit cuts only what has been sounding for about 10 ms: not one that starts on the same step.)
		(others ? []).do { |b| cut = cut + (In.kr(b) * (Line.kr(0, 1, ControlDur.ir * 8) >= 1)) };
		EnvGen.ar(Env([1, 0], [0.003]), cut > 0, doneAction: 2)
	};
	// The six square-wave oscillators that the hats and the cymbal share. In the circuit they never stop, so each hit
	// catches them somewhere else in their cycles: here each starts a random moment late.
	// METAL turned down puts plain noise in their place.
	var metal = { |voice| var m = ctl.(voice, \metal) / 10, tune = by.(voice, \tune, 2);
		(Mix([205.3, 304.4, 369.6, 522.7, 540, 800].collect { |f| DelayN.ar(Pulse.ar(f * tune, 0.5), 0.01, Rand(0, 0.005)) }) / 3 * m.sqrt) + (WhiteNoise.ar * 0.22 * (1 - m).sqrt) };
	// Toms and congas are one circuit, a ringing filter struck by a pulse. A tom has a breath of low noise for its skin.
	var tom = { |voice, tomLo, tomHi, congaLo, congaHi, ring, congaRing, skin|
		SynthDef(names[voice], {
			var conga = (ctl.(voice, \conga) > 0.5) * (ctl.(voice, \engine) < 0.5), tuning = ctl.(voice, \tuning);
			var hz = Select.kr(conga, [k.(tuning, tomLo, tomHi), k.(tuning, congaLo, congaHi)]), time = Select.kr(conga, [ring, congaRing]) * by.(voice, \ring, 5);
			var fall = EnvGen.ar(Env([1, 0.0001], [0.3], \exp)), nine;
			var sig = SinOsc.ar(hz * (1 + (k.(ctl.(voice, \punch), 0.01, 1) * fall))) * exp60.(time, 2);
			sig = sig + (LPF.ar(EnvGen.ar(Env([1, 1, 0], [0.0008, 0.0004])), 2500) * 0.25);
			sig = sig + (LPF.ar(PinkNoise.ar, hz * 4) * exp60.(time * 0.5) * skin * (1 - conga));
			nine = (LFTri.ar(hz * 1.15 * (1 + (k.(ctl.(voice, \punch), 0.15, 4) * EnvGen.ar(Env([1, 0], [0.06], -4))))) * 1.3).tanh + (LPF.ar(WhiteNoise.ar, hz * 6) * skin * 1.5);
			nine = nine * EnvGen.ar(Env([1, 1, 0.001], [0.0005, time * 0.95], \exp)) * 0.9;
			gain.(voice, dirty.(voice, two.(voice, sig, nine)));
		})
	};
	(
		// A sine that starts high and settles, with a filtered click in front. TONE makes the click louder as well as brighter (a
		// filter alone could hardly be heard), and it joins after the overdrive, which would flatten it; DECAY is the ring.
		kick: SynthDef(names[\kick], {
			var hz = k.(ctl.(\kick, \tune), 30, 110), drive = k.(ctl.(\kick, \dirt), 1.2, 15), env = EnvGen.ar(Env([1, 1, 0.001], [0.0005 + (ctl.(\kick, \hold) * 0.025), k.(ctl.(\kick, \decay), 0.08, 3.2) * by.(\kick, \ring, 5)], \exp), doneAction: 2);
			var fall = EnvGen.ar(Env([1, 0.0001], [k.(ctl.(\kick, \sweep), 0.03, 1.2)], \exp));
			var sag = 1 - (0.01 * (1 - EnvGen.ar(Env([1, 0.0001], [1.84], \exp))));
			var body = SinOsc.ar(hz * (1 + (k.(ctl.(\kick, \punch), 0.1, 8) * fall)) * sag) * env;
			var snap = LPF.ar(EnvGen.ar(Env([1, 1, 0], [0.001, 0.0005])), k.(ctl.(\kick, \tone), 300, 8000)) * k.(ctl.(\kick, \tone), 0.07, 1.2) * by.(\kick, \click, 6);
			// The Skelp: a triangle rounded towards a sine, that falls further, with a tick of noise and a pulse in front.
			var bite = k.(ctl.(\kick, \tone), 0.06, 1.6) * by.(\kick, \click, 6);
			var tri = (LFTri.ar(hz * (1 + (k.(ctl.(\kick, \punch), 0.8, 20) * (fall ** 1.4)))) * env), nine = LeakDC.ar((tri * drive * 1.3).tanh) / (drive * 1.3).tanh;
			var tick = (HPF.ar(WhiteNoise.ar, 1500) * EnvGen.ar(Env.perc(0.0005, 0.008)) * 0.5) + (LPF.ar(LFPulse.ar(1200) * EnvGen.ar(Env.perc(0.0002, 0.0025)), 9000) * 0.6);
			gain.(\kick, two.(\kick, LeakDC.ar(((body * drive) + 0.08).tanh) / drive.tanh + snap, nine + (tick * bite)) * 2.1);
		}),

		// Two ringing tones an octave apart, a burst of high noise and a shorter, lower rattle.
		snare: SynthDef(names[\snare], {
			var tone = ctl.(\snare, \tone), snappy = ctl.(\snare, \snappy), hz = k.(ctl.(\snare, \tune), 110, 420), n = WhiteNoise.ar;
			var ring = by.(\snare, \ring, 5), hiss = by.(\snare, \hiss, 5), body = by.(\snare, \body, 8), air = k.(ctl.(\snare, \air), 300, 9000);
			var bend = EnvGen.ar(Env([1.5, 1], [0.006], \exp));
			var lo = SinOsc.ar(hz * bend) * exp60.(0.3 * ring) * k.(tone, 1.5, 0.375);
			var hi = SinOsc.ar(hz * 1.97 * bend) * exp60.(0.27 * ring) * k.(tone, 0.036, 0.9);
			var noise = ((LPF.ar(HPF.ar(HPF.ar(n, air), air), k.(ctl.(\snare, \fizz), 1500, 18000)) * exp60.(0.42 * hiss) * 1.9) + (BPF.ar(n, hz * 3, 1) * exp60.(0.07 * hiss) * 1.2)) * (snappy / 10);
			// The Skelp: two triangles that drop as they start, and more noise, which TONE opens.
			var tilt = 2 ** ((tone - 5) / 5);
			var drop = EnvGen.ar(Env([1.35, 1], [0.03], -4)), shell = ((LFTri.ar(hz * 1.07 * drop) * k.(tone, 1.15, 0.85)) + (LFTri.ar(hz * 1.96 * drop) * 0.6)) * exp60.(0.16 * ring);
			var wires = LPF.ar(HPF.ar(n, air * 0.8), (k.(ctl.(\snare, \fizz), 1500, 18000) * tilt).min(19000)) * ((exp60.(0.36 * hiss) * 0.85) + (exp60.(0.07 * hiss) * 0.5)) * (snappy / 5);
			EnvGen.kr(Env([0, 0], [1]), timeScale: Select.kr(ctl.(\snare, \engine).round, [0.47, 0.4]) * ring.max(hiss), doneAction: 2);
			gain.(\snare, dirty.(\snare, two.(\snare, (((lo + hi) * 1.1 * body) + noise) * 1.25, ((shell * body * 0.9) + wires) * 1.3)));
		}),

		lowtom: tom.(\lowtom, 80, 100, 165, 220, 0.5, 0.5, 0.12),
		midtom: tom.(\midtom, 120, 160, 250, 310, 0.4, 0.3, 0.1),
		hightom: tom.(\hightom, 165, 220, 370, 455, 0.3, 0.3, 0.08),

		// The rim shot is two tones of a few thousandths of a second, clipped; the claves one short high tone.
		rim: SynthDef(names[\rim], {
			var claves = (ctl.(\rim, \claves) > 0.5) * (ctl.(\rim, \engine) < 0.5), tune = by.(\rim, \tune, 2), ring = by.(\rim, \ring, 5);
			var rim = HPF.ar((((SinOsc.ar(1667 * tune) * 0.6) + (SinOsc.ar(455 * tune) * 0.35)) * exp60.(0.016 * ring) * 2.5).clip2(1), 250);
			var nine = (Ringz.ar(Impulse.ar(0) * 0.6, [480, 1700] * tune, [0.04, 0.02] * ring).sum * 0.75) + (HPF.ar(WhiteNoise.ar, 3000) * EnvGen.ar(Env.perc(0.0002, 0.004)) * 0.25);
			var clave = SinOsc.ar(2500 * tune) * exp60.(0.07 * ring);
			EnvGen.kr(Env([0, 0], [0.08]), timeScale: ring, doneAction: 2);
			gain.(\rim, dirty.(\rim, Select.ar(claves, [two.(\rim, rim, nine), clave])) * 0.6);
		}),

		// The clap is three quick bursts of band-passed noise 10 ms apart, then a fourth that falls away like a small
		// room; the maracas a short puff of very high noise with a soft front.
		clap: SynthDef(names[\clap], {
			var n = WhiteNoise.ar, maracas = (ctl.(\clap, \maracas) > 0.5) * (ctl.(\clap, \engine) < 0.5);
			var tune = by.(\clap, \tune, 2.5), apart = by.(\clap, \spread, 2.6), tail = by.(\clap, \tail, 5);
			var bursts = Mix(Array.fill(3, { |i| EnvGen.ar(Env([0, 0, 1, 0], [i * 0.0105 * apart, 0.0003, 0.012 * apart], [0, 0, -5])) }));
			var last = EnvGen.ar(Env([0.0001, 0.0001, 1, 0.001], [0.032 * apart, 0.0005, 0.15 * tail], \exp)) * 0.85;
			var room = EnvGen.ar(Env([0.0001, 0.0001, 1, 0.001], [0.032 * apart, 0.0005, 0.5 * tail], \exp)) * 0.2;
			var clap = (HPF.ar(HPF.ar(BPF.ar(n, 1000 * tune, 0.6) * 10, 900 * tune), 900 * tune) + (HPF.ar(n, 2500 * tune) * 0.2)) * ((bursts * 0.8) + last + room);
			var quick = Mix(Array.fill(4, { |i| EnvGen.ar(Env([0, 0, 1, 0], [i * 0.0095 * apart, 0.0003, 0.012 * apart], [0, 0, -4])) })), away = EnvGen.ar(Env([0.0001, 0.0001, 1, 0.001], [0.029 * apart, 0.0005, 0.32 * tail], \exp)) * 0.75;
			var nine = ((BPF.ar(n, 1250 * tune, 0.7) * 5.2) + (HPF.ar(n, 3000 * tune) * 0.24)) * (quick + away);
			var shake = HPF.ar(n, 6000 * tune) * EnvGen.ar(Env([0, 1, 0], [0.012, 0.035], [2, -4])) * 0.5;
			EnvGen.kr(Env([0, 0], [1]), timeScale: Select.kr(maracas, [(0.032 * apart) + (0.51 * tail), 0.06]), doneAction: 2);
			gain.(\clap, dirty.(\clap, Select.ar(maracas, [two.(\clap, clap, nine), shake])));
		}),

		// Two pulse waves a fifth apart through a band-pass, with a sharp front and a quieter tail. The Skelp has
		// no cowbell: this voice is its ride: a stick's tick, a bell of a few clear tones, and the crash's metal under it, long and even.
		cowbell: SynthDef(names[\cowbell], {
			var tune = by.(\cowbell, \tune, 2), ring = by.(\cowbell, \ring, 5), env = (exp60.(0.2 * ring) * 0.85) + (exp60.(0.9 * ring) * 0.15);
			var ride = ctl.(\cowbell, \engine) > 0.5, turn = tune ** 0.5, long = 2.6 * ring, m9, bell, tick, nine;
			var lo = DelayN.ar(Pulse.ar(540 * tune, 0.25), 0.01, Rand(0, 0.004)) * 0.5;
			var hi = DelayN.ar(Pulse.ar(800 * tune, 0.45), 0.01, Rand(0, 0.004)) * 2.2;
			m9 = Mix([263, 400, 421, 474, 587, 845].collect { |f| DelayN.ar(Pulse.ar(f * 1.83 * turn, 0.5), 0.01, Rand(0, 0.005)) }) / 4;
			bell = Mix([[2630, 0.5, 0.7], [3170, 1, 1], [4390, 0.7, 0.8], [5210, 0.8, 0.6], [6840, 0.5, 0.45], [8450, 0.35, 0.3]].collect { |b| SinOsc.ar(b[0] * turn, Rand(0, 2pi)) * b[1] * exp60.(long * b[2]) }) * 0.17;
			tick = HPF.ar(WhiteNoise.ar, 5000) * EnvGen.ar(Env.perc(0.0003, 0.012)) * 0.5;
			nine = HPF.ar(BPF.ar(m9 + (WhiteNoise.ar * 0.3), 7200 * turn, 1.4), 4200) * ((exp60.(long) * 0.5) + (exp60.(0.12) * 0.5));
			nine = grain.(\cowbell, (nine + bell + tick) * 0.9);
			EnvGen.kr(Env([0, 0], [1]), timeScale: Select.kr(ride, [0.9 * ring, long]) + 0.005, doneAction: 2);
			gain.(\cowbell, dirty.(\cowbell, Select.ar(ride, [BPF.ar(lo + hi, 1000 * tune, 1.0) * env * 0.65, nine])) * shut.(bellBus));
		}),

		cymbal: SynthDef(names[\cymbal], {
			var m = metal.(\cymbal), tone = ctl.(\cymbal, \tone), time = k.(ctl.(\cymbal, \decay), 0.5, 3);
			var lo = BPF.ar(m, 3440, 0.5) * exp60.(time * 0.6) * (1 - (tone * 0.07));
			var hi = HPF.ar(HPF.ar(m, 7100), 7100) * exp60.(time, 2) * (0.3 + (tone * 0.07));
			var m9 = metal9.(\cymbal), crash = grain.(\cymbal, ((BPF.ar(m9, 6300, 2) * (1.3 - (tone * 0.08))) + (HPF.ar(m9, 5000) * (0.3 + (tone * 0.1)))) * 1.3) * exp60.(time * 0.95) * EnvGen.ar(Env([0, 1], [0.002]));
			gain.(\cymbal, dirty.(\cymbal, two.(\cymbal, (lo + hi) * 3.2, crash)) * shut.(cymbalBus));
		}),

		// It holds, sags a little, then shuts quickly; or a closed hat shuts it.
		open: SynthDef(names[\open], {
			var time = k.(ctl.(\open, \decay), 0.1, 1.2) * by.(\open, \ring, 5);
			var env = EnvGen.ar(Env([1, 1, 0.56, 0.16, 0.001], [0.0005, 0.75, 0.13, 0.12] * time, \exp));
			var thin = 7000 * by.(\open, \thin, 2.5);
			var nine = grain.(\open, HPF.ar(HPF.ar(metal9.(\open), thin), thin) * 1.6) * exp60.(time * 1.3) * 2.2;
			EnvGen.kr(Env([0, 0], [1]), timeScale: (time * Select.kr(ctl.(\open, \engine).round, [1, 1.3])) + 0.005, doneAction: 2);
			gain.(\open, dirty.(\open, two.(\open, HPF.ar(HPF.ar(metal.(\open), thin), thin) * env * 4.4, nine)) * shut.(openBus, [hatBus]));
		}),

		hat: SynthDef(names[\hat], {
			var thin = 6000 * by.(\hat, \thin, 2.5);
			var ring = 0.18 * by.(\hat, \ring, 5);
			var nine = grain.(\hat, HPF.ar(HPF.ar(metal9.(\hat), thin * 1.1), thin * 1.1) * 1.6) * exp60.(ring * 0.55) * 3.2;
			EnvGen.kr(Env([0, 0], [1]), timeScale: ring + 0.005, doneAction: 2);
			gain.(\hat, dirty.(\hat, two.(\hat, HPF.ar(HPF.ar(metal.(\hat), thin), thin) * exp60.(ring) * 7, nine)) * shut.(hatBus));
		}),

		// The trigger output as a sound. LENGTH is the pulse's, 20 ms.
		pulse: SynthDef(names[\pulse], {
			var long = k.(ctl.(\pulse, \length), 4, 100) / 1000, bright = k.(ctl.(\pulse, \tone), 600, 18000), blip = ctl.(\pulse, \blip) / 10, ring = by.(\pulse, \ring, 5);
			var up = EnvGen.ar(Env([1, 1, 0], [long, 0.0001])), edge = HPF.ar(up, 40);
			var note = SinOsc.ar(k.(ctl.(\pulse, \tune), 200, 6000)) * EnvGen.ar(Env([1, 1, 0.001, 0], [long, 0.06 * ring, 0.001], [0, \exp, 0]));
			EnvGen.kr(Env([0, 0], [1]), timeScale: long + (0.06 * ring) + 0.05, doneAction: 2);
			gain.(\pulse, dirty.(\pulse, LPF.ar((edge * (1 - blip)) + (note * blip * 0.65), bright)) * 1.5);
		})
	)
}
