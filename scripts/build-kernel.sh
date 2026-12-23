#!/usr/bin/env bash
#
# Compila el núcleo que enciende la web. Sale del mismo commit de rv64-kernel que fija Cargo.lock
# para el crate `abi`, así que lo que mira la web y lo que escribe el núcleo coinciden siempre.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET=riscv64imac-unknown-none-elf
OUTPUT="${ROOT}/target/kernel"

manifest="$(cd "${ROOT}" && cargo metadata --format-version 1 --locked | node -e '
  let text = "";
  process.stdin.on("data", (chunk) => (text += chunk));
  process.stdin.on("end", () => {
    const abi = JSON.parse(text).packages.find((entry) => entry.name === "abi");
    if (!abi) throw new Error("Cargo.lock no tiene el crate abi");
    console.log(abi.manifest_path);
  });
')"

# Sin líneas de depuración: los símbolos bastan para encontrar la lista de procesos.
CARGO_PROFILE_RELEASE_DEBUG=false cargo build --release --package kernel --target "${TARGET}" \
  --manifest-path "$(dirname "${manifest}")/../../Cargo.toml" --target-dir "${OUTPUT}"

mkdir -p "${ROOT}/web/public"
cp "${OUTPUT}/${TARGET}/release/kernel" "${ROOT}/web/public/kernel.elf"
