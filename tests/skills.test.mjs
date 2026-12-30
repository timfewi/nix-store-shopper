import test from "node:test";
import assert from "node:assert/strict";
import { listSkills, selectSkills } from "../build/lib/skills.mjs";
import { sessionTools } from "../build/lib/tools/index.mjs";

test("the installed allowlist resolves aliases and preserves file arguments", () => {
  const list = listSkills()
    .split("\n")
    .map((line) => line.split(" ")[0]);
  assert.deepEqual(list, [
    "ichnora-memory",
    "linux-engineer",
    "process-debugging",
    "nix-native",
    "git-expert",
    "blood",
    "sangulum-build",
    "sangulum-engine",
    "nixos-mcp-rust",
    "rlm",
  ]);
  const { args, skills } = selectSkills([
    "--skill",
    "sangulum.build",
    "README.md",
    "--skill=blood",
    "--skill=sangulum-build",
  ]);
  assert.deepEqual(args, ["README.md"]);
  assert.deepEqual(
    skills.map((s) => s.name),
    ["sangulum-build", "blood"],
  );
  assert.deepEqual(selectSkills([]).skills, []);
  for (const bad of [[], ["../outside"], ["__proto__"], ["unknown"]]) {
    assert.throws(
      () => selectSkills(["--skill", ...bad]),
      /Unknown or missing/,
    );
  }
});

test("skill selection grants no tools and the Nix tool is opt-in", () => {
  const { args } = selectSkills([
    "--plain",
    "--skill",
    "nixos-mcp-rust",
    "--skill",
    "ichnora-memory",
  ]);
  assert.deepEqual(sessionTools(args, true).tools, []);
  const { tools } = sessionTools([...args, "--nix"], true);
  assert.deepEqual(
    tools.map((t) => t.name),
    ["nix_inputs"],
  );
  assert.equal(tools[0].parameters.additionalProperties, false);
});
