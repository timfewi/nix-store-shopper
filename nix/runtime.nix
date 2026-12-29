let
  lock = builtins.fromJSON (builtins.readFile ../flake.lock);
in
import (builtins.fetchTree lock.nodes.runtime.locked) { }
