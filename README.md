# Amalgative Draft

A desktop application for CAD, 3D modeling, architectural & structural BIM,
project specifications, real-time PBR rendering, and laser/CNC fabrication:
precision 2D drafting with a command line, object snaps, layers, constraints, and
plotting; 3D solids, NURBS surfaces, SubD sculpts, and visual Node Graphs;
BIM models (`.ambd`) with CSI MasterFormat specifications and live keynotes;
2.5D CAM toolpaths and G-code export; construction sheets; and real-time
collaboration via [Amalgative Server](https://github.com/amalgative/Server). It
reads and writes DWG, DXF, IFC4, STEP, IGES, 3DM, glTF, STL/OBJ, PDF, and SVG,
and runs as a Tauri 2 desktop app on Linux, Windows, and macOS, and in a
browser, localized in 21 languages.

## Build and test

You need Node.js and npm. The desktop build also needs Rust and the Tauri
prerequisites for your platform.

```sh
npm ci          # install exactly the locked dependencies
npm run dev     # the app in a browser, served by Vite
npm run gate    # every check the project's gate runs, on this machine
```

`npm test` runs type-checking and the test suite on its own; `npm run tauri dev`
starts the desktop app, and `npm run tauri:build` builds desktop installers.
See [`CONTRIBUTING.md`](CONTRIBUTING.md) for Linux/macOS packaging notes,
private test fixtures, and release-gate details.

## Source, docs and releases

The source is at <https://github.com/amalgative/Draft>. Report a problem or
ask for a feature in its [issues](https://github.com/amalgative/Draft/issues),
or from the app under Help. Releases and update feeds are published to
[GitHub Releases](https://github.com/amalgative/Draft/releases), where the
installed app looks for updates, and the web version is at
<https://draft.amalgative.com>.

Documentation lives at <https://amalgative.com/docs/draft/> and in this
repository: [`docs/keymap.md`](docs/keymap.md),
[`docs/AMDR_FORMAT.md`](docs/AMDR_FORMAT.md),
[`docs/formats/FORMATS.md`](docs/formats/FORMATS.md), and
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

Copyright 2026 Amalgative LLC. Licensed under the Apache License, Version 2.0
— see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). The third-party components
the application is built on (and system libraries bundled in the Linux
AppImage), together with their licenses, are listed under Help ▸
Acknowledgements.

"Amalgative", "Amalgative Draft" and the Amalgative marks are trademarks of
Amalgative LLC. The license does not grant permission to use them (Apache
License 2.0, section 6), except as needed to describe where the software came
from.
