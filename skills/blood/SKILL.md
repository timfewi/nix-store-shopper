---
name: blood
description: Work on Blood packages, effects, ownership, native builds and tests.
---

Check the package toolchain and lock file first. This project's Blood
package lives in `cli/`. Use the version in `package.blood`. Keep effect
requirements explicit in `needs`, propagate declared failures with `?`
and handle expected absence separately. Check ownership before moving a
resource. Close child pipes and wait for cleanup on early returns.

For an inner loop run `blood --frozen test` from the package directory.
At handoff run `just check` at the repository root. Tests can leave main
uncompiled, so verify a native build as well. Report unexecuted checks.
