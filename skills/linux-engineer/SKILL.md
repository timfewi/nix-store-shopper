---
name: linux-engineer
description: Diagnose Linux services, restarts, process identity, CPU and memory pressure, disk usage and listening ports.
---

## Identify the machine first

- In Shopper host chat there is no shell. For a system service call
  `service_snapshot` with `{"unit":"example.service"}` if listed. Ask for
  the relevant lines of `/system` or `/budget` when capacity matters. Those
  slash commands print in the user's terminal.
- Guest shell commands measure the offline VM. Check `uname -srmo`,
  `cat /proc/1/comm` and `cat /proc/self/cgroup`. Do not infer host service
  state from the guest. Use `command -v systemctl` before assuming it exists.
- Below, use the actual target terminal. Replace UNIT with a full service
  name and PID with a verified positive process ID. Pick the row matching
  the symptom. Limit logs and redact tokens, arguments and private data.

## Failed or restarting service

For user services use `systemctl --user` and `journalctl --user` throughout.
The Shopper snapshot covers system services only.

| Question                     | Command                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------- |
| Which unit failed?           | `systemctl --failed --no-pager`                                                 |
| Loaded, running or stopped?  | `systemctl show UNIT -p LoadState -p ActiveState -p SubState -p Result`         |
| Why did it exit?             | `systemctl show UNIT -p ExecMainCode -p ExecMainStatus -p NRestarts -p Restart` |
| What happened this boot?     | `journalctl -b -u UNIT -n 60 --no-pager`                                        |
| What happened before reboot? | `journalctl -b -1 -u UNIT -n 40 --no-pager`                                     |
| What files define it?        | `systemctl show UNIT -p FragmentPath -p DropInPaths -p NeedDaemonReload`        |
| What is on disk?             | `systemctl cat UNIT --no-pager`                                                 |
| What did the manager load?   | `systemctl show UNIT -p ExecStart -p User -p WorkingDirectory`                  |
| What starts it?              | `systemctl list-dependencies --reverse UNIT --no-pager`                         |
| Which process and cgroup?    | `systemctl show UNIT -p MainPID -p InvocationID -p ControlGroup`                |

Stop if the unit is missing. Check the manager and spelling. MainPID 0 means
there is no current main PID to inspect. Otherwise use `readlink /proc/PID/exe`
and `ps -p PID -o pid,ppid,stat,etime,comm`. Recheck MainPID and InvocationID
afterward. Discard mixed samples if either changed.

`needsReload=yes` indicates changed unit files. A snapshot with
`relation=no-direct-reference` can reflect a wrapper or interpreter. Compare
drop-ins and trace `nix why-depends UNIT_STORE EXECUTABLE_STORE` using the
two store roots. A missing executable due to permissions leaves identity
unknown. Do not restart a service on that evidence.

## Slow workload or out of memory

Start with `uptime`, `free -h` and `vmstat 1 5`. Ignore the first vmstat row
for interval comparisons. Use `cat /proc/pressure/{cpu,memory,io}` for
machine-wide stalls. To isolate one service on cgroup v2, replace GROUP
with its nonempty ControlGroup value without the leading slash.

| Symptom             | Read                                                        | Interpret                                                                |
| ------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| CPU capped          | `cat /sys/fs/cgroup/GROUP/cpu.max`                          | Quota divided by period gives CPU equivalents. max means no local quota. |
| Throttling          | `cat /sys/fs/cgroup/GROUP/cpu.stat`                         | Compare nr_throttled and throttled_usec over the same interval.          |
| Restricted CPUs     | `cat /sys/fs/cgroup/GROUP/cpuset.cpus.effective`            | Check allowed CPU IDs before choosing workers.                           |
| Memory limit        | `cat /sys/fs/cgroup/GROUP/memory.{current,high,max,events}` | Compare usage in bytes and changes in high, oom and oom_kill.            |
| Task creation fails | `cat /sys/fs/cgroup/GROUP/pids.{current,max,events}`        | Check whether the max event count rises.                                 |
| Stalls              | `cat /sys/fs/cgroup/GROUP/{cpu,memory,io}.pressure`         | Compare some avg10 during the slowdown.                                  |

Check parent limits too. Missing counters mean unavailable evidence. A single
historical OOM count cannot date a failure. Compare `journalctl -k -b -g 'oom|Killed process' -n 20 --no-pager`
with the service timestamps.

## Disk, paths and local sockets

- Full disk → `df -hT .` for bytes, `df -i .` for inodes, then
  `du -xhd1 . | sort -h | tail` for large directories on that filesystem.
