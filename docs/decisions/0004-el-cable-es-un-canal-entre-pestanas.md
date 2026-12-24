# 0004 — El cable es un canal entre pestañas

**Estado:** aceptada (2026-12-24)

## Contexto

El ordenador ya tiene tarjeta de red y su propio TCP/IP. Falta el cable. Un navegador no deja mandar tramas a otra máquina sin alguien en medio, y esta web no tiene servidor.

## Decisión

- El cable es un `BroadcastChannel`: todas las pestañas de Vitrine abiertas en el mismo navegador. Lo que sale de una llega tal cual a las demás, y cada núcleo se queda con lo suyo.
- Cada pestaña pone una dirección de tarjeta al azar. La dirección IP la busca el núcleo solo.
- En pausa o apagada, lo que llega se pierde, como en un ordenador desenchufado. No se guarda para luego: repetirlo es cosa de TCP.
- Lo que llega es una entrada más de la historia, como una tecla: al volver atrás se repite en el mismo paso. Lo que se manda al repetir no vuelve a salir.
- Los paquetes que se enseñan salen de la tarjeta, descritos por `tcpip::describe`; la dirección y las conexiones, del símbolo `NETWORK` del núcleo. Lo que se dicen otros dos ordenadores no se enseña.

## Consecuencias

- No se puede hablar con el ordenador de otra persona, ni entre dos navegadores distintos.
- Volver atrás y hacer otra cosa rompe las conexiones: el otro lado sigue en su presente.
- Un móvil suele dormir la pestaña que no se ve, y entonces ese ordenador no contesta.
