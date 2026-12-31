# Kai English

**Una plataforma para aprender inglés hablando.** Kai platica contigo por voz, corrige en español lo que de verdad dijiste, te dice qué sonido te falló y te sube de nivel con un examen hablado. Está hecha para hispanohablantes y con un tope de gasto en cada cuenta.

[![Kai corrige una frase, señala el sonido TH y aprueba el segundo intento](docs/demo.gif)](docs/demo.mp4)

[Ver la demo con audio (1:49)](docs/demo.mp4) · [Probarla con una cuenta de Google](https://kai-165841848837.us-central1.run.app)

<sub>La demo es la app real con respuestas reales de la IA. El alumno es simulado: su voz es sintética, su avance es de ejemplo y el examen se retoma en el reto 4.</sub>

## Qué hace

| | |
|---|---|
| **Conversación** | Seis temas y ocho lecciones por voz. Kai recuerda lo que le cuentas y ajusta cuánto español usa según tu nivel. |
| **Correcciones** | Explica el error en español y te pide repetir la frase correcta. |
| **Pronunciación** | Califica de 0 a 100 y señala la palabra y el sonido: TH, V y B, ship o sheep, la E de más en *stop*, finales que se pierden. |
| **Niveles con examen** | De A1 a C1. Cada examen tiene cinco retos hablados y se pasa con cuatro. |
| **Repaso** | Cada frase vuelve a los 1, 3, 7, 16 y 35 días, según qué tan bien te salga. |
| **Hábito** | Meta diaria, racha, avisos en el celular y tablero de equipo. Se instala como app. |

![Inicio con la meta del día, el camino al siguiente nivel y las lecciones](docs/inicio.jpg)

El nivel ajusta la práctica dentro de Kai; no es un certificado oficial.

## Por qué se puede confiar en sus correcciones

Un modelo de lenguaje tiende a "oír" la frase correcta y a corregir errores que nadie cometió. Kai lo evita con tres reglas:

1. **La pronunciación se transcribe a ciegas.** La IA escribe los sonidos sin saber qué frase esperaba. La calificación la pone el código, al comparar los sonidos.
2. **Cada corrección necesita una prueba.** La IA debe citar las palabras que corrige. Si esa cita no aparece en lo que dijiste, la corrección se descarta.
3. **La duda no te cuesta.** Si no hay un sonido claramente mal, Kai analiza el audio otra vez antes de pedirte repetir. En el examen, un reto que no se oyó bien no cuenta.

```mermaid
flowchart LR
  A[Tu voz] --> B{Sesión válida<br/>y dentro del tope}
  B -- no --> Z[Aviso, sin llamar a la IA]
  B -- repites una frase --> C[IA transcribe<br/>los sonidos a ciegas]
  C --> D[El código compara<br/>y califica]
  B -- platicas --> E[IA responde y cita<br/>lo que corrige]
  E --> F{¿Lo dijiste?}
  F -- no --> G[Se descarta<br/>la corrección]
  F -- sí --> H[Frase para repetir]
  D --> I[(Tu memoria)]
  G --> I
  H --> I
  I --> J[Voz de Kai]
```

## Cuánto cuesta

La demo completa gastó **$0.0027 USD** de IA: siete llamadas en 1:49 de práctica. El costo se calcula con los tokens que reporta Google y los precios anotados en [`lib/gemini.ts`](lib/gemini.ts).

Antes de cada turno se revisan los topes. Al llegar a uno, Kai avisa y deja de llamar a la IA.

| Tope | Valor al desplegar |
|---|---|
| IA por cuenta, al día | $0.10 USD |
| IA por cuenta de la lista, al mes | $1.00 USD |
| IA por cuenta de acceso abierto, al mes | $0.20 USD |
| IA de todos los invitados juntos, al mes | $1.00 USD |
| Voz HD de todas las cuentas, al mes | 900,000 caracteres, dentro de la cuota gratuita |
| Voz HD por cuenta invitada (lista o acceso abierto), al mes | 60,000 caracteres |

- La cuenta dueña tiene su propia cuota: los invitados no se la pueden acabar.
- Al agotarse la voz HD, Kai sigue con la voz del navegador.
- No hay un contador único para todo: el máximo mensual de IA es el tope de invitados más el de la cuenta dueña.
- Un turno que ya empezó se termina. Un tope por cuenta puede rebasarse por el costo de ese turno; el de invitados, por el de los turnos que corren al mismo tiempo.
- La tabla no incluye el hospedaje.

## Privacidad y datos por persona

- Cada cuenta de Google tiene su propia memoria y su propio caché de voz. La persona se identifica por su sesión firmada, nunca por un dato que mande el navegador.
- Las grabaciones se procesan en Google Cloud y Kai no las guarda; solo conserva el texto.
- El equipo ve nombre, puntos y racha de sus integrantes. Quien entra por acceso abierto no aparece ahí.
- Cada persona puede borrar su memoria. El gasto se conserva para que borrar no reinicie el tope.

[`tests/cuentas.test.ts`](tests/cuentas.test.ts) comprueba el aislamiento y los topes sin llamar a la IA.

## Tecnología

Next.js 16, React 19 y TypeScript, sobre Cloud Run y Firestore.

| Tarea | Con qué |
|---|---|
| Entender el audio, platicar y calificar el examen | `gemini-3.1-flash-lite` en Vertex AI |
| Transcribir los sonidos | `gemini-3.5-flash-lite` |
| Calificar la pronunciación y programar repasos | Código propio: [`lib/phonetics.ts`](lib/phonetics.ts) y [`lib/store.ts`](lib/store.ts) |
| Voz de Kai | Chirp 3 HD, con la voz del navegador como respaldo |

El contenido está separado del motor. Los temas y lecciones se cambian en [`lib/tutor.ts`](lib/tutor.ts), los retos de examen en [`lib/levels.ts`](lib/levels.ts) y los sonidos que se vigilan en [`lib/phonetics.ts`](lib/phonetics.ts).

## Estado

| Área | Estado |
|---|---|
| Conversación, correcciones, pronunciación, niveles, repaso, topes | Implementado; probado con la IA simulada |
| Despliegue en Cloud Run | Desplegado (la URL respondía el 30-dic-2026) |
| Calidad de la IA con voces reales, iPhone/Android físicos, notificaciones | No verificado; ver [`tests/README.md`](tests/README.md) |

**Pruebas (30-dic-2026):** tipos y compilación correctos, 73/73 de funciones y rutas y 9/9 en Chromium, con la IA simulada. No se ejecutaron `tests/imagen.sh` ni `deploy.sh`.

## Seguridad y decisiones técnicas

- **La IA propone, el código decide:** la calificación y la validez de cada corrección no dependen del modelo.
- **Sesión firmada y memoria aislada por persona;** los topes de gasto se revisan antes de llamar a la IA.
- **Límite de tamaño y de frecuencia** en las peticiones ([`lib/body.ts`](lib/body.ts), [`lib/rate.ts`](lib/rate.ts)).
- **CI con permisos de solo lectura** y acciones fijadas por hash.

## Correrla en tu equipo

Necesitas Node 24 y un proyecto de Google Cloud con Vertex AI habilitado.

```sh
npm install
cp .env.example .env.local   # llena GOOGLE_CLOUD_PROJECT
npm run dev                  # http://localhost:3000
npm test                     # pruebas con la IA simulada, sin costo
```

En tu equipo no pide login y todo se guarda en `.data/`, fuera de git. [`.env.example`](.env.example) explica cada opción.

GitHub Actions corre las pruebas y compila la imagen en cada pull request. [`tests/README.md`](tests/README.md) explica qué cubren y qué hay que revisar a mano.

## Publicarla

```sh
cp .env.deploy.example .env.deploy   # proyecto, cuenta dueña y cliente OAuth
./deploy.sh
```

- **`CLIENT_ID`** es un cliente OAuth web con la URL del servicio como origen autorizado de JavaScript.
- **`GUESTS`** es la lista de correos que pueden entrar y que forman el equipo. Si la omites, se conserva la actual.
- **`OPEN=1`** deja entrar a cualquier cuenta de Google y **`OPEN=0`** vuelve a cerrar. Con acceso abierto hace falta `CONTACT`, el correo público del aviso de privacidad.

## Uso de IA

El producto usa modelos de Google para audio y conversación, y se desarrolló con agentes de programación: 23 de los 29 commits previos a esta documentación llevan marca de coautoría.

## Límites conocidos

- Corre en una sola instancia, porque los turnos y los topes se ordenan en memoria. Para crecer hay que pasarlos a transacciones de Firestore.
- Los recordatorios leen todas las cuentas cada hora, 15 veces al día. Con miles de cuentas conviene consultar solo las que tocan a esa hora.
- El gasto es una estimación: si Google cambia sus precios, hay que actualizarlos en el código.

## English summary

A voice-based English tutor for Spanish speakers: corrections must quote what the learner actually said, pronunciation is scored by code from a blind phonetic transcription, and every account has a spending cap. Next.js, Firestore, Vertex AI, Cloud Run. Tests use a simulated model.
