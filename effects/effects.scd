// effects.scd — the effects: an equaliser, a compressor, a tape echo (the Threap) and a reverb (the Kirk). tools/compile makes
// effects/compiled/ from them. Their settings, with what each is where it is not set and how far it goes, are in effects.json.
// `bus` is the sound's, which an effect takes and puts back; `key` is a channel listened to, as its notes make it; `report` is how often it
// tells the page's meters. The two that go round do it by private buses from `loop`, with InFeedback, since the browser's engine carries
// neither LocalIn nor a LocalBuf; the block that costs is taken off the delays. On a return track `send` leaves out the sound itself, which
// its channel already gives.
[
SynthDef(\fx_eq, { |bus, key = 0, keyed = 0, on = 1, report = 0, lowcut = 0, lowHz = 100, lowDb = 0, lowKey = 0,
		b1Hz = 200, b1Db = 0, b1Q = 1, b1Key = 0, b2Hz = 900, b2Db = 0, b2Q = 1, b2Key = 0, b3Hz = 3500, b3Db = 0, b3Q = 1, b3Key = 0,
		highHz = 8000, highDb = 0, highKey = 0, highcut = 0, gain = 0, thresh = -30, attack = 0.002, release = 0.12|
	var in = In.ar(bus, 2), sig = in, ease = { |x| x.lag(0.03) }, wet;
	var heard = Amplitude.kr(In.ar(key, 2).abs.reduce(\max), attack, release).max(1e-6).ampdb;
	var much = ((heard - thresh) / 12).clip(0, 1) * keyed;         // 0 to 1: how much of each band's ...Key
	// A cut that is not used is mixed out, so that the sound goes through untouched.
	wet = ease.(lowcut > 0); sig = sig + (wet * (BHiPass.ar(sig, ease.(lowcut.max(20)), 1.414) - sig));
	sig = BLowShelf.ar(sig, ease.(lowHz), 1, ease.(lowDb) + (lowKey * much));
	[[b1Hz, b1Db, b1Q, b1Key], [b2Hz, b2Db, b2Q, b2Key], [b3Hz, b3Db, b3Q, b3Key]].do { |b|
		sig = BPeakEQ.ar(sig, ease.(b[0]), ease.(b[2].reciprocal), ease.(b[1]) + (b[3] * much));
	};
	sig = BHiShelf.ar(sig, ease.(highHz), 1, ease.(highDb) + (highKey * much));
	wet = ease.(highcut > 0); sig = sig + (wet * (BLowPass.ar(sig, ease.(if(highcut > 0, highcut, 20000).clip(200, 20000)), 1.414) - sig));
	sig = sig * ease.(gain).dbamp;
	SendReply.kr(Impulse.kr(report), '/fx', [much, heard]);         // for the page's meters; 0 in a render: none
	ReplaceOut.ar(bus, in + (ease.(on) * (sig - in)));
}),

SynthDef(\fx_comp, { |bus, key = 0, keyed = 0, on = 1, report = 0, thresh = -18, ratio = 3, attack = 0.01, release = 0.12, gain = 0, mix = 1|
	var in = In.ar(bus, 2), ease = { |x| x.lag(0.03) }, knee = 6;
	var heard = Amplitude.ar(Select.ar(keyed, [in.abs.reduce(\max), In.ar(key, 2).abs.reduce(\max)]), 0.0001, release).max(1e-6).ampdb;
	var past = heard - ease.(thresh), bend = (past + (knee / 2)).clip(0, knee);
	var off = (1 - ease.(ratio).reciprocal) * ((bend * bend / (2 * knee)) + (past - (knee / 2)).max(0));     // dB
	var sig;
	off = LagUD.ar(off, attack * 3, 0);          // (a lag's time is to 60 dB: a third of it is nine tenths of the way)
	sig = in * (ease.(gain) - off).dbamp;
	SendReply.kr(Impulse.kr(report), '/fx', [LagUD.kr(A2K.kr(off), 0, 0.12), LagUD.kr(A2K.kr(heard), 0, 0.12)]);
	ReplaceOut.ar(bus, in + (ease.(on) * ease.(mix) * (sig - in)));
}),

// The Threap: a loop of tape past three playback heads, and three springs beside it, not after it. The echo is mono and lies over
// the channel's own sound in stereo. `beat` is a beat in seconds and `loop` the first of its four buses; the page puts `run` at 0 while
// nothing plays, so that an echo that feeds itself dies away after Stop.
SynthDef(\fx_echo, { |bus, key = 0, keyed = 0, on = 1, report = 0, loop = 800, beat = 0.5, input = 0.5, mode = 9, step = 0.25, rate = 0.5, intensity = 0.35,
		bass = 0, treble = 0, echo = 0.3, verb = 0.5, wobble = 0.4, wear = 0.3, run = 1, send = 0|
	var in = In.ar(bus, 2), ease = { |x| x.lag(0.03) }, live = ease.(on), block = ControlDur.ir, back = InFeedback.ar(loop, 4);
	var which = { |list| ease.(Select.kr(mode.round.clip(1, 12) - 1, list)) };
	var on1 = which.([1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0]), on2 = which.([0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 0]), on3 = which.([0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0]);
	var spring = which.([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1]), heads = (on1 + on2 + on3).max(1);
	var gain = ease.((input * 2).squared), feed = in.sum * 0.5 * gain * live;
	// The motor takes its time: 1.89 s to slow down and 1.07 to speed up (Downing and Terjesen's measurement), so the pitch bends.
	var time = LagUD.kr(Select.kr(step > 0, [0.177 * ((0.069 / 0.177) ** rate), step * beat]).clip(0.02, 0.6), 1.89 * 6.91, 1.07 * 6.91);
	// It never runs quite even: slow drift under 1 Hz, and the quicker turning of its rollers.
	var uneven = wobble * (1 + (wobble * 1.5)) * ((LFNoise2.kr(0.7) * 0.012) + (LFNoise2.kr(0.23) * 0.01) + (SinOsc.kr(6.3 + LFNoise1.kr(0.3)) * 0.0007) + (SinOsc.kr(23) * 0.00012));
	var tape, h1, h2, h3, played, tone, wet, rev, sum;
	var top = (7600 * ((0.1 / time.max(0.05)) ** 0.35) * (1 - (wear * 0.72))).clip(900, 12000);     // a faster tape is brighter
	// Onto the tape: the sound and what comes round, overloading softly.
	tape = DelayN.ar(feed, 0.01, block) + (back[0] * ease.(intensity.min(0.45 + (run * 0.55))) * 1.45 / (heads ** 0.8));
	tape = LeakDC.ar((tape * 1.5).tanh / 1.5);
	h1 = DelayC.ar(tape, 0.65, (time * (1 + uneven)) - block);
	h2 = DelayC.ar(h1, 0.65, time * (1 + DelayN.kr(uneven, 0.65, time)));
	h3 = DelayC.ar(h2, 0.65, time * (1 + DelayN.kr(uneven, 1.3, time * 2)));
	played = (h1 * on1) + (h2 * on2) + (h3 * on3);
	played = LPF.ar(HPF.ar(played, 80 + (wear * 120)), top);
	tone = BHiShelf.ar(BLowShelf.ar(played, 400, 1, ease.(bass) * 13), 1500, 1, ease.(treble) * 13);
	tone = (tone / heads.sqrt).tanh;                              // what its output stage will take
	// Three springs side by side, each carrying the lows round sooner than the highs, which is their boing.
	rev = LPF.ar(HPF.ar(feed, 130), 5000) * 0.5;
	rev = [0.0331, 0.0373, 0.0427].collect { |len, i|
		var x = rev + (back[i + 1] * 0.89) + (back[(i + 1) % 3 + 1] * 0.06), d = [6, 7, 5][i] / 48000;
		x = LPF.ar(DelayN.ar(x, 0.05, len - block), 4300);
		11.do { x = AllpassN.ar(x, 0.001, d, d * -19.4) };
		LeakDC.ar(x)
	};
	Out.ar(loop, [played] ++ rev);
	wet = (tone * ease.((echo * 2).min(1))) + (rev.sum * 0.8 * spring * ease.(verb.squared * 2));
	sum = (in * (1 - send) * ease.((2 - (echo * 2)).min(1))) + (wet ! 2);
	SendReply.kr(Impulse.kr(report), '/fx', [Amplitude.kr(tape, 0.001, 0.3), Amplitude.kr(feed, 0.005, 0.5).max(1e-6).ampdb]);     // for its meter and its lamp
	ReplaceOut.ar(bus, in + (live * (sum - in)));
}),

// The Kirk: a digital reverb. Its tank is the one Jon Dattorro published (Effect Design, Part 1, 1997): the numbers of samples below are
// his, at his 29761 Hz.
SynthDef(\fx_hall, { |bus, key = 0, keyed = 0, on = 1, report = 0, loop = 800, program = 3, bass = 3.6, mid = 2.8, cross = 600, treble = 4200,
		depth = 40, pre = 0.02, mix = 0.25, enhance = 1, optimize = 1, feed = 1, run = 1, send = 0|     // (`feed`: how much goes in, for a curve to throw a hit)
	var in = In.ar(bus, 2), ease = { |x| x.lag(0.03) }, live = ease.(on), block = ControlDur.ir, back = InFeedback.ar(loop, 2);
	var which = { |list| Select.kr(program.round.clip(1, 6) - 1, list) };
	//                 small hall, vocal plate, large hall, chamber, percussion plate, room
	var size = which.([0.8, 0.62, 1.5, 0.45, 0.52, 0.27]), blur = which.([0.85, 1, 0.8, 0.9, 1, 0.8]), sway = which.([1, 0.7, 1.4, 0.6, 0.6, 0.4]);
	var far = ease.(depth / 71), time = { |n| n / 29761 * size }, spare = { |n| n / 29761 * 1.55 };
	// An allpass of n samples; k over 0 is the one in his paper, under 0 the other.
	var pass = { |x, n, k, move = 0| var d = time.(n) + move, ring = 6.9078 / k.abs.log * k.sign; if(move == 0) { AllpassN.ar(x, spare.(n), d, d * ring) }
		{ AllpassC.ar(x, spare.(n) + 0.004, d, d * ring) } };
	var amp = Amplitude.kr(in.abs.reduce(\max), 0.005, 0.25) * feed;
	// While the channel sounds the tail is held down, so that it does not fill up; it rings out when the channel stops.
	var held = 1 - (optimize * 0.3 * (amp * 5).clip(0, 1).lag(0.05, 0.3));
	// After Stop (the page puts run at 0) nothing rings for longer than 5 s.
	var secs = { |x| ease.(Select.kr(run, [x.min(5), x])) * held };
	var pole = { |hz| exp(-2pi * ease.(hz) / SampleRate.ir) };
	var fed, tank, near, a, b, left, right, wet, sum, loud;
	fed = BLowPass.ar(HPF.ar(in, 25), 9500, 0.8) * live * ease.(feed);                                 // it sampled at 20 kHz
	fed = DelayN.ar(fed, 0.2, ease.(pre) + (far * 0.035));
	fed = fed.collect { |x, i| [142, 107, 379, 277].do { |n, j| x = pass.(x, n * [1, 1.06][i], [0.75, 0.75, 0.625, 0.625][j] * blur.neg) }; x };
	tank = { |x, round, n1, n2, n3, n4, turn|
		var move = enhance * sway * 16 / 29761 * (SinOsc.kr(turn[0], turn[1]) + LFNoise2.kr(turn[2])) * 0.6;
		var span = time.(n1 + n2 + n3 + n4), low = 0.001 ** (span / secs.(bass)), high = 0.001 ** (span / secs.(mid));
		var one = pass.(x + round, n1, 0.7, move), y, two;
		y = OnePole.ar(DelayN.ar(one, spare.(n2), time.(n2)), pole.(treble));
		y = OnePole.ar(y, pole.(treble * 1.6));
		y = (y * high) + (OnePole.ar(y, pole.(cross)) * (low - high));
		two = pass.(y, n3, -0.5);
		[one, y, two, LeakDC.ar(DelayN.ar(two, spare.(n4), time.(n4) - block))]
	};
	a = tank.(fed[0], back[1], 672, 4453, 1800, 3720, [0.93, 0, 0.6]);
	b = tank.(fed[1], back[0], 908, 4217, 2656, 3163, [0.71, 0.5pi, 0.47]);
	Out.ar(loop, [a[3], b[3]].clip2(4));
	near = { |x, n| DelayN.ar(x, spare.(n), time.(n)) };
	left = near.(b[0], 266) + near.(b[0], 2974) - near.(b[1], 1913) + near.(b[2], 1996) - near.(a[0], 1990) - near.(a[1], 187) - near.(a[2], 1066);
	right = near.(a[0], 353) + near.(a[0], 3627) - near.(a[1], 1228) + near.(a[2], 2673) - near.(b[0], 2111) - near.(b[1], 335) - near.(b[2], 121);
	// Near to, the first reflections are heard; far off, only the space.
	wet = ([left, right] * 0.42) + ((1 - far) * 0.5 * [near.(fed[0], 190) - near.(fed[1], 733), near.(fed[1], 251) - near.(fed[0], 811)]);
	loud = Amplitude.kr(max(a[0].abs, b[0].abs), 0.001, 0.3);
	wet = wet * ((ease.(mid) / 2) ** -0.25).clip(0.4, 1.4);
	sum = (in * (1 - send) * ease.((2 - (mix * 2)).min(1))) + (wet * ease.((mix * 2).min(1)));
	SendReply.kr(Impulse.kr(report), '/fx', [loud] ++ Amplitude.kr(in, 0.003, 0.5).max(1e-6).ampdb);     // its overflow lamp and its headroom, left and right
	ReplaceOut.ar(bus, in + (live * (sum - in)));
})
]
