# 0003 — El disco dura la visita, y la terminal contesta desde Rust

**Estado:** aceptada (2026-12-24)

## Contexto

Con el disco llegan programas que guardan cosas y otros que usan la terminal entera, el editor y Snake. Dos preguntas: cuánto dura lo guardado, y quién le dice a un programa cuánto mide la terminal.

## Decisión

- El disco se descarga una vez. Al volver a encender se usa el que dejó la máquina, sin lo que aún estuviera en su caché. Al recargar la página, empieza de nuevo.
- Cortar la corriente para la máquina en ese paso y nada más. El disco se recoge al encender otra vez, así que hasta entonces se puede volver atrás.
- La página dice cuánto mide la terminal, pero la respuesta al programa la da `Computer`, en el mismo paso en que se pregunta.
- El sistema se compila de los commits que fija `Cargo.lock`: el núcleo, del crate `abi`; los programas, del crate `disk`. `build-system.sh` se niega si los dos no usan el mismo `abi`.

## Consecuencias

- La respuesta es una entrada más de la historia: al volver atrás se repite igual, aunque la ventana haya cambiado.
- Quien borre `/bin/shell` se queda sin terminal hasta que recargue.
- Si cambia el tamaño, la página manda Ctrl+L. El editor vuelve a preguntar; Snake sigue con el tablero que tenía.
