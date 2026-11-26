# eLSI-Sprint-2 competition portal

The content folder the competition site is built from: only eLSI-Sprint-2: "Start here"
(the Git & GitHub guide), Task 1 (1A, 1B) and Task 2 (2A, 2B). Its folders are links into
`playground/`, so there is one copy of every exercise and robot:

- `exercises/start`, `task1`, `task2` -> `playground/exercises/...`
- `robots/spark`, `robots/uno` -> `playground/robots/...`

The playground keeps its other themes (LeRobot SO-101, Microduck) for the
simulator's own tests; they are not part of the competition site.

    npm run dev:competition      # http://localhost:5173
    npm run build:competition    # -> dist/

`npm run check:competition` builds the site and fails if anything that must stay private,
or another theme, ends up in it.
