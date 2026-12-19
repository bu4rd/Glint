#!/usr/bin/env bash
# Builds dist/bedrock-limbo.jar (launcher + native Rust binaries) and the raw binaries.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf build dist && mkdir -p build/classes build/jar dist

# <jar dir>:<rust target>:<file name>
for spec in linux-x86_64:x86_64-unknown-linux-musl:bedrock-limbo \
            linux-aarch64:aarch64-unknown-linux-musl:bedrock-limbo \
            windows-x86_64:x86_64-pc-windows-gnu:bedrock-limbo.exe; do
  IFS=: read -r dir target file <<<"$spec"
  if rustup target list --installed | grep -qx "$target"; then
    if cargo build --release --target "$target" -q 2>/dev/null; then
      mkdir -p "build/jar/native/$dir" "dist/$dir"
      cp "target/$target/release/$file" "build/jar/native/$dir/$file"
      cp "target/$target/release/$file" "dist/$dir/$file"
      echo "built  $dir"
    else echo "SKIP   $dir (build failed)"; fi
  else echo "SKIP   $dir (rust target $target not installed)"; fi
done

javac --release 8 -Xlint:-options -d build/classes launcher/dev/limbo/Launcher.java
jar --create --file dist/bedrock-limbo.jar --main-class dev.limbo.Launcher -C build/classes . -C build/jar native
ls -la dist/bedrock-limbo.jar
