---
name: rlm
description: Solve tasks over large inputs or many files in the guest shell with slices, sub-queries and snapshots.
---

Keep data in files and only conclusions in the conversation. Work in this order.

1. **Measure.** Use `wc -c`, `ls -la` and `fd` before reading. `rg -n` answers
   most location questions without a model.
2. **Slice.** Split at natural boundaries. Keep each slice below the context limit.
3. **Judge.** Use one sub-query per selected chunk. Check its exit status
   before using the answer. Report which slices you did not inspect.
4. **Compute.** Count, sort and join in a Blood cell. Models miscount long
   lists. Keep results with `save("name", value)?` and read them later with
   `let hits: Vec<str> = saved("name")?`. Put a function that you need twice into
   a module with `define` and give it a test.
5. **Change.** Edit in `/work` and compare with `diff -qr /seed /work`. Test the narrowest
   target first, then call `check` if it is available.
6. **Recover.** After two failed attempts, preserve needed work before using `rollback` to
   try a different approach. A rollback starts a fresh guest, so repeat the findings
   you still need in your answer first. Files outside `/work` and saved values
   are lost. Accepted modules stay.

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

- **Inventory** — `pwd`, `ls -la /work`, `fd -t f -e blood /work`
- **Size before reading** — `wc -lc /work/app.log`
- **Find candidate files** — `rg -l 'timeout|failed' /work`
- **Inspect a few matches** — `rg -n -m 5 -C 2 'timeout' /work/app.log`
- **Read a line range** — `sed -n '120,170p' /work/app.log`
- **Count matching lines** — `rg -c 'timeout' /work/app.log`
- **Rank repeated rows** — `sort /work/app.log | uniq -c | sort -nr | head`
- **Inspect JSON structure** — `jq 'type, keys' /work/data.json`
- **Recover truncated output** — `wc -c /out/N` then `sed -n '20,45p' /out/N` using the reported number
- **Compare one edit** — `diff -u /seed/README.md /work/README.md`
- **List changed paths** — `diff -qr /seed /work`

`rg` returns 1 for no match. `diff` returns 1 for differences. Inspect
errors separately. Guest files are copied from tracked checkout paths
with current edits. Untracked host files and Git metadata can be absent.
Compare to /seed to isolate changes made during this session.

## Limit model calls and preserve evidence

First extract candidate lines with their original line numbers. Example
for a trusted local log in a persistent guest shell:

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

With `--blood` a long text can stay outside the conversation. `load` a file,
find places with `execute`, look at them with `slice` and put them to a fresh
model with `ask`. All positions are byte offsets, as `rg -b` prints them. A
slice holds at most 4096 bytes. A cell returns one number, for example the
number of lines:

```blood
pub fn main(ctx: [u8]) -> u64 { ctx.count_byte('\n') }
```

After `fuel_exhausted` cover a part such as `ctx[0..1000000]` and add up.

## Equivalent cells

In Blood collect deterministic results before calling the model:

```blood
let run = bash("rg -n 'timeout' /work/app.log")?
if run.code == 0 {
    save("matches", run.text)?
    say("Saved matching lines")?
} else {
    say("Search exit code: ${run.code}")?
}
```

After success use `let matches: str = saved("matches")?`. Use `define`
for reusable functions and tests. A rejected definition leaves the
previous accepted module in place.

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
temporary files, environment variables, saved values or running services.
A successful check accepts the snapshot. If later changes fail, report
which edits were left out. An unchecked export still needs verification.
Review the final patch, including test changes, before applying it.
