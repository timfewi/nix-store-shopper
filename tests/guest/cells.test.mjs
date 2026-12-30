import test, { suite } from 'node:test'
import assert from 'node:assert/strict'
import { guestPrompt } from '../../build/lib/prompt.mjs'
import { cells, chat, check, hits, kernel, project, shopper } from './support.mjs'

suite('Blood kernel', { concurrency: 4 }, () => {
  test('Nix and Blood work offline in the shell', async t => {
    const { bash } = await kernel(t)
    const nix = await bash('nixr "hello.pname"; nixr "x = 41"; nixr "x + 1"; nixr "1 +" || echo refused')
    assert.match(nix.text, /^hello\ndefined x\n42\n[^]*refused\n\[exit 0/)
    assert.match((await bash('nixr "\\"nixr-ready\\""; nixr "20 + 3"; nixr "[ 1 { a = 2; } ]" | wc -l')).text, /^nixr-ready\n23\n4\n/)
    await bash(`cat > /tmp/sum.blood <<'END'
  pub fn main() -> u8 needs { std.sys.Stdio } fails { std.sys.IoError } {
      let total: u64 = 0
      for n in 1..=100 { total += n }
      std.sys.Stdio.write_out("$total\\n")?
      0
  }
END`)
    const blood = await bash('blood run /tmp/sum.blood')
    assert.match(blood.text, /^5050\n\[exit 0/, blood.text)
  })

  test('Blood cells share typed values, modules and sub-queries', async t => {
    const { prompts, bash } = await kernel(t)
    const cell = cells(bash)
    const accepted = await cell('define logs', hits)
    assert.equal(accepted.code, 0, accepted.text)
    await cell('run', 'let out = bash("printf \'ok\\nerror 1\\n\'; exit 3")?\nsave("hits", hits(out.text, "error"))?\nsay("status ${out.code}")?')
    const later = await cell('run', 'let kept: Vec<Hit> = saved("hits")?\nsay(ask("What is this?", kept[0].text)?)?\nsay("line ${kept[0].line}")?')
    assert.match(later.text, /^answer 1\nline 2\n\[exit 0/, later.text)
    assert.match(prompts[0], /What is this\?\n\nerror 1/)

    assert.match((await cell('run', 'say(missing)?')).text, /unbound_name[^]*\[exit 65/)

    const example = /^Example: (let run = [^]*? logs"\)\?)$/m.exec(guestPrompt({ mode: '--blood', skills: [] }))[1]
    assert.match((await cell('run', example)).text, /^0 logs\n\[exit 0/)
    const parsed = await cell('run', 'let run = bash(r#"echo "$((40 + 2))" | tr -d \'\\n\'"#)?\nsay("${std.num.parse_u64(run.text)? + 1} ${std.num.parse_u64("x") ?? 7} $$")?')
    assert.match(parsed.text, /^43 7 \$\n\[exit 0/, parsed.text)
    assert.match((await bash("blood guide language | head -1; cd ~/session && blood map --sig std/text.blood | grep -c 'fn std.text.trim'")).text, /^# Blood Language\n[1-9]/)
  })

  test('a Blood session has no other way to act than cells', t => {
    const { root, directory } = project(t)
    const run = chat(root, directory, shopper, ['offline', '--blood', '--check', check],
      'say(bash("cat value")?.text)?\nstd.sys.write_text("value", "good\\n")?\n/quit\n')
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /Blood kernel[^]*\[blood\][^]*\nbad\n[^]*Patch · check passed · value · git -C/)
    assert.doesNotMatch(run.stdout, /^\$ /m)
  })
})
