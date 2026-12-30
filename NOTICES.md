# The work of others in Playnode Studio

Playnode Studio's own code is Copyright © 2026 Steven Robertson, under the GNU Affero General Public License,
version 3 or later (`LICENSE`). It includes:

| What | Whose | Licence |
|---|---|---|
| [SuperSonic](https://github.com/samaaron/supersonic) (`supersonic-scsynth`, `supersonic-scsynth-core`): the engine | Sam Aaron | AGPL-3.0-or-later |
| scsynth, the synthesis server of [SuperCollider](https://github.com/supercollider/supercollider), inside SuperSonic | James McCartney and the SuperCollider contributors | GPL-3.0-or-later |
| [CodeMirror](https://codemirror.net) and [Lezer](https://lezer.codemirror.net), with `crelt`, `style-mod`, `w3c-keyname` and `find-cluster-break`: the editor the notes are written in | Marijn Haverbeke and others | MIT: each package's own `LICENSE` goes with it, in `node_modules/` |
| [Electron](https://github.com/electron/electron): the window and what runs it, in the built apps only | Electron contributors, GitHub Inc. | MIT |
| Chromium and Node.js, inside Electron | The Chromium authors, the Node.js contributors and others | Several |
| The curves of The Haar, measured from recordings of a synth in [Juno60](https://github.com/pendragon-andyh/Juno60). No recording is included | Andy Harman and Pendragon Software Limited | MIT, below |
| Figures for the filter of The Girn, from [sh101-vcf](https://github.com/bk40-home/sh101-vcf). No code is included | bk40-home | GPL-3.0 |
| The way the reverb of The Kirk goes round, and the lengths of its delays, from *Effect Design, Part 1: Reverberator and Other Filters* (Journal of the Audio Engineering Society, 1997). No code is included | Jon Dattorro | A published paper |
| How fast the tape of The Threap changes speed, how much it drifts and where its tone controls meet, measured by J. Downing and C. Terjesen (University of Rochester, 2016) from a tape echo. No recording is included | Downing and Terjesen | Published measurements |

SuperSonic is built from further parts, each under its own licence. They are listed in its packages, in `LICENSE`
and `sbom/`, which are kept whole in a source checkout (`node_modules/`) and in the built apps.

Electron's licence and those of everything in Chromium are in the built apps as `LICENSE.electron.txt` and
`LICENSES.chromium.html`, or beside Electron in `node_modules/electron/dist/`.

The names of others' products are used on this page only to say where figures came from. Their makers have no part in
Playnode Studio.

## Juno60, by Andy Harman

Copyright (c) 2015 Andy Harman and Pendragon Software Limited.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
