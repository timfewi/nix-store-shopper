# `sangulum`: the package of Sangulum Build with the Sangulum Engine that its lock file names.
#
# Provisional: both projects are in development and can still change their commands and the manifest. Update them with
# `nix flake update sangulum-build`, run `just sangulum` and `just shell-test`, and compare the skills sangulum-build
# and sangulum-engine with `sangulum --help` and `sangulum engine --help`.
{ pkgs, blood }:
let
  inherit (pkgs) lib;
  locked = file: name: fetchTree (builtins.fromJSON (builtins.readFile file)).nodes.${name}.locked;
  build = locked ../flake.lock "sangulum-build";
  engine = locked "${build}/flake.lock" "sangulum-engine";
  outputs = (import "${build}/flake.nix").outputs {
    self = build;
    sangulum-engine = engine;
    nixpkgs = {
      inherit lib;
      legacyPackages.${pkgs.stdenv.hostPlatform.system} = pkgs;
    };
  };
  inherit (outputs.packages.${pkgs.stdenv.hostPlatform.system}) programs;
  # What a build may use besides the declared files.
  tools = lib.makeBinPath (
    [ (import ./offline-blood.nix { inherit pkgs blood; }) ]
    ++ (with pkgs; [
      clang
      bash
      coreutils
      findutils
      gawk
      git
      gnugrep
      gnused
      gnutar
      util-linux
    ])
  );
  # The Engine needs a private state directory and these GNU tools, which a guest with BusyBox lacks. The environment
  # comes first everywhere else.
  gnu = lib.makeBinPath (
    with pkgs;
    [
      gnutar
      coreutils
      findutils
    ]
  );
  started =
    program:
    pkgs.writeShellScriptBin program ''
      if [ -z "''${SANGULUM_HOME-}" ]; then
        state=''${XDG_STATE_HOME:-$HOME/.local/state}
        mkdir -p "$state"
        [ -d "$state/sangulum-engine" ] || mkdir -m 700 "$state/sangulum-engine"
        export SANGULUM_HOME="$state/sangulum-engine"
      fi
      export SANGULUM_BLOOD_V1_PATH="''${SANGULUM_BLOOD_V1_PATH:-${tools}}"
      export BLOOD_CC="''${BLOOD_CC:-${import ./blood-cc.nix { inherit pkgs; }}}"
      export SANGULUM_C_V1_PATH="''${SANGULUM_C_V1_PATH:-${tools}}"
      export SANGULUM_CC="''${SANGULUM_CC:-${pkgs.clang}/bin/clang}"
      export SANGULUM_CXX="''${SANGULUM_CXX:-${pkgs.clang}/bin/clang++}"
      export PATH="${gnu}:''${PATH:+$PATH:}${pkgs.git}/bin"
      exec ${programs}/bin/${program} "$@"
    '';
in
pkgs.buildEnv {
  name = "sangulum";
  paths = map started [
    "sangulum"
    "sangulum-engine"
  ];
  postBuild = ''ln -s ${programs}/share "$out/share"'';
}
