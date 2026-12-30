# Blood that finds the packages of cli/package.lock without a network. It refuses a cache of another user,
# so an empty one gets its own copy.
{ pkgs, blood }:
pkgs.writeShellScriptBin "blood" ''
  cache=''${BLOOD_PKG_CACHE:-$HOME/.cache/blood/v1/pkgs}
  cache=''${cache%"''${cache##*[!/]}"}
  fill() {
    cp -r --no-preserve=mode ${import ./blood-packages.nix { inherit pkgs blood; }}/. "$1" && return
    echo "The Blood packages could not be copied to $1." >&2
    exit 1
  }
  filled() { [ -n "$(ls -A "$cache" 2>/dev/null)" ]; }
  if ! filled; then
    # Only a whole copy takes the place of the cache, because several programs can start at once.
    mkdir -p "$(dirname "$cache")"
    if copy=$(mktemp -d "$cache.XXXXXX" 2>/dev/null); then
      fill "$copy"
      mv -T "$copy" "$cache" 2>/dev/null || rm -rf "$copy"
    fi
    # A mounted cache or one in a read-only directory cannot be replaced.
    filled || fill "$cache"
  fi
  exec ${blood}/bin/blood "$@"
''
