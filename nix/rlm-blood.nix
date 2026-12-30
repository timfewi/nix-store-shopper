# The kernel behind the cells of `--blood`. Update it with `nix flake update rlm-blood`.
{ pkgs, blood }:
let
  lock = builtins.fromJSON (builtins.readFile ../flake.lock);
  source = fetchTree lock.nodes.rlm-blood.locked;
in
pkgs.runCommand "rlm-blood"
  {
    nativeBuildInputs = [ blood ];
    BLOOD_CC = "${import ./blood-cc.nix { inherit pkgs; }}";
    BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
    BLOOD_TOOLCHAIN_AUTO = "0";
  }
  ''
    export HOME="$TMPDIR"
    cp -r --no-preserve=mode ${source} source
    cd source
    blood --frozen build rlm_kernel.main -o rlm-blood
    ./rlm-blood < tests/session.jsonl | diff -u tests/expected.jsonl -
    install -Dm755 rlm-blood "$out/bin/rlm-blood"
    licenses=$out/share/licenses/rlm-blood
    install -Dm644 LICENSE "$licenses/LICENSE"
    install -Dm644 vendor/jit-blood/LICENSE "$licenses/LICENSE.jit-blood"
    if [ -e vendor/jit-blood/THIRD-PARTY-NOTICES.md ]; then
      cp -r vendor/jit-blood/THIRD-PARTY-NOTICES.md vendor/jit-blood/licenses "$licenses/"
    fi
  ''
