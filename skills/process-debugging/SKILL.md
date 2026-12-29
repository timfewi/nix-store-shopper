---
name: process-debugging
description: Diagnose a live hang, excessive resource use, a listener or a restart loop.
---

Verify the PID, start time, parent and namespace before comparing samples.
Use two samples of process state, CPU time, resident memory and I/O counters.
Check the wait channel for a sleeping task. A zombie needs its parent to reap it.
For port ownership check `ss -ltnp` in the relevant network namespace.

Separate blocked I/O from CPU contention with pressure and cgroup counters.
A single high CPU sample does not establish a loop. Avoid collecting raw
command lines, environments or peer addresses. Report the smallest next
diagnostic and any uncertainty about ownership before proposing a signal.
