# @simlab/playground

The content the simulator serves: exercise themes (`exercises/`), robot models
(`robots/`), printable guides (`guides/`) and a theme's own ROS packages
(`ros-interfaces/`), with the tests that check them. The app itself is
`@simlab/core` (`packages/core/`); its `simlab` command builds the site with this
folder as content, at the same URLs as before the split.

## Commands (from the repo root)

```bash
npm run dev                              # the app with this content, http://localhost:5173
npm run build                            # the site, in dist/
npm run test:playground                  # this package's tests
npm run test:quick -w @simlab/playground # every exercise compiles and steps
npm run test:e2e                         # browser tests
```

## Tests

`tests/` checks the content: every exercise compiles and holds its pose, the Python
starters and exercise commands run, the robot models and Forest Airport outputs are
right, the ROS contract (`docs/ros-interfaces.yaml`) holds, and the browser tests
drive the built site. They import the app and the shared helpers from
`@simlab/core/...`; their vitest config points the helpers at `exercises/`.

## Writing an exercise

See [docs/writing-exercises.md](docs/writing-exercises.md) and the template in
[docs/templates/so101-exercise](docs/templates/so101-exercise/README.md).
