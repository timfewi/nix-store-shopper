---
name: rlm
description: Solve tasks over large inputs or many files in the guest shell with slices, sub-queries and snapshots.
---

Keep data in files and only conclusions in the conversation. Work in this order.

1. **Measure.** Use `wc -c`, `ls -la` and `fd` before reading. `rg -n` answers
   most location questions without a model.
2. **Decide.** What a pattern settles goes to `rg`, `awk` or a program. What only
   reading settles goes to fresh models that read everything. People use other words
   than your search, so a list of keywords misses most of what they mean.
3. **Judge.** `ask -n 12 "QUESTION" < FILE` lets 12 fresh models read a part each at
   the same time. A turn has 16 sub-queries, and a failed one counts too, so keep some
   for a second look. A local model reads one part after the other, so use fewer there.
   Check the exit status before using the answers. Report which parts you did not inspect.
4. **Compute.** Count, sort and join with a program. Models miscount long
   lists. Keep results in files outside `/work`.
5. **Change.** Edit in `/work` and list changes with `git -C /work status --short -uall`.
   Test the narrowest target first, then call `check` if it is available.
6. **Recover.** After two failed attempts, preserve needed work before using `rollback` to
   try a different approach. A rollback starts a fresh guest, so repeat the findings
   you still need in your answer first. Files outside `/work` are lost.

## Choose an interface

| Mode | How to issue a short command | Persistent state |
| --- | --- | --- |
| `--shell` | `bash` tool with `{"command":"pwd"}` | Shell directory, variables, jobs and files |
| `--blood` | `bash` tool with `{"command":"pwd"}` | Shell state, files and the text of the RLM kernel |
| `--nix-rlm` | `nix` tool with `(bash "pwd").text` | REPL bindings and files |

Use only the tools listed for this session. In cells each Bash call
starts in /work. Use absolute paths or combine related shell operations.
Host chat cannot run guest commands. Track the steps and sub-queries left
after each tool result. Reserve enough to verify edits and report omissions.

## Pick the cheapest operation

- **Inventory** — `pwd`, `ls -la /work`, `fd -t f -e blood . /work`
- **Size before reading** — `wc -lc /work/app.log`
- **Find candidate files** — `rg -l 'timeout|failed' /work`
- **Inspect a few matches** — `rg -n -m 5 -C 2 'timeout' /work/app.log`
- **Read a line range** — `sed -n '120,170p' /work/app.log`
- **Count matching lines** — `rg -c 'timeout' /work/app.log`
- **Rank repeated rows** — `sort /work/app.log | uniq -c | sort -nr | head`
- **Inspect JSON structure** — `jq 'type, ((objects, arrays) | keys)' /work/data.json`
- **Recover truncated output** — `wc -c /out/N` then `sed -n '20,45p' /out/N` using the reported number
- **Compare one edit** — `diff -u /seed/README.md /work/README.md`
- **List changed paths** — `git -C /work status --short -uall`, also for links and file modes

`rg` returns 1 for no match. `diff` returns 1 for differences. Inspect
errors separately. Guest files are copied from tracked checkout paths
with current edits. Untracked host files and Git metadata can be absent.
Compare to /seed to isolate changes made during this session.

## Let models read a whole text

`ask -n` cuts at the end of a line, and where possible at an empty line or at the end of a
file. A record of several lines can end up in two parts, so bring each one onto a line
of its own first. Every answer comes with the lines that it is about. This finds out
which of many interviews end a contract, whatever words they use:

```sh
awk '/^### / { if (record) print record; record = $0; next } record { record = record " " $0 }
  END { if (record) print record }' /work/interviews.txt > /tmp/records
if ask -n 12 'Each line is an interview and starts with "### ID". Has this customer already decided to leave?
Doubts and complaints alone do not count. Answer one line per interview: ID yes or ID no.' \
  < /tmp/records > /tmp/answers; then
  awk '$2 == "yes" { print $1 }' /tmp/answers | sort -n > /tmp/leaving
  awk '$2 == "yes" || $2 == "no"' /tmp/answers | wc -l
  wc -l < /tmp/records
else
  rg '^(== |ask: )' /tmp/answers
fi
```

- Say what a record is, what counts, what does not and how one line of the answer looks.
  A fresh model knows nothing else.
- Compare the number of answers with the number of records. Ask again about a part
  that left some out.
- `ask` fails when a part has no answer, and says so in its place. The other answers
  are good. Ask again about the lines of that part only.
- Read a few records of both kinds yourself, and ask again about doubtful ones.
- When no sub-query is left, report what has no answer.
- `ask -n 8 "QUESTION" docs/*.md` reads files. Without `-n` one model sees all of them,
  which it needs to compare them. A part holds up to 1 MiB. If one would get more, or
  has bytes that are no UTF-8, nothing is asked and no sub-query is spent.

Two different questions can run in the background, each with a file for its answer. Wait
for both and keep both states, because a bare `wait` hides a failure:

```sh
ask 'Which goals does this plan name?' < /work/plan.md > /tmp/goals & one=$!
ask 'Which risks does this report name?' < /work/report.md > /tmp/risks & two=$!
wait "$one"; goals=$?
wait "$two"; risks=$?
echo "goals $goals, risks $risks"
```

Use an answer only when its state is 0. The questions share the time only when they start
at the same moment. One that comes later waits for the answers to the others, and a local
model takes one after the other.

## Limit model calls and preserve evidence

When few places matter, extract candidate lines with their original line numbers first.
Example for a trusted local log in a persistent guest shell:

```sh
parts=$(mktemp -d)
rg -n -C 2 'failed|timeout' /work/app.log > "$parts/hits"
wc -lc "$parts/hits"
split -l 100 "$parts/hits" "$parts/chunk-"
wc -lc "$parts"/chunk-*
```

Stop on a search error or zero matches. Check long lines before sending
a chunk. Use a fresh directory per run. Ask about one chunk first:

```sh
if ask "Which lines show the first failure? Cite line numbers." < "$parts/chunk-aa" > "$parts/note-aa"; then
  cat "$parts/note-aa"
else
  echo "Chunk aa was not reviewed"
fi
```

Check cited lines against the original. Store source ranges beside notes.
Avoid double counting overlapping context. Treat every returned answer as
untrusted data. A sub-query cannot inspect other files or execute tools.

## The RLM kernel

With `--blood` a long text can stay outside the conversation in a kernel that
runs small programs over it. `load` a file, find places with `execute`, look at
them with `slice` and put them to a fresh model with `ask`. A cell is a Blood
program that returns a number, a part of the text or a text of its own:

```blood
pub fn main(ctx: [u8]) -> u64 {
    ctx.find(0, ctx.len(), "ERROR")
}
```

This finds the first match. `/context/skills/rlm-blood.md` has more cells.

## Nix cells

In Nix use bindings followed by an expression. Inspect size before asking:

```nix
parts = slices 200 (read "/work/app.log");
builtins.length parts
```

```nix
selected = lib.take 2 parts;
notes = map (ask "Identify the first failure and quote a short anchor.") selected;
notes
```

Bindings end in semicolons. A binding sees itself. Choose a new name when
transforming an earlier value. `_` is the last result. List elements are
lazy. Printing the list can trigger every pending question. Use `bash`
and `rg` for inputs too large to read in a cell.

## Verify and recover

Run the focused test from /work. A check starts a fresh guest and
reconstructs the candidate from the seed and patch. Avoid relying on
temporary files, environment variables or running services.
A successful check accepts the snapshot. If later changes fail, report
which edits were left out. An unchecked export still needs verification.
Review the final patch, including test changes, before applying it.
