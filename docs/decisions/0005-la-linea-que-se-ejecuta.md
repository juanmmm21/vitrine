# 0005 — La línea que se ejecuta también se mira

**Estado:** aceptada (2026-12-24)

## Contexto

El ordenador ya compila C. Lo bonito es ver el programa propio avanzar línea a línea, y poder ir de una a otra en los dos sentidos. Un depurador corriente para el programa y le pregunta; aquí los rayos X solo miran (ADR 0002).

## Decisión

- El compilador deja en cada programa su texto y la línea de cada instrucción, en una dirección fija. Vitrine los lee de la memoria del programa la primera vez que corre, y luego sigue el contador de programa.
- Mientras trabajan la biblioteca o el núcleo, la línea es la que los llamó.
- «Línea siguiente» y «línea anterior» son de un programa, no del procesador: si hay otros en marcha, avanzan lo que haga falta.
- Hacia atrás no se guarda una lista de todas las líneas: se repiten los pasos desde una foto anterior y se mira por dónde pasa. Se recuerdan los últimos 50.000 cambios y, de más lejos, la línea en la que cada programa dejó el procesador.
- El último programa que ha llegado se sigue enseñando cuando acaba. Uno corto dura menos que un fotograma: si lo recordara la página, no llegaría a verlo.
- El panel ocupa el sitio de la red mientras hay un programa en C que mirar.

## Consecuencias

- Seguir las líneas cuesta entre un 7 y un 9 % de velocidad (de 35 a 32 millones de instrucciones por segundo en el PC de desarrollo), se mire o no el código.
- Los programas en Rust no enseñan código: no llevan su texto dentro.
- Un programa que escriba encima de su tabla no engaña a nadie: se leyó al arrancar, y esas páginas son de solo lectura.
