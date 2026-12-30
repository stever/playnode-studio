import { test } from "node:test";
import assert from "node:assert/strict";
import { faults, notes } from "../tools/release.js";

test("the version is the same everywhere, and the change log says what is in it", () => assert.deepEqual(faults(), []));
test("a release's notes are its own part of the change log", () => {
    const log = "# Changes\n\n## 0.10.0\n\nTen\n\n## 0.1.0\n\nOne\n\n### More\n\nof it\n\n## 0.0.9\n";
    assert.equal(notes("0.1.0", log), "One\n\n### More\n\nof it");
    assert.equal(notes("0.10.0", log), "Ten");
    assert.equal(notes("0.0.9", log), null);
    assert.equal(notes("1.0.0", log), null);
});
