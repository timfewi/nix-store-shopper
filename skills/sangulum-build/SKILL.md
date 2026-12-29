---
name: sangulum-build
description: Use Sangulum Build (sangulum.build) to trace affected targets and plan Blood builds.
---

Find the project's `sangulum-build.json` and its target graph. If the manifest
is missing, explain which targets and input paths need to be described first.
Resolve changed paths relative to that project and distinguish a direct input
from a dependent target.

Use `sangulum-build affected --changed PATH`, then
`sangulum-build explain TARGET --changed PATH` to show the dependency path.
Inspect `sangulum-build plan TARGET` before proposing execution. Keep planning
separate from verification. A successful plan alone says nothing about test
results. Run verification only for a trusted, authorized project.
