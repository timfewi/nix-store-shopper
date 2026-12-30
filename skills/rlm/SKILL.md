---
name: rlm
description: Solve tasks over large inputs or many files in the guest shell with slices, sub-queries and snapshots.
---

Keep data in files and only conclusions in the conversation. Work in this order.

1. **Measure.** Use `wc -c`, `ls -la` and `fd` before reading. `rg -n` answers
   most location questions without a model.
2. **Slice.** Cut on natural boundaries, for example
   `split --line-bytes=12000 big.txt /tmp/part.`. Keep each slice well below
   the model's context.
3. **Judge.** Use `ask` only when the answer needs understanding.
   `for part in /tmp/part.*; do ask "List the errors, or say none." < "$part"; done > /tmp/notes`
   Each call costs one sub-query. Combine the notes with a final `ask` or code.
4. **Compute.** Count, sort and join in a Blood cell. Models miscount long
   lists. Keep results with `save("name", value)?` and read them later with
   `let hits: Vec<str> = saved("name")?`. Put a function that you need twice into
   a module with `define` and give it a test.
5. **Change.** Edit in `/work` and compare with `git diff`. Test the narrowest
   target first, then call `check` if it is available.
6. **Recover.** After two failed attempts at the same idea, call `rollback` and
   try a different one. A rollback starts a fresh guest, so repeat the findings
   you still need in your answer first. Files outside `/work` and saved values
   are lost. Accepted modules stay.

In a Nix session write the same steps as cells. For example
`parts = slices 200 (read "/work/app.log");` cuts a text every 200 lines and
`notes = map (ask "List the errors, or say none.") parts;` judges each slice
once, when its note is first shown. Names replace saved values.

Start long commands in the background with output in a file and look at it
later. A failed `ask` returns a nonzero status, so test it before using the
answer. Report which slices you did not inspect.
