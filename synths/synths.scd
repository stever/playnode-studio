// synths.scd — the synths that are not instruments: the mixer, and what the page listens with. tools/compile makes synths/compiled/ from them.
[

// ---- the mixer: a strip for each channel, an echo, a reverb, and the desk ----

// One strip per stem: level, low-pass, ducking under the kick, and sends to the echo and reverb.
SynthDef(\strip, { |in, out, stemOut, id = 0, level = 1, lp = 20000, duck = 0, kickBus,
		echo = 0, verb = 0, echoBus, verbBus|
	var kick = Amplitude.kr(Mix(In.ar(kickBus, 2)) * 0.5, 0.005, 0.18);
	var input = In.ar(in, 2);
	var sig = Select.ar(lp > 0, [input, LPF.ar(input, lp.max(20))]);   // lp 0: no filter at all
	sig = sig * level * (1 - (duck * kick).clip(0, 0.85));
	SendPeakRMS.kr(sig, 20, 3, '/stem', id);
	Out.ar(out, sig);
	Out.ar(stemOut, sig);
	Out.ar(echoBus, sig * echo);
	Out.ar(verbBus, sig * verb);
}),

// The sends: a ping-pong echo that darkens as it repeats, and a reverb. The echo goes round through a bus read with InFeedback, since the
// browser's engine does not carry LocalIn and LocalOut round.
SynthDef(\echo, { |in, out, stemOut, time = 0.34, fb = 0.45, tone = 3200, lowcut = 45, loopBus = 60|
	var input = Mix(In.ar(in, 2)) * 0.7;
	var loop = InFeedback.ar(loopBus, 2);
	var del = DelayC.ar([input, DC.ar(0)] + (loop * fb), 2, time - ControlDur.ir);
	del = LPF.ar(HPF.ar(del, lowcut), tone);
	Out.ar(loopBus, del.reverse);
	Out.ar(out, del);
	Out.ar(stemOut, del);
}),
SynthDef(\verb, { |in, out, stemOut, room = 0.78, damp = 0.45, lowcut = 80|
	var input = In.ar(in, 2);
	var sig = HPF.ar(FreeVerb2.ar(input[0], input[1], 1, room, damp), lowcut);
	Out.ar(out, sig);
	Out.ar(stemOut, sig);
}),

// The desk: everything above `split` is overloaded together, then glued, bent and limited.
SynthDef(\master, { |in, out = 0, id = 8, gain = 1, drive = 1.05|
	var push = \push.kr(3), makeup = \makeup.kr(1.25), split = \split.kr(110);
	var sig = HPF.ar(In.ar(in, 2), 25) * gain;
	var low = LPF.ar(LPF.ar(sig, split), split), high = sig - low;   // the two add back to the whole
	var highIn = high, bent, glued, pushed, amp = { |x| Amplitude.kr(Mix(x.abs) * 0.5, 0.005, 0.2).max(1e-6) };
	high = (high * push).tanh / push.max(0.01);
	bent = high;
	sig = low + (high * makeup);
	glued = Compander.ar(sig, Mix(sig) * 0.5, 0.4, 1, 1 / 2.5, 0.01, 0.15);
	pushed = (glued * 1.2 * drive).tanh;
	sig = Limiter.ar(pushed, 0.95, 0.005);
	// What each stage takes off, in dB, twenty times a second, for the studio's meters: the overload (above the
	// split, before the makeup), the glue compressor, and the limiter.
	SendReply.kr(Impulse.kr(20), '/desk', [amp.(bent) / amp.(highIn), amp.(glued) / amp.(low + (bent * makeup)), amp.(sig) / amp.(DelayN.ar(pushed, 0.02, 0.01))].ampdb.neg.max(0));   // the limiter's output is 10 ms late
	SendPeakRMS.kr(sig, 20, 3, '/stem', id);
	Out.ar(out, sig);
}),

// The level of what is sent to the echo or the reverb, and of the mix.
SynthDef(\send_gain, { |bus, level = 1| ReplaceOut.ar(bus, In.ar(bus, 2) * level.lag(0.01)) }),

// In place of the mixer's own echo or reverb, and a channel's sound copied for what listens to it.
SynthDef(\fx_return, { |in, out, stemOut, open = 1| var sig = In.ar(in, 2) * open.lag(0.03); Out.ar(out, sig); Out.ar(stemOut, sig) }),
SynthDef(\fx_tap, { |bus, to| ReplaceOut.ar(to, In.ar(bus, 2)) }),

// ---- the page's: the metronome's tick, and those that listen and make no sound ----

SynthDef(\studioClick, { |tone = 1000, amp = 0.2|
	Out.ar(0, (SinOsc.ar(tone) * EnvGen.kr(Env.perc(0.0005, 0.035), doneAction: 2) * amp) ! 2);
}),

// How loud eight bands of a pair of buses are, twenty times a second (BANDS in web/js/listen.js).
SynthDef(\studioProbe, { |in = 64, id = 0|
	var sig = In.ar(in, 2);
	var bands = [50, 110, 240, 520, 1100, 2400, 5200, 11000].collect { |hz| BPF.ar(sig, hz, 0.8).squared.sum };
	SendReply.kr(Impulse.kr(20), '/probe', A2K.kr(LPF.ar(bands, 12)), id);
}),

// What the breeder's pictures are drawn from: the sound itself, or how far a hit reaches up and down.
SynthDef(\studioScope, { |in = 64, buf = 0|
	RecordBuf.ar(In.ar(in, 2).sum * 0.5, buf, loop: 0);
}),
SynthDef(\studioHit, { |in = 64, buf = 0|
	var sig = In.ar(in, 2).sum * 0.5, again = Impulse.kr(ControlRate.ir / 2);
	var at = PulseCount.kr(again) - 1;
	[sig, sig.neg].do { |x, i| BufWr.kr(Peak.kr(x.max(0), again), buf, (at * 2 + i).min(BufFrames.kr(buf) - 1), 0) };       // up, down, up, down
}),

// For a track with more channels than there are pairs of outputs: a channel's left and right on one output, a sample of each in turn.
SynthDef(\stemScope, { |in, out|
	Out.ar(out, Select.ar(Phasor.ar(DC.ar(0), 1, 0, 2), In.ar(in, 2)));
})

]
