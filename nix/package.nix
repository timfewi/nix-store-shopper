{
  pkgs ? import ./pkgs.nix,
  withGuest ? false,
  runtime ? import ./runtime.nix,
}:
let
  blood = pkgs.callPackage ./blood.nix { };
  host = import ./host-tools.nix { inherit pkgs; };
  skills = pkgs.lib.fileset.toSource {
    root = ../skills;
    fileset = pkgs.lib.fileset.fileFilter (
      file: file.name == "SKILL.md" || file.name == "catalog.json"
    ) ../skills;
  };
  guest = import ./guest.nix { inherit pkgs blood; };
  packages = import ./blood-packages.nix { inherit pkgs blood; };
  version = builtins.head (
    builtins.match ''.*version: "([0-9.]+)".*'' (builtins.readFile ../cli/package.blood)
  );
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "nix-store-shopper";
  meta.mainProgram = "shopper";
  inherit version;
  dontUnpack = true;
  nativeBuildInputs = [ blood ];
  BLOOD_CC = "${import ./blood-cc.nix { inherit pkgs; }}";
  BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
  BLOOD_TOOLCHAIN_AUTO = "0";
  buildPhase = ''
    export HOME="$TMPDIR"
    mkdir -p "$HOME/.cache/blood/v1" source
    cp -r --no-preserve=mode ${packages} "$HOME/.cache/blood/v1/pkgs"
    cd source
    cp ${../cli/package.blood} package.blood
    cp ${../cli/package.lock} package.lock
    cp -r ${../cli/openssl} openssl
    cp -r ${../cli/src} src
    blood --frozen build -o nix-store-shopper
  '';
  installPhase = ''
    install -Dm755 "$TMPDIR/source/nix-store-shopper" "$out/bin/nix-store-shopper"
    ln -s nix-store-shopper "$out/bin/shopper"
    install -Dm644 ${../LICENSE} "$out/share/licenses/nix-store-shopper/LICENSE"
    install -Dm644 ${../cli/openssl/LICENSE} "$out/share/licenses/nix-store-shopper/LICENSE.blood"
    mkdir "$out/lib"
    ln -s ${pkgs.tmux}/bin/tmux "$out/lib/tmux"
    ln -s ${skills} "$out/lib/skills"
    ln -s ${host.mcp-nixos}/bin/mcp-nixos "$out/lib/mcp-nixos"
    ${pkgs.lib.optionalString (host ? ichnora) ''ln -s ${host.ichnora}/bin/ichnora "$out/lib/ichnora"''}
    ${pkgs.lib.optionalString withGuest ''ln -s ${guest} "$out/lib/guest"''}
    ln -s ${runtime.llama-cpp}/bin/llama-server "$out/lib/llama-server"
    ln -s ${runtime.flyctl}/bin/flyctl "$out/lib/flyctl"
  '';
}
