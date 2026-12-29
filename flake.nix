{
  description = "Nix Store Shopper · terminal coding agent with Linux resource and service diagnostics";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/d5cc6833999746cffdfe0598f7bc801a57b887a9";
    runtime.url = "github:NixOS/nixpkgs/c4761e97a7a1219b83355ea42658cecc5f6d9b40";
  };

  outputs =
    {
      self,
      nixpkgs,
      runtime,
    }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      each = nixpkgs.lib.genAttrs systems;
      targets = each (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          tools = runtime.legacyPackages.${system};
          development = import ./nix/development.nix {
            inherit pkgs;
            runtime = tools;
          };
          agent = import ./default.nix {
            inherit pkgs;
            runtime = tools;
          };
        in
        {
          packages = {
            default = agent;
            nix-store-shopper = agent;
            inherit (tools) flyctl;
          };
          shell = pkgs.mkShell (development.env // { inherit (development) packages; });
          check = pkgs.runCommand "shopper-smoke" { } ''
            export HOME="$TMPDIR" FLY_NO_UPDATE_CHECK=1
            ${tools.flyctl}/bin/flyctl tokens create sprites --help > fly-help
            grep -q -- '--name-prefix' fly-help
            ${agent}/bin/nix-store-shopper --help > agent-help
            grep -q 'chat MODEL' agent-help
            ${agent}/bin/nix-store-shopper chat offline <<< 'hello' > reply
            grep -q 'Offline turn 1' reply
            touch "$out"
          '';
        }
      );
    in
    {
      packages = each (system: targets.${system}.packages);
      devShells = each (system: {
        default = targets.${system}.shell;
      });
      checks = each (system: {
        smoke = targets.${system}.check;
      });
      apps = each (system: {
        default = {
          type = "app";
          meta.description = "Start Nix Store Shopper";
          program = "${self.packages.${system}.default}/bin/nix-store-shopper";
        };
        flyctl = {
          type = "app";
          meta.description = "Run the pinned Fly.io CLI";
          program = "${self.packages.${system}.flyctl}/bin/flyctl";
        };
      });
      nixosModules.default =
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
        };
    };
}
