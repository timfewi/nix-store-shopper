# Clang for Blood with the OpenSSL that the HTTPS client links against.
{ pkgs }:
let
  openssl = pkgs.lib.getLib pkgs.openssl;
  salt = pkgs.clang.suffixSalt;
in
pkgs.writeShellScript "blood-cc" ''
  export NIX_CFLAGS_COMPILE_${salt}="''${NIX_CFLAGS_COMPILE_${salt}-} -isystem ${pkgs.lib.getDev pkgs.openssl}/include"
  export NIX_LDFLAGS_${salt}="''${NIX_LDFLAGS_${salt}-} -L${openssl}/lib -rpath ${openssl}/lib"
  exec ${pkgs.clang}/bin/clang "$@"
''
