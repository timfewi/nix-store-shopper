{ stdenvNoCC, fetchurl }:
let
  version = "0.33.0";
  release =
    {
      x86_64-linux = {
        arch = "amd64";
        hash = "sha256-xz2IjjW/hRj0MG7X2LU9V3TmRndjr+V5W9ttQvK/uGE=";
      };
      aarch64-linux = {
        arch = "arm64";
        hash = "sha256-KkLkYYeZRX+p0TqHNLczg3EGQjwjrBEbwSUzcd1Dq6I=";
      };
    }
    .${stdenvNoCC.hostPlatform.system};
in
stdenvNoCC.mkDerivation {
  pname = "ichnora";
  inherit version;
  src = fetchurl {
    url = "https://github.com/timfewi/ichnora/releases/download/v${version}/ichnora-v${version}-linux-${release.arch}.tar.gz";
    inherit (release) hash;
  };
  sourceRoot = ".";
  dontStrip = true;
  installPhase = ''
    install -Dm755 "$(find . -type f -name ichnora -print -quit)" "$out/bin/ichnora"
  '';
  meta.mainProgram = "ichnora";
}
