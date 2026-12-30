{ pkgs, runtime }:
let
  blood = pkgs.callPackage ./blood.nix { };
  host = import ./host-tools.nix { inherit pkgs; };
  guest = import ./guest.nix { inherit pkgs blood; };
  outputOf = package: "${builtins.unsafeDiscardOutputDependency package.drvPath}^out";
  agent = withGuest: outputOf (import ./package.nix { inherit pkgs runtime withGuest; });
  inherit (pkgs.stdenv.hostPlatform) isx86_64;
  packages = import ./blood-packages.nix { inherit pkgs blood; };
  # Sangulum Build gives every action an empty package cache, and Blood refuses one of another user.
  isolatedBlood = pkgs.writeShellScriptBin "blood" ''
    if [ -n "$BLOOD_PKG_CACHE" ] && [ -z "$(ls -A "$BLOOD_PKG_CACHE" 2>/dev/null)" ]; then
      mkdir -p "$BLOOD_PKG_CACHE"
      cp -r --no-preserve=mode ${packages}/. "$BLOOD_PKG_CACHE"
    fi
    exec ${blood}/bin/blood "$@"
  '';
  # Keep the derivation available even when the CLI does not compile yet.
  launcher = pkgs.writeShellScriptBin "shopper" ''
    set -e
    agent="${agent false}"
    case " $* " in
      *" --shell "* | *" --blood "* | *" --nix-rlm "*) agent="${agent isx86_64}" ;;
    esac
    package=$(nix --extra-experimental-features nix-command build --no-link --print-out-paths "$agent")
    exec "$package/bin/shopper" "$@"
  '';
in
{
  packages = [
    blood
    pkgs.tmux
    launcher
    runtime.flyctl
    runtime.llama-cpp
  ]
  ++ builtins.attrValues host
  ++ (with pkgs; [
    clang
    just
    nodejs
    jq
    nixfmt
    deadnix
    statix
    shellcheck
    coreutils
  ])
  ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.iproute2;
  env = {
    BLOOD_CC = "${import ./blood-cc.nix { inherit pkgs; }}";
    BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
    BLOOD_TOOLCHAIN_AUTO = "0";
    SANGULUM_BLOOD_V1_PATH = pkgs.lib.makeBinPath (
      [ isolatedBlood ]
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
      ])
    );
    SHOPPER_PI_MODULES = "${runtime.pi-coding-agent}/lib/node_modules/pi-monorepo/node_modules";
    SHOPPER_LLAMA_SERVER = "${runtime.llama-cpp}/bin/llama-server";
    SHOPPER_MCP_NIXOS = "${host.mcp-nixos}/bin/mcp-nixos";
    SHOPPER_ICHNORA = if host ? ichnora then "${host.ichnora}/bin/ichnora" else "";
    SHOPPER_GUEST = if isx86_64 then outputOf guest else "";
    SHOPPER_FLYCTL = "${runtime.flyctl}/bin/flyctl";
  };
}
