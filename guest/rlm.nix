lib:
let
  file = text: builtins.toFile "text" (builtins.unsafeDiscardStringContext text);
  call = arguments: builtins.exec ([ "/boot/nix-call" ] ++ arguments);
  succeed = result: if result.code == 0 then result.text else throw result.text;
in
{
  _typeOf = builtins.typeOf;
  _file = file;
  # Only an imported file has source positions.
  _runInOrder =
    source: cell:
    let
      position = name: builtins.unsafeGetAttrPos name (import source);
      before =
        a: b:
        let
          first = position a;
          second = position b;
        in
        first.line < second.line || (first.line == second.line && first.column < second.column);
      names = builtins.sort before (builtins.attrNames cell);
      taken = lib.intersectLists names [
        "_cell"
        "_file"
        "_runInOrder"
        "_typeOf"
      ];
    in
    if taken != [ ] then
      throw "The name ${builtins.head taken} belongs to the REPL. Choose another one."
    else
      builtins.foldl' (
        done: name: builtins.seq cell.${name} done
      ) (lib.concatStringsSep ", " names) names;
  bash =
    command:
    call [
      "bash"
      (file command)
    ];
  ask =
    question: text:
    succeed (call [
      "ask"
      (file question)
      (file text)
    ]);
  slices =
    size: text:
    let
      lines = lib.splitString "\n" text;
      slice = number: lib.concatStringsSep "\n" (lib.sublist (number * size) size lines);
    in
    builtins.genList slice ((builtins.length lines + size - 1) / size);
  read =
    path:
    succeed (call [
      "read"
      (toString path)
    ]);
  write =
    path: text:
    succeed (call [
      "write"
      (toString path)
      (file text)
    ]);
}
