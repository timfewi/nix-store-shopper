---
name: git-expert
description: Inspect Git roots, worktrees, staged changes, history, merge conflicts, submodules, packfiles and optional Git tools.
---

## Identify the checkout before acting

In host chat suggest commands unless a suitable tool is present. In the
Shopper guest, /work is a copy whose only commit is named `seed`. Status
and diff show what changed since the copy. They say nothing about the staged
state or the history of the original. `git log` and `git blame` name the
seed only, so report that history needs the original repository. Never
initialize a repository to recover it. Guest remotes are offline.

```sh
git rev-parse --show-toplevel
git status --short --branch
git diff --stat
git diff --cached --stat
```

Stop if the root is unexpected. Status columns are index then worktree.
`??` means untracked. An empty unstaged diff can coexist with staged changes.
Preserve existing work. Replace uppercase arguments with verified values,
quote paths and separate paths from revisions with `--`. Use `git -C DIR ...`
to query another directory without changing the shell. Git reads `*`, `?` and
`[` in PATH as a pattern. For names with these characters use
`git --literal-pathspecs COMMAND`.

## Locate metadata and refs

| Question | Command |
| --- | --- |
| Inside a checkout or bare repository? | `git rev-parse --is-inside-work-tree` and `git rev-parse --is-bare-repository` |
| Current directory relative to root | `git rev-parse --show-prefix` |
| Worktree metadata and shared objects | `git rev-parse --absolute-git-dir` and `git rev-parse --path-format=absolute --git-common-dir` |
| Actual index path | `git rev-parse --git-path index` |
| Parent of a submodule | `git rev-parse --show-superproject-working-tree` |
| Shallow history | `git rev-parse --is-shallow-repository` |
| Commit identity | `git rev-parse --verify --end-of-options 'HEAD^{commit}'` |
| Branch or detached HEAD | `git symbolic-ref --quiet --short HEAD` or `git branch --show-current` |
| Upstream if configured | `git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}'` |
| Local branches and worktrees | `git branch -vv` and `git worktree list --porcelain` |
| Local and remote-tracking refs | `git for-each-ref --format='%(refname:short) %(objectname:short)' refs/heads refs/remotes` |
| Configuration source | `git config --show-origin --get core.hooksPath` |

An empty branch name can indicate detached HEAD. A new repository may have
no commit yet. A missing upstream is normal. Remote-tracking refs describe
the last local observation. Never assume they are up to date.

## Review and explain a change

| Goal | Command |
| --- | --- |
| Worktree versus index | `git diff -- PATH` |
| Index versus HEAD | `git diff --cached -- PATH` |
| Tracked edits versus HEAD | `git diff HEAD -- PATH` |
| Check whitespace in both layers | `git diff --check` and `git diff --cached --check` |
| Tracked file and mode | `git ls-files --stage -- PATH` |
| Untracked files | `git ls-files --others --exclude-standard` |
| Explain an ignore rule | `git check-ignore -v -- PATH` |
| Attributes and filters | `git check-attr -a -- PATH` |
| Rename history for one file | `git log --follow --oneline -n 20 -- PATH` |
| Who last changed lines? | `git blame -L 10,30 -- PATH` then `git show COMMIT -- PATH` |
| Count of a literal changed | `git log -S'oldName' --oneline -- PATH` |
| Added or removed lines match | `git log -G'pattern' -p -n 5 -- PATH` |
| Search an earlier tree | `git grep -n -e 'pattern' REV -- PATH` |
| Read without checking out | `git show REV:PATH` or `git show :PATH` for the index |
| Check patch applicability | `git -C ROOT apply --check /ABSOLUTE/FILE.patch`, as Git skips paths outside the current directory |

Use repository-relative paths for `REV:PATH`. For machine parsing use
`git status --porcelain=v2 -z` and a NUL-aware reader.

## Divergence, conflicts and recovery

- Find the common ancestor with `git merge-base BASE HEAD`. Compare the
  proposed changes with `git diff --stat BASE...HEAD`. Use `git diff BASE HEAD`
  for the two snapshots. `git rev-list --left-right --count BASE...HEAD`
  counts commits unique to each side. Inspect with
  `git log --left-right --graph --oneline BASE...HEAD`.
- After a rebase compare patch series with
  `git range-diff OLD_BASE..OLD_TIP NEW_BASE..NEW_TIP`. Check ancestry with
  `git merge-base --is-ancestor A B`. Exit 0 means yes, 1 means no.
- For conflicts inspect `git status` and `git ls-files -u`. Use
  `git show :1:PATH` for the base, `git show :2:PATH` for ours and
  `git show :3:PATH` for theirs. Some stages may be absent. During rebase,
  ours is the rebased side and theirs is the commit being replayed.
- Find a lost tip with `git reflog show --date=iso -n 20 HEAD` then
  `git show --stat COMMIT`. For stashes use `git stash list` and
  `git stash show -p 'stash@{0}'`. Preserve evidence before recovery.
- For a reproducible regression in an authorized clean checkout use
  `git bisect start BAD GOOD`, test each revision, mark `git bisect good`,
  `git bisect bad` or `git bisect skip` and finish with `git bisect reset`.
  Never interrupt a pre-existing bisect. Avoid destructive resets, cleanup,
  rewriting history or pushing without specific authorization.

## Objects, packs, bundles and dependencies

- Inspect the tree with `git ls-tree -r -l HEAD -- PATH`. Use
  `git cat-file -t OID` and `git cat-file -s OID` before printing a small
  object with `git cat-file -p OID`.
- Measure storage with `git count-objects -vH`. Locate pack indexes with
  `git rev-parse --git-path objects/pack`. Use `git verify-pack -s FILE.idx`
  for statistics only and `git verify-pack -v FILE.idx` for full verification.
  `git fsck --full` can be expensive. Preserve corrupt repositories before repair.
- Inspect an offline bundle with `git bundle list-heads FILE.bundle` and
  `git bundle verify FILE.bundle`. Missing prerequisite commits may mean an
  incremental bundle needs its base.
- Compare recorded submodule commits with `git submodule status --recursive`
  and `git diff --submodule=log`. A leading minus means uninitialized,
  plus means a different checkout. Check `git sparse-checkout list` for
  sparse paths. Avoid fetching or initializing dependencies during diagnosis.

## Optional packages

Use `git help -a` and `command -v git-lfs` or the corresponding executable
to check availability. These examples do not install anything.

| Tool | When to use it |
| --- | --- |
| Git LFS | `git lfs ls-files` and `git lfs status` for large-file pointers |
| git-sizer | `git-sizer --verbose` for repository size and shape |
| delta | `git -c core.pager=delta diff` for interactive diff review |
| tig | `tig status` for interactive index inspection |
| git-filter-repo | `git filter-repo --help` before planning a history rewrite |
| git-absorb | `git absorb --dry-run` to preview fixups from staged edits |
| GitHub CLI | `gh pr view NUMBER` only with authorized network and account access |

Report the root, revision, relevant paths and the evidence for the conclusion.
Distinguish pre-existing edits from changes you made.
