---
name: process-debugging
description: Trace one Linux process through a hang, stalled pipe, resource spike, listener conflict, zombie or restart loop.
---

## Confirm ownership before sampling

Use linux-engineer for system-wide pressure, systemd units and resource
limits. Here the target is one process. Host chat has no shell. A guest
PID describes only its namespace. Use `service_snapshot` for host service
evidence if listed, or request the smallest relevant host observation.

Replace NAME, PID, TID, UNIT and PORT with observed values. Never signal
a process by a partial name. Avoid collecting raw arguments, environments,
socket peers, file contents or full traces containing user data.

```sh
pgrep -x NAME   # a pattern for the first 15 characters, with [+] for a plus sign
ps -p PID -o pid,ppid,user,lstart,etime,stat,comm
readlink /proc/PID/exe
readlink /proc/PID/ns/pid /proc/PID/ns/net /proc/PID/ns/mnt
cat /proc/PID/cgroup
pstree -sp PID
```

For a system service check `systemctl show UNIT -p MainPID -p InvocationID -p NRestarts`.
Verify identity again after sampling. A different start time or invocation
means a new observation. A missing proc file may mean exit or restricted access.

## Compare two samples

Run once, wait a short interval, then repeat under comparable load.

```sh
ps -p PID -o pid,stat,time,rss,nlwp,wchan:28,comm
ps -L -p PID -o tid,stat,time,wchan:28,comm
grep -E '^(State|Threads|VmRSS|VmSwap|voluntary_ctxt_switches|nonvoluntary_ctxt_switches):' /proc/PID/status
cat /proc/PID/io
ls -1 /proc/PID/fd | wc -l
```

With sysstat available use `pidstat -t -u -r -d -w -p PID 1 5`.
Compare CPU time, resident KiB, I/O deltas and thread counts. A zero or
hidden wait channel is inconclusive.

- **R and increasing CPU time** — `top -H -b -n 3 -d 1 -p PID` to locate a busy thread. Compare completed work before calling it a loop.
- **S with a futex wait** — `cat /proc/PID/task/TID/wchan` for other threads. Identify a producer or lock owner before diagnosing deadlock.
- **S with pipe wait** — `pgrep -P PID` and inspect pipe IDs below. Check who drains stdout and stderr.
- **D with stalled progress** — `cat /proc/pressure/io` and `iostat -xz 1 3`. Check the relevant mount or device.
- **T or t** — Check `grep '^TracerPid:' /proc/PID/status` and job control. A debugger may own the stop.
- **Z** — Inspect the PPID and its wait logic. Only a parent or reaper can collect the exit status.
- **Growing RSS** — `grep -E '^(Rss|Pss|Private_Dirty|Swap):' /proc/PID/smaps_rollup` over repeated equivalent work
- **Growing descriptor count** — `grep 'Max open files' /proc/PID/limits` and compare counts over time
- **Restart loop** — `journalctl -b -u UNIT -n 40 --no-pager` and compare exit status with restart timestamps

## Pipes and listener conflicts

- Show only anonymous pipe IDs with
  `find /proc/PID/fd -maxdepth 1 -type l -printf '%l\n' | grep '^pipe:'`.
  Compare parent and child. An open writer can prevent EOF. A parent
  waiting before it drains a full pipe can block the child.
- Query TCP with `ss -H -ltnp 'sport = :PORT'`, UDP with
  `ss -H -lunp 'sport = :PORT'`. Compare network namespaces first.
  `lsof -nP -a -p PID -iTCP -sTCP:LISTEN` narrows results to one PID.
- Run an authorized temporary test on a systemd host with a time limit,
  such as `systemd-run --user --scope --quiet --unit=NAME.scope
  -p RuntimeMaxSec=90s -p TimeoutStopSec=3s -- COMMAND`. Stop it with
  `systemctl --user stop NAME.scope` and repeat the port query. Never
  terminate unrelated listeners to free a port.

Report observed identity, interval, deltas, likely cause, competing
explanation and the next discriminating check. If a signal is explicitly
authorized, verify identity immediately before `kill -TERM PID`. Recheck
the process, supervisor and listener. Do not escalate automatically.
