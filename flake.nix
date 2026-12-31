{
  description = "Nix Store Shopper · terminal coding agent with Linux resource and service diagnostics";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/d5cc6833999746cffdfe0598f7bc801a57b887a9";
    runtime.url = "github:NixOS/nixpkgs/c4761e97a7a1219b83355ea42658cecc5f6d9b40";
    # Read from the lock file by nix/rlm-blood.nix.
    rlm-blood = {
      url = "git+https://github.com/timfewi/rlm.blood?shallow=1&submodules=1";
      flake = false;
    };
    # Read from the lock file by nix/sangulum.nix.
    sangulum-build = {
      url = "github:timfewi/sangulum.build";
      flake = false;
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      runtime,
      ...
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
          agent = import ./nix/package.nix {
            inherit pkgs;
            runtime = tools;
          };
        in
        {
          packages =
            (import ./nix/host-tools.nix { inherit pkgs; })
            // {
              default = agent;
              shopper = agent;
              nix-store-shopper = agent;
              inherit (tools) flyctl;
            }
            // nixpkgs.lib.optionalAttrs (system == "x86_64-linux") {
              with-guest = import ./nix/package.nix {
                inherit pkgs;
                runtime = tools;
                withGuest = true;
              };
              sangulum = import ./nix/sangulum.nix {
                inherit pkgs;
                blood = pkgs.callPackage ./nix/blood.nix { };
              };
            };
          shell = pkgs.mkShell (development.env // { inherit (development) packages; });
          check = pkgs.runCommand "shopper-smoke" { } ''
            export HOME="$TMPDIR" FLY_NO_UPDATE_CHECK=1
            ${tools.flyctl}/bin/flyctl tokens create sprites --help > fly-help
            grep -q -- '--name-prefix' fly-help
            ${agent}/bin/shopper --help > agent-help
            grep -q 'chat MODEL' agent-help
            ${agent}/bin/nix-store-shopper chat offline <<< 'hello' > reply
            grep -q 'Offline turn 1' reply
            ${agent}/bin/shopper chat offline 'one message' < /dev/null > reply
            test "$(grep -c 'Offline turn' reply)" = 1
            grep -q 'Offline turn 1 .* one message' reply
            test "$(${agent}/bin/shopper --version)" = 'shopper ${agent.version}'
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
          program = "${self.packages.${system}.default}/bin/shopper";
        };
        flyctl = {
          type = "app";
          meta.description = "Run the pinned Fly.io CLI";
          program = "${self.packages.${system}.flyctl}/bin/flyctl";
        };
      });
      nixosModules.default = import ./nix/module.nix self;
    };
}
