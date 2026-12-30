// Compiles instruments/<id>/instrument.scd into instruments/<id>/synthdefs/, synths/synths.scd into synths/compiled/, and effects/effects.scd into effects/compiled/, which is
// what the studio plays.
// Run by tools/compile. A synth is its card's numbers in its circuit: the numbers become the synth's defaults.
var root = "ROOT".getenv, num = { |x| x.asString.asFloat };
var values = { |dials| var p = (); dials.do { |d| p[d["name"].asSymbol] = num.(d["value"]) }; p };
try {
	File.readAllString(root +/+ "instruments/approved.json").parseJSON["approved"].do { |id|
		var dir = root +/+ "instruments" +/+ id, card = File.readAllString(dir +/+ "instrument.json").parseJSON, make = (dir +/+ "instrument.scd").load, defs;
		if(card["kind"] == "drums") {
			var names = (), p = ();
			card["voices"].do { |v| var n = v["name"].asSymbol; names[n] = n; p[n] = values.(v["dials"]) };
			defs = make.(names, p).values;
		} {
			defs = [make.(id.asSymbol, values.(card["dials"]))];
		};
		defs.do { |d| d.writeDefFile(dir +/+ "synthdefs") };
	};
	(root +/+ "synths/synths.scd").load.do { |d| d.writeDefFile(root +/+ "synths/compiled") };
	(root +/+ "effects/effects.scd").load.do { |d| d.writeDefFile(root +/+ "effects/compiled") };
	"COMPILED".postln;
} { |e| e.reportError };
0.exit;
