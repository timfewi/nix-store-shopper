{ pkgs, runtime }:
let
  blood = pkgs.callPackage ./blood.nix { };
in
{
  packages = [
    blood
    runtime.flyctl
  ]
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
    SHOPPER_FLYCTL = "${runtime.flyctl}/bin/flyctl";
  };
}
