#!/usr/bin/env bash
#
# Compila lo que enciende la web: el núcleo y el disco con los programas. Salen de los commits que
# fija Cargo.lock para los crates `abi` y `disk`, así que lo que mira la web y lo que hay dentro de
# la máquina coinciden siempre.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET=riscv64imac-unknown-none-elf
OUTPUT="${ROOT}/target/system"
PUBLIC="${ROOT}/web/public"

metadata="$(cd "${ROOT}" && cargo metadata --format-version 1 --locked)"
# La carpeta del repositorio de un crate, que está en crates/<nombre>.
repository_of() {
  node -e '
    let text = "";
    process.stdin.on("data", (chunk) => (text += chunk));
    process.stdin.on("end", () => {
      const found = JSON.parse(text).packages.find((entry) => entry.name === process.argv[1]);
      if (!found) throw new Error(`Cargo.lock no tiene el crate ${process.argv[1]}`);
      console.log(require("node:path").resolve(found.manifest_path, "../../.."));
    });
  ' "$1" <<<"${metadata}"
}
# De qué commit de rv64-kernel es el crate `abi`, según un Cargo.lock.
abi_source() {
  grep --after-context=2 '^name = "abi"$' "$1" | grep '^source'
}
kernel="$(repository_of abi)"
userland="$(repository_of disk)"

if [[ "$(abi_source "${ROOT}/Cargo.lock")" != "$(abi_source "${userland}/Cargo.lock")" ]]; then
  echo "Los programas y el núcleo no son del mismo commit de rv64-kernel:" >&2
  echo "sube antes rv64-userland con cargo update, y luego cargo update aquí." >&2
  exit 1
fi

# Para cargo, dos commits del mismo repositorio son el mismo proyecto en carpetas distintas: con lo
# compilado de uno da por hecho parte del otro. Con otros commits se empieza de cero.
sources="${kernel} ${userland}"
if [[ "$(cat "${OUTPUT}/sources" 2>/dev/null || true)" != "${sources}" ]]; then
  rm -rf "${OUTPUT}"
fi
mkdir -p "${PUBLIC}" "${OUTPUT}"
echo "${sources}" >"${OUTPUT}/sources"

# Desde su carpeta, para que valga su Cargo.toml. Sin líneas de depuración: los símbolos bastan
# para encontrar la lista de procesos.
(cd "${kernel}" && CARGO_PROFILE_RELEASE_DEBUG=false cargo build --release --locked \
  --package kernel --target "${TARGET}" --target-dir "${OUTPUT}/kernel")
cp "${OUTPUT}/kernel/${TARGET}/release/kernel" "${PUBLIC}/kernel.elf"

CARGO_TARGET_DIR="${OUTPUT}/programs" "${userland}/scripts/build-disk.sh" "${OUTPUT}/disk.img"
# El final está vacío: no se descarga, y la máquina lo vuelve a poner.
node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const [, input, output] = process.argv;
  const image = readFileSync(input);
  let end = image.length;
  while (end > 0 && image[end - 1] === 0) end -= 1;
  writeFileSync(output, image.subarray(0, end));
' "${OUTPUT}/disk.img" "${PUBLIC}/disk.img"
