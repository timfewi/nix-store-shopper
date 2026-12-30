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
    withGuest = lib.mkEnableOption "the virtual machine for `chat --shell`, `--blood` and `--nix-rlm` on x86-64";
    withFlyctl = lib.mkEnableOption "the standalone Fly.io CLI";
  };
  config = lib.mkIf cfg.enable {
    environment.systemPackages = [
      (if cfg.withGuest then packages.with-guest else packages.default)
    ]
    ++ lib.optional cfg.withFlyctl packages.flyctl;
  };
}
