{ pkgs }:
let
  server = builtins.getFlake "github:timfewi/nixos-mcp-rust/867c2e173ce224422739312dfb9d53d0860d84b0";
in
{
  mcp-nixos = server.packages.${pkgs.stdenv.hostPlatform.system}.default;
}
// pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
  ichnora = pkgs.callPackage ./ichnora.nix { };
}
