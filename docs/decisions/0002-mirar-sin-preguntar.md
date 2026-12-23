# 0002 — Los rayos X miran la máquina, no le preguntan al núcleo

**Estado:** aceptada (2026-12-23)

## Contexto

La web enseña quién tiene el procesador, de quién es cada página de memoria y qué piden los programas. El núcleo podría contarlo, pero gastaría instrucciones en ello y enseñaría lo que cree, no lo que pasa.

## Decisión

- El procesador: en modo usuario, la tabla de páginas activa dice de quién es.
- La memoria: se recorren las tablas de cada proceso, igual que hace la máquina.
- Las llamadas: se leen los registros en el paso del `ecall` y otra vez cuando el programa sigue.
- El nombre y el estado de cada proceso salen de la lista que el núcleo deja en memoria (ADR 0003 de `rv64-kernel`).
- El núcleo se compila del mismo commit que fija `Cargo.lock` para el crate `abi`: los dos entienden esa lista igual.

## Consecuencias

- Mirar no cambia nada: la máquina hace lo mismo con la página delante o sin ella.
- Al volver atrás no hay que guardar aparte lo que se enseñaba, porque se vuelve a leer.
