{
  lib,
  stdenvNoCC,
  fetchurl,
  autoPatchelfHook,
}:
let
  version = "0.0.30";
  linux = stdenvNoCC.hostPlatform.isLinux;
  os = if linux then "linux" else "macos";
  release =
    {
      aarch64-darwin = {
        arch = "arm64";
        hash = "sha256-MC6PocfN8Vgihw+MRXfrf9H0eW8Gvu26b1RfKsVQB+0=";
      };
      x86_64-linux = {
        arch = "x86_64";
        hash = "sha256-Y0cJpd89zqC2kirW1IxCbP6SmH8UV8ShPmeKtJFc8as=";
      };
      aarch64-linux = {
        arch = "arm64";
        hash = "sha256-23VckSod5UFSuhy3vrzAz3JmNWQW308p5lDfO66Wo4c=";
      };
    }
    .${stdenvNoCC.hostPlatform.system};
in
stdenvNoCC.mkDerivation {
  pname = "blood";
  inherit version;
  src = fetchurl {
    url = "https://github.com/anomalyco/blood/releases/download/v${version}/blood-${version}-${os}-${release.arch}.tar.gz";
    inherit (release) hash;
  };
  sourceRoot = ".";
  nativeBuildInputs = lib.optional linux autoPatchelfHook;
  dontStrip = true;
  dontAutoPatchelf = true;
  installPhase = ''
    mkdir -p "$out/bin" "$out/libexec/blood"
    cp -r blood std-store share LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt "$out/libexec/blood/"
    ln -s "$out/libexec/blood/blood" "$out/bin/blood"
  '';
  postFixup = lib.optionalString linux ''
    autoPatchelf "$out/libexec/blood/blood"
  '';
}