- Permission denied → `id`, `namei -l PATH`, `stat PATH` and
  `findmnt -T PATH`. Compare with the service user and mount flags.
- Port conflict → `ss -ltnp 'sport = :8080'` for TCP, `ss -lunp` for UDP,
  `ss -lxnp` for Unix sockets. Check bind address and namespace. Process
  details may be hidden. Do not kill an unidentified listener.

Report the target, observation and remaining uncertainty. Propose one
reversible change. Prefer a temporary user scope for resource experiments.
Verify enforced limits and repeat the same measurement under the same load.

## Run a bounded command with systemd-run

Use a terminal with a working systemd user manager. Check `systemctl --user show -p Version` first. If unavailable, report the missing manager. A scope
controls resources and lifetime. It provides no isolation for untrusted code.

Replace COMMAND and ARG with the trusted program and its arguments. Keep
the separator `--`. For a temporary test or preview, run in the foreground:

```sh
systemd-run --user --scope --quiet -p RuntimeMaxSec=90s -p TimeoutStopSec=3s -- COMMAND ARG
```

`RuntimeMaxSec` starts shutdown after 90 seconds. `TimeoutStopSec` bounds
the stop phase. Stop earlier when finished. To measure a named run in a
second terminal, choose a fresh name and add resource limits as needed:

```sh
systemd-run --user --scope --quiet -p RuntimeMaxSec=90s -p TimeoutStopSec=3s \
  --unit=worker-check-42.scope -p CPUQuota=150% -p MemoryHigh=768M \
  -p MemoryMax=1G -p TasksMax=128 -- COMMAND ARG
```

- `CPUQuota=150%` allows 1.5 CPUs of time in aggregate. `CPUWeight=50`
  changes relative priority under contention. `AllowedCPUs=0-1` restricts
  placement only if these CPUs are available.
- `MemoryHigh` pressures the workload into reclaim. `MemoryMax` can cause
  OOM kills. `TasksMax` includes threads. `IOWeight=50` requests relative
  I/O priority where supported. Add each property separately with `-p`.
- While running, inspect `systemctl --user status worker-check-42.scope --no-pager`
  and `systemctl --user show worker-check-42.scope -p ControlGroup -p CPUQuotaPerSecUSec -p MemoryCurrent -p MemoryMax -p TasksCurrent -p TasksMax`.
  Verify with the cgroup files above. A parent can impose tighter limits.
- Stop only your own run with `systemctl --user stop worker-check-42.scope`.
  Verify with `systemctl --user is-active worker-check-42.scope` and
  `ss -H -ltn 'sport = :8080'` using the actual port. Expect no listener.

## Find the process and measure its resources

Check `command -v TOOL` for optional tools. Use the actual numeric PID.
Check start time and executable again if a process disappears or restarts.

- **Exact process name** — `pgrep -x NAME`. NAME is a pattern, so write `[+]` for a plus sign.
- **Identity and age** — `ps -p PID -o user,pid,ppid,lstart,etime,stat,comm`
- **Parent chain and children** — `pstree -sp PID` and `pgrep -P PID`
- **Highest average CPU** — `ps -eo pid,ppid,pcpu,rss,comm --sort=-pcpu | head`
- **Largest resident sets in KiB** — `ps -eo pid,rss,vsz,comm --sort=-rss | head`
- **Busy threads** — `ps -L -p PID -o tid,psr,pcpu,stat,wchan,comm`
- **Five one-second samples** — `pidstat -u -r -d -w -p PID 1 5`
- **Fallback sampling** — `top -b -n 3 -d 1 -p PID`
- **Shared memory attribution** — `grep -E '^(Rss|Pss|Swap):' /proc/PID/smaps_rollup`
- **I/O counters** — `cat /proc/PID/io` twice and compare read_bytes and write_bytes
- **Descriptors and limits** — `ls -1 /proc/PID/fd | wc -l` and `prlimit --pid PID`
- **Allowed CPUs and scheduling** — `taskset -pc PID`, `chrt -p PID` and `ionice -p PID`
- **Unit and controller membership** — `systemctl status PID --no-pager` and `cat /proc/PID/cgroup`
- **System-wide saturation** — `mpstat -P ALL 1 3`, `iostat -xz 1 3` and `systemd-cgtop -b -n 3`

`ps` CPU is averaged over process lifetime. Prefer interval samples for
spikes. RSS counts shared pages in each process. PSS apportions them.
`D` means uninterruptible sleep. Inspect the wait channel and I/O before
assuming CPU saturation. `Z` means the parent has yet to reap the child.
