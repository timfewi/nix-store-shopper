{
  lib,
  stdenvNoCC,
  fetchurl,
  autoPatchelfHook,
}:
let
  version = "0.0.26";
  linux = stdenvNoCC.hostPlatform.isLinux;
  os = if linux then "linux" else "macos";
  release =
    {
      aarch64-darwin = {
        arch = "arm64";
        hash = "sha256-0FepiXMal11o2jIqXO5Ua3Lf9aBVOumn3wvzzb4r8Cg=";
      };
      x86_64-linux = {
        arch = "x86_64";
        hash = "sha256-SNhVlUCDERKuNdVpnbmQ7sUXZWbu6OOsKVBf005iweY=";
      };
      aarch64-linux = {
        arch = "arm64";
        hash = "sha256-Xft1E8lRuAaqMsr2wr/t79B+UJVxY0Yk9fJwYq0hmHA=";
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
