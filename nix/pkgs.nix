let
  lock = builtins.fromJSON (builtins.readFile ../flake.lock);
in
import (fetchTree lock.nodes.nixpkgs.locked) { }
