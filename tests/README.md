# Pruebas

```sh
npm test             # funciones y rutas, en segundos
./tests/imagen.sh    # compila la imagen que se publica y la arranca; necesita Docker
```

Ninguna usa credenciales, llama a Google ni gasta. GitHub Actions corre las dos en cada pull request.

| Archivo | Qué comprueba |
|---|---|
| `pronunciacion.test.ts` | Qué sonidos señala, qué variaciones perdona, segunda escucha, calificación y repaso |
| `examen.test.ts` | Retos, regla de cuatro de cinco, espera de un día y respuestas que no cuentan |
| `correcciones.test.ts` | Que cada corrección cite lo que se dijo, qué recuerda Kai y qué pasa si la IA falla |
| `cuentas.test.ts` | Memoria aislada por persona y topes de gasto |
| `firestore.test.ts` | Lectura de todas las cuentas cuando hay varias páginas |
| `imagen.sh` | Compilación, arranque, páginas públicas y rutas que piden sesión |

`kai.ts` es el banco de pruebas: corre la ruta real `/api/chat` e intercepta la red para que la IA responda con un guion. Una llamada de más, una de menos o cualquier otra salida a internet hace fallar la prueba.

## Lo que estas pruebas no pueden asegurar

La IA es simulada. Se comprueba qué hace Kai **con** cada respuesta, no que Gemini responda bien.

| Sin automatizar | Por qué | Cómo revisarlo |
|---|---|---|
| Que Gemini oiga bien los sonidos y califique con justicia | Cambia entre llamadas, cuesta y necesita voces reales | Grabar frases bien y mal dichas con varias personas, y comparar. Hacerlo al cambiar de modelo o de instrucciones |
| Que las instrucciones a la IA sigan dando buenas correcciones | Es un juicio de calidad, no una regla fija | Platicar en cada nivel y leer las correcciones |
| Login con Google | Pide una cuenta real, y Google suele bloquear los navegadores automatizados | Entrar con una cuenta de la lista y con una de fuera |
| Micrófono, voz y permisos en iPhone y Android | Dependen del equipo y del navegador | Una plática corta en cada uno, también con la app instalada |
| Voz HD | Es un servicio externo con cuota mensual | Oír un turno en español y uno en inglés |
| Notificaciones en el celular | Pasan por los servicios de Google y Apple | Activarlas y esperar la hora elegida |
| Firestore real | Las pruebas usan archivos o un simulador | Practicar, recargar y ver que el avance siga ahí |
| La pantalla y los clics | No hay pruebas de navegador: sumarían una dependencia pesada | Recorrer inicio, plática, examen y ajustes antes de publicar |
| Que los precios de `lib/gemini.ts` sigan vigentes | Google los publica en una página que cambia | Compararlos con la factura del mes |
