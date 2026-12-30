# Blood that finds the packages of cli/package.lock without a network. It refuses a cache of another user,
# so an empty one gets its own copy.
{ pkgs, blood }:
pkgs.writeShellScriptBin "blood" ''
  cache=''${BLOOD_PKG_CACHE:-$HOME/.cache/blood/v1/pkgs}
  cache=''${cache%"''${cache##*[!/]}"}
  if [ -z "$(ls -A "$cache" 2>/dev/null)" ]; then
    mkdir -p "$(dirname "$cache")"
    copy=$(mktemp -d "$cache.XXXXXX")
    cp -r --no-preserve=mode ${import ./blood-packages.nix { inherit pkgs blood; }}/. "$copy" &&
      mv -T "$copy" "$cache" 2>/dev/null || rm -rf "$copy"
  fi
  exec ${blood}/bin/blood "$@"
''
