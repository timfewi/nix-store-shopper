#!/usr/bin/env bash
# Three chats with the local model: one that has to read a file and one plain question each.
set -euo pipefail
file=cli/package.blood
version=$(sed -nE 's/^ *toolchain: *"([^"]+)".*/\1/p' "$file")
prompts="Use the read tool on $file. What value is set for toolchain? Answer only with the version.
What is 4+4? Reply with just the number.
/quit"
errors=$(mktemp)
ready=$(mktemp)
trap 'rm -f "$errors" "$ready"' EXIT
since() { echo "$((($(date +%s%N) - $1) / 1000000))"; }
# Note when the first line arrives and pass everything on. A program that ends without one was never ready.
watch_ready() {
  local first
  echo null > "$ready"
  IFS= read -r first || return 0
  since "$1" > "$ready"
  printf '%s\n' "$first"
  cat
}
passed=0
total=0
for run in 1 2 3; do
  started=$(date +%s%N)
  code=0
  reply=$(build/nix-store-shopper chat local "$file" <<< "$prompts" 2> "$errors" | watch_ready "$started") || code=$?
  wall=$(since "$started")
  total=$((total + wall))
  turns=$(sed -n 's/^MEASURE //p' "$errors" | jq -cs .)
  answers=$(tail -n +2 <<< "$reply" | sed 's/ *$//' | jq -cRs 'rtrimstr("\n") | split("\n")')
  ok=$(jq -n --argjson code "$code" --argjson turns "$turns" --argjson answers "$answers" --arg version "$version" '
    $code == 0 and ($turns | length) == 2 and all($turns[]; .modelCompleted and .toolFailures == 0)
    and $turns[0].tools == ["host/read"] and $turns[1].tools == [] and $answers == ["[read] " + $version, "8"]')
  if [[ $ok == true ]]; then passed=$((passed + 1)); fi
  jq -cn --argjson run "$run" --argjson ok "$ok" --argjson readyMs "$(cat "$ready")" --argjson wallMs "$wall" --argjson turns "$turns" \
    '{$run, $ok, $readyMs, $wallMs, $turns}'
done
jq -cn --argjson passed "$passed" --argjson total "$total" \
  '{$passed, trials: 3, totalMs: $total, msPerSuccess: (if $passed > 0 then ($total / $passed | round) else null end)}'
[[ $passed == 3 ]]
