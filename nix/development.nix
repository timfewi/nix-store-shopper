{ pkgs, runtime }:
let
  blood = pkgs.callPackage ./blood.nix { };
  host = import ./host-tools.nix { inherit pkgs; };
in
{
  packages = [
    blood
    runtime.flyctl
    runtime.llama-cpp
  ]
  ++ builtins.attrValues host
  ++ (with pkgs; [
    clang
    just
    nodejs
    secretspec
    sops
    age
    jq
    nixfmt
    coreutils
  ])
  ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.iproute2;
  env = {
    BLOOD_CC = "${pkgs.clang}/bin/clang";
    BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
    BLOOD_TOOLCHAIN_AUTO = "0";
    SHOPPER_PI_MODULES = "${runtime.pi-coding-agent}/lib/node_modules/pi-monorepo/node_modules";
    SHOPPER_LLAMA_SERVER = "${runtime.llama-cpp}/bin/llama-server";
    SHOPPER_MCP_NIXOS = "${host.mcp-nixos}/bin/mcp-nixos";
    SHOPPER_ICHNORA = if host ? ichnora then "${host.ichnora}/bin/ichnora" else "";
    SHOPPER_FLYCTL = "${runtime.flyctl}/bin/flyctl";
  };
}
