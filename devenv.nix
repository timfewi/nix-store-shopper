{ pkgs, ... }:
(import ./nix/development.nix {
  inherit pkgs;
  runtime = import ./nix/runtime.nix;
})
// {
  devenv.latestVersion = "2.4.0";
}
