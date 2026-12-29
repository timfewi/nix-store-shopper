{
  pkgs ? import ./nix/pkgs.nix,
  withPi ? true,
  runtime ? import ./nix/runtime.nix,
  pi ? runtime.pi-coding-agent,
}:
let
  blood = pkgs.callPackage ./nix/blood.nix { };
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "nix-store-shopper";
  version = "0.1.0";
  dontUnpack = true;
  nativeBuildInputs = [
    blood
    pkgs.clang
  ];
  BLOOD_CC = "${pkgs.clang}/bin/clang";
  BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
  BLOOD_TOOLCHAIN_AUTO = "0";
  buildPhase = ''
    export HOME="$TMPDIR"
    mkdir source
    cd source
    cp ${./package.blood} package.blood
    cp ${./package.lock} package.lock
    cp -r ${./src} src
    blood --frozen build -o nix-store-shopper
  '';
  installPhase = ''
    install -Dm755 "$TMPDIR/source/nix-store-shopper" "$out/bin/nix-store-shopper"
  ''
  + pkgs.lib.optionalString withPi ''
    mkdir "$out/lib"
    cp ${./agent.mjs} "$out/lib/agent.mjs"
    cp ${./chat.mjs} "$out/lib/chat.mjs"
    cp ${./fly.mjs} "$out/lib/fly.mjs"
    ln -s ${pi}/lib/node_modules/pi-monorepo "$out/lib/pi"
    cp ${./evidence.mjs} "$out/lib/evidence.mjs"
    ln -s ${pi}/lib/node_modules/pi-monorepo/node_modules "$out/lib/node_modules"
    ln -s ${pkgs.nodejs}/bin/node "$out/lib/node"
    ln -s ${runtime.flyctl}/bin/flyctl "$out/lib/flyctl"
    test -f "$out/lib/node_modules/@earendil-works/pi-agent-core/dist/index.js"
  '';
}
