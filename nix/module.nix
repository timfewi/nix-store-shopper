self:
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.programs.nix-store-shopper;
  packages = self.packages.${pkgs.stdenv.hostPlatform.system};
in
{
  options.programs.nix-store-shopper = {
    enable = lib.mkEnableOption "Nix Store Shopper";
    withFlyctl = lib.mkEnableOption "the standalone Fly.io CLI";
  };
  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ packages.default ] ++ lib.optional cfg.withFlyctl packages.flyctl;
  };
}
