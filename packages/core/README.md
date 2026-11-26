# @simlab/core

The simulator app: the MuJoCo WASM engine, the three.js renderer, the VS Code-style
workbench, Python (Pyodide) with its `rclpy` and `paho-mqtt` shims, and the in-page
ROS 2 graph and MQTT broker. It holds no exercises: `simlab` builds and serves it
with a content folder (`exercises/`, `robots/`, `guides/`, `ros-interfaces/`) laid out
at the site root, so every relative path in an exercise works as on the live site.

## Commands

```bash
simlab index   --content <dir>                   # exercise index, folder listings, gzipped meshes, interfaces, Python bundle
simlab dev     --content <dir> [--port N] [--host H]
simlab build   --content <dir> [--out <dir>]     # typecheck, then build the site
simlab preview [--out <dir>] [--port N] [--host H]
npm test -w @simlab/core                          # this package's tests
```

From the repo root, `npm run dev`, `npm run build` and `npm run serve:lan` run these
with the playground as content.

## Tests

`tests/` holds the app's unit and Python tests and the helpers both packages share
(`tests/helpers.ts`, `tests/python/harness.ts`). The tests open core's own fixture
exercises (`tests/fixtures/content/exercises/`), never the playground's, and read the
robot models in `playground/robots/` as shared test assets. A test that needs a real
exercise belongs in the playground.
