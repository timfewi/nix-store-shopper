# The Blood packages of cli/package.lock as Blood itself caches them, so a build needs no network.
# After a change of the lock file set `outputHash` to `pkgs.lib.fakeHash` and build once.
{ pkgs, blood }:
pkgs.runCommand "blood-packages"
  {
    nativeBuildInputs = [
      blood
      pkgs.gitMinimal
    ];
    outputHashMode = "recursive";
    outputHash = "sha256-aojGsso+uHhXMeczfxpCnyC2fMTcEL9kvBZRiom61Hg=";
    GIT_SSL_CAINFO = "${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt";
    BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
    BLOOD_TOOLCHAIN_AUTO = "0";
  }
  ''
    export HOME="$TMPDIR"
    mkdir source
    cd source
    cp ${../cli/package.blood} package.blood
    cp ${../cli/package.lock} package.lock
    blood pkg fetch
    cmp package.lock ${../cli/package.lock}
    rm -rf "$HOME/.cache/blood/v1/pkgs/git"
    cp -r "$HOME/.cache/blood/v1/pkgs" "$out"
  ''
