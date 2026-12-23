# 0001 — La máquina corre en un worker y la página solo pinta

**Estado:** aceptada (2026-12-23)

## Contexto

Un programa puede tener el procesador ocupado sin parar, y la página tiene que seguir respondiendo.

## Decisión

- La máquina vive en un Web Worker. Trabaja 12 ms, atiende mensajes y sigue. Manda a la página lo que se ve unas veinte veces por segundo.
- Todo lo que hay que entender de RISC-V o del núcleo está en Rust (`crates/vitrine-wasm`), con sus pruebas. TypeScript recibe nombres, direcciones y tiempos ya hechos.
- El reloj de la máquina sigue al de verdad cuando duerme. Ocupada, avanza lo que le da tiempo: no acumula retraso.

## Consecuencias

- No hacen falta memoria compartida ni cabeceras especiales: se publica como ficheros estáticos.
- Un segundo de la máquina dura más de un segundo si está calculando sin parar.
