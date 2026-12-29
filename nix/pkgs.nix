let
  lock = builtins.fromJSON (builtins.readFile ../devenv.lock);
in
import (builtins.fetchTree lock.nodes.nixpkgs.locked) { }
