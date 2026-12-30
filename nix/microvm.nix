# Disposable QEMU guest with its own Nix database and no host shares.
{
  interactive ? false,
}:
let
  source = fetchTree {
    type = "github";
    owner = "microvm-nix";
    repo = "microvm.nix";
    rev = "2439516f8a0021296b2ffc10d5cd67f984263ae8";
    narHash = "sha256-GwexaK7LLtI1jiKCI2K31xhmishSUhwZUXqPcvJS9ng=";
  };
  nixpkgs = fetchTree {
    type = "github";
    owner = "NixOS";
    repo = "nixpkgs";
    rev = "1e69be93f90631933f1b6cb823bc985c152d2575";
    narHash = "sha256-HMxPvn+E8xe2pPmMSAfY5wTMsLiTMo8adcwFCTZ0T9A=";
  };
  shopper = import ./package.nix { };
  guest = import "${nixpkgs}/nixos" {
    configuration =
      {
        config,
        pkgs,
        lib,
        ...
      }:
      {
        imports = [
          "${source}/nixos-modules/microvm"
          (import ./module.nix { packages.${shopper.system}.default = shopper; })
        ];
        programs.nix-store-shopper.enable = true;
        networking.hostName = "shopper-test";
        system.stateVersion = "26.11";
        microvm = {
          hypervisor = "qemu";
          socket = null;
          mem = 1536;
          vcpu = 1;
          registerClosure = true;
          writableStoreOverlay = "/nix/.rw-store";
          interfaces = [ ];
          shares = [ ];
        };
        nix.enable = true;
        fileSystems."/nix/.rw-store" = {
          device = "tmpfs";
          fsType = "tmpfs";
          neededForBoot = true;
        };
        users.users.shopper = {
          isSystemUser = true;
          group = "shopper";
        };
        users.groups.shopper = { };
        systemd.services = {
          "serial-getty@ttyS0".enable = false;
          shopper-sample.serviceConfig = {
            User = "shopper";
            ExecStart = "${pkgs.coreutils}/bin/sleep infinity";
          };
          shopper-test = {
            after = [
              "shopper-sample.service"
              "post-boot.service"
            ];
            requires = [
              "shopper-sample.service"
              "post-boot.service"
            ];
            wantedBy = [ "multi-user.target" ];
            path = [
              config.system.path
              pkgs.systemd
              pkgs.nix
              pkgs.gnugrep
              pkgs.iproute2
            ];
            unitConfig = {
              SuccessAction = "poweroff";
              FailureAction = "poweroff";
            };
            serviceConfig = {
              Type = "oneshot";
              User = "shopper";
              StateDirectory = "shopper";
              WorkingDirectory = "/var/lib/shopper";
              StandardOutput = "journal+console";
              StandardError = "journal+console";
              NoNewPrivileges = true;
            }
            // lib.optionalAttrs interactive {
              StandardInput = "tty-force";
              StandardOutput = "tty";
              StandardError = "tty";
              TTYPath = "/dev/ttyS0";
              TTYReset = true;
              TimeoutStartSec = "infinity";
            };
            environment.HOME = "/var/lib/shopper";
            script = ''
              cp ${../cli/src/tools/budget.blood} budget.blood
              chmod u+w budget.blood
            ''
            + (
              if interactive then
                ''
                  exec nix-store-shopper chat offline budget.blood
                ''
              else
                ''
                  report=$(nix-store-shopper inspect shopper-sample.service)
                  echo "$report"
                  grep -F 'loaded / active' <<< "$report"
                  grep -Fx 'Store    direct' <<< "$report"
                  nix-store-shopper budget
                  for flags in --plain ""; do
                    printf 'Read the file\nRepeat\n/quit\n' | nix-store-shopper chat offline $flags budget.blood > reply
                    grep -F '[read] Offline turn 2' reply
                  done
                  echo SHOPPER_VM_PASS
                ''
            );
          };
        };
      };
  };
in
guest.config.microvm.declaredRunner
