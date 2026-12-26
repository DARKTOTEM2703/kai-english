# Kai English

Tutor de inglés por voz, para uso personal. Next.js + Gemini en Vertex AI.

## Arrancar

```sh
cp .env.example .env.local   # llena GOOGLE_CLOUD_PROJECT
npm run dev                  # http://localhost:3000
```

## Cómo trabaja

| Paso | Quién lo hace | Costo |
|---|---|---|
| Entender tu audio y platicar | `gemini-3.1-flash-lite` | por tokens |
| Transcribir los sonidos cuando repites | `gemini-3.5-flash-lite`, sin saber la frase esperada | por tokens |
| Calificar, dar el consejo y programar repasos | código (`lib/phonetics.ts`, `lib/store.ts`) | gratis |
| Voz de Kai | Chirp 3 HD hasta el tope mensual; después, el navegador | gratis dentro del tope |

## Dónde se guarda

Todo vive en `.data/` (o `DATA_DIR`), fuera de git: `memory.json` tiene pláticas (últimos 60 turnos), datos que
Kai recuerda, frases en repaso, sonidos difíciles y gasto. En la nube (`STORE=firestore`) hay un documento de Firestore por cuenta de Google. `voice/` es el caché de audios de Kai.
Tus grabaciones no se guardan: se envían a Vertex AI para procesarse y se descartan.

## Límites

`DAILY_LIMIT_USD` y `MONTHLY_LIMIT_USD` detienen las llamadas a Gemini por cuenta, y `GUESTS_MONTHLY_LIMIT_USD`, la suma de invitados; `VOICE_MONTHLY_CHARS`, la voz HD.
El gasto se estima con los tokens reportados y los precios en `lib/gemini.ts`: actualízalos si Google los cambia.

## Desplegar

`PROJECT=... OWNER=... GUESTS=... CLIENT_ID=... ./deploy.sh` publica en Cloud Run. Solo entran `OWNER` y los correos de `GUESTS`; si omites `GUESTS`, se conserva la lista actual.
`OPEN=1` deja entrar a cualquier cuenta de Google y `OPEN=0` vuelve a cerrar. Los correos de `GUESTS` siguen siendo el equipo; los demás no aparecen en él, tienen un tope de `OPEN_MONTHLY_LIMIT_USD` cada quien y juntos llegan hasta dos tercios del total de invitados.
Para no teclear los datos cada vez: `cp .env.deploy.example .env.deploy`, llénalo y corre `./deploy.sh`. Con acceso abierto hace falta `CONTACT`, el correo público de `/privacidad`.
`CLIENT_ID` es un cliente OAuth de tipo web con la URL del servicio como origen autorizado de JavaScript.
