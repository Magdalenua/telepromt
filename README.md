# Teleprompter para la red local

Usa tu teléfono o tablet como teleprompter y contrólalo desde tu PC. Escribes el guion en la PC y lo lees en cualquier dispositivo conectado al mismo Wi-Fi, desde el navegador. Sin cuentas y sin instalar nada en el teléfono: la PC solo necesita Python 3.

**[Pruébalo en el navegador](https://magdalenua.github.io/telepromt/)**, sin descargar nada.

**Gratis para uso no comercial y para creadores de contenido**, aunque ganen dinero con sus videos. [Ver la licencia](#licencia).

[![Apóyame en Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/R6R31M3WRA)

<p>
  <img src="docs/lectura.jpg" alt="Pantalla de lectura con la guía sobre la línea actual" height="380">
  <img src="docs/ajustes.jpg" alt="Ajustes con vista previa en vivo" height="380">
</p>

## Instalar

1. Instala [Python 3](https://www.python.org/downloads/) si no lo tienes. En Windows, marca **Add python.exe to PATH**.
2. En esta página de GitHub, pulsa **Code → Download ZIP** y descomprímelo (o clona el repositorio).
3. Inicia el servidor:
   - **Windows:** doble clic en `iniciar.bat`.
   - **Mac o Linux:** en una terminal, dentro de la carpeta, ejecuta `sh iniciar.sh`.
4. En la PC, abre `http://localhost:8000/`. En el teléfono o la tablet, escanea el código QR de la sección **Control**, o abre la dirección que muestra la consola y escribe el **PIN**.

## Iniciar

```
python server.py                  # o doble clic en iniciar.bat
python server.py 9000             # para usar otro puerto
python server.py --sin-firewall   # no pedir permiso de administrador (solo funcionará en esta PC
                                  # salvo que el puerto ya esté abierto)
```

La consola muestra las direcciones, por ejemplo:

```
Teleprompter:    http://192.168.1.50:8000/
Control remoto:  http://192.168.1.50:8000/remote
PIN:             123456
```

Abre esa dirección en el navegador del teléfono o la tablet (en Android, mejor con Chrome). Si el puerto está ocupado (por ejemplo, porque ya hay otra ventana del servidor abierta), se usa automáticamente el siguiente libre y la consola lo indica.

En Windows, al iniciar se pide **permiso de administrador**: es para abrir el puerto en el firewall, solo para tu red local y solo mientras el servidor está corriendo. Al cerrar el servidor (Ctrl+C o cerrando la ventana), el puerto se vuelve a cerrar solo. Se usa una regla propia del teleprompter: no se cambian los permisos de otros programas de Python. Si rechazas el permiso, la app funciona solo en la PC. El registro queda en `%TEMP%\teleprompter-firewall.log`. Para no ver el aviso, usa `--sin-firewall` (o la variable de entorno `TP_NO_FIREWALL=1`).

> Tip: en Chrome, menú ⋮ → «Agregar a la pantalla principal» para abrirlo como una app.

## Secciones de la app

| Sección | Qué hay |
|---|---|
| **Guiones** | Tu biblioteca: buscar, crear, importar (`.txt`, `.md`, `.docx`, `.srt`, `.vtt`), renombrar, duplicar y eliminar (con **Deshacer**). |
| **Editor** | El texto y el nombre del guion abierto, con palabras y tiempo estimado de lectura. |
| **Ajustes** | Pantalla, texto y lectura, con **vista previa en vivo** y **preajustes** (cristal/beam splitter, móvil, monitor de PC, alto contraste). Cada sección se puede restaurar. |
| **Control** | Código QR para usar otro teléfono como control remoto, asignación de botones del control selfie/teclado y gestos. |

El botón **Leer** está siempre abajo. Si dejaste un guion a medias, aparece **Continuar desde X %**.

En la barra superior verás el **estado de guardado** (Guardado / Guardando… / Sin conexión), el cambio de **tema claro/oscuro** y la **ayuda** (tecla `?`). La primera vez se muestra una introducción breve.

## Biblioteca de guiones compartida

Los guiones se guardan **solos** en la PC (`guiones.json`) y aparecen en todos los dispositivos conectados: escribe en la PC y lee en el teléfono sin enviar nada.

- Si se corta el Wi-Fi, los cambios se guardan en el dispositivo y se suben al reconectar.
- Si el mismo guion se edita a la vez en dos dispositivos, la app pregunta si quieres **conservar ambas versiones**, usar la otra o conservar solo la tuya. Nada se pierde sin preguntar.
- El `guion.json` de la versión anterior se importa automáticamente como «Guion compartido».
- Si `guiones.json` se daña, se guarda una copia (`guiones.json.danado-…`) y se empieza una biblioteca nueva.

## Pantallas sincronizadas

Lo que haces en un dispositivo se refleja en los demás que tengan la app abierta: **abrir un guion**, pulsar **Leer**, **pausar**, **moverte por el texto**, volver al inicio y **salir**. Manda el último dispositivo que tocaste, así que puedes manejar la lectura del teléfono desde la PC (o al revés).

- Los **ajustes también se comparten**: tamaño de letra, márgenes, colores, tipografía, espejo, velocidad, guía y cuenta regresiva, tanto desde Ajustes como durante la lectura. Solo la orientación es propia de cada pantalla.
- La posición se comparte como porcentaje del guion.
- Si editas el guion mientras otro dispositivo lo está leyendo, el texto se actualiza ahí sin perder el lugar.
- Para que un dispositivo no cambie solo, apaga **Control → Pantallas sincronizadas → Seguir a los otros dispositivos**.
- El teléfono tiene que tener la app abierta y la pantalla encendida. Cuando la lectura la inicia otro dispositivo, el navegador no permite entrar solo en pantalla completa: aparece «Toca para pantalla completa» y el primer toque la activa (sin pausar ni reproducir).

## Funciones de lectura

| Función | Dónde |
|---|---|
| Orientación vertical / horizontal / auto | Ajustes → Pantalla. Primero intenta bloquear la orientación; si el teléfono no lo permite, gira el texto 90°. |
| Espejo horizontal y vertical, por separado | Para usarlo con un cristal de teleprompter. En Ajustes, durante la lectura (botones Espejo ↔ / ↕) o desde el control remoto. |
| Letra, interlineado, márgenes, alineación, tipografía, colores | Ajustes → Texto, o **pellizcando** la pantalla durante la lectura. Avisa si el texto y el fondo tienen poco contraste. |
| Velocidad (con palabras por minuto aproximadas) y cuenta regresiva | Ajustes → Lectura, con los botones `−`/`+` durante la lectura o desde el control remoto. |
| Guía de lectura | Una franja que marca la línea que estás leyendo; su posición se puede ajustar. |
| Notas de dirección | El texto entre `[corchetes]` aparece más tenue y en cursiva, como `[sonríe]`. |
| Pausas | `[pausa]`, `[respira]` o `[silencio]` detienen el texto (Ajustes → Lectura); `[pausa 3]` indica los segundos y `[pausa larga]` dura el doble. También se puede dar un respiro entre párrafos. |
| Énfasis | El texto entre `*asteriscos*` se resalta con otro color, para entonarlo. |
| Una idea por línea | Botón del Editor: corta las oraciones largas en frases cortas (con **Deshacer**). |
| Solo puntos clave | Ajustes → Lectura: muestra lo marcado con `*asteriscos*` o el inicio de cada párrafo, para hablar con tus palabras. |
| Pantalla encendida | Evita que la pantalla se apague mientras lees (ver la nota más abajo). |
| Avance por voz | Ajustes → Lectura → Avance: **Tu voz**. Ver más abajo. |

### Que no se note que lees
- **Preajuste «Mirada a cámara (móvil)»**: columna angosta (26 letras), guía pegada a la cámara (arriba) y el resto del texto atenuado. También hay preajustes para cristal y para monitor con cámara web.
- **Ancho de la columna** (Ajustes → Texto): entre 25 y 35 letras por línea, los ojos casi no se mueven de lado a lado.
- **Posición de la guía**: lo más cerca posible de la lente. En el teléfono, la cámara está arriba.
- **Enfocar la línea de lectura**: atenúa lo que está lejos de la guía para que la vista no se escape.
- **Modo discreto**: mientras el texto avanza se ocultan la barra de progreso y los avisos.
- Al arrancar (y después de cada pausa), el texto acelera de a poco en vez de salir de golpe.
- Fuera de la app: aléjate un poco de la pantalla (cuanto más lejos, menos se nota el movimiento de los ojos) y ensaya el guion antes de grabar.

### Avance por voz
Con **Avance → Tu voz**, el texto avanza mientras hablas y espera si paras o improvisas. Lo que ya dijiste se atenúa, y un punto verde arriba indica que el micrófono está escuchando. Si arrastras el texto, la app sigue desde ahí.
- Usa el reconocimiento de voz de Chrome, que **necesita internet**.
- El navegador solo deja usar el micrófono por `https://` o en la misma PC (`localhost`). En el teléfono, activa el flag de la sección [Nota sobre la pantalla encendida](#nota-sobre-la-pantalla-encendida), que también habilita el micrófono.
- Si no se puede usar el micrófono o no hay internet, el texto avanza a velocidad fija y la app avisa.
- Es un ajuste de cada dispositivo (no se comparte): solo escucha el que tienes cerca.

### Control táctil (durante la lectura)
- **Tocar**: reproducir o pausar (en pausa aparece la barra de controles).
- **Arrastrar**: mover el texto hacia adelante o hacia atrás.
- **Pellizcar**: cambiar el tamaño de letra.
- **Botón atrás de Android**: vuelve al editor.

### Control selfie Bluetooth, teclado o presentador
Los controles selfie se conectan como un **teclado Bluetooth**. Para configurarlo:
1. Empareja el control con el teléfono en los ajustes de Bluetooth de Android.
2. En la app, abre **Control → Botones, teclado y control selfie** y presiona el botón del control. En «Última tecla» verás qué tecla envía.
3. Usa **+ Asignar** para decidir qué hace cada botón.

Casi todos los controles selfie tienen dos botones: **Android**, que envía `Enter`, e **iOS**, que envía `Subir volumen`. Chrome para Android normalmente **no deja que las páginas web reciban las teclas de volumen**, así que usa el botón que envía `Enter`. Un presentador de diapositivas Bluetooth (`Re Pág`/`Av Pág`) o un teclado mini funcionan perfecto.

Botones predeterminados: `Enter`/`Espacio`/`Av Pág` = reproducir o pausar · `Re Pág`/`↑` = retroceder una línea · `↓` = avanzar una línea · `→`/`←` = velocidad · `+`/`-` = letra · `Inicio` = volver al principio · `Esc` = salir.
En el editor: `Ctrl+Enter` = empezar a leer · `?` = ayuda.

### Control remoto desde otro teléfono
Abre `http://<ip-de-tu-pc>:8000/remote` en un segundo teléfono (la sección **Control** muestra un código QR, que funciona sin internet). Desde ahí puedes reproducir, pausar, cambiar la velocidad y la letra, y ver el guion, el progreso y el tiempo restante. Indica si no hay ningún teleprompter abierto. Un control selfie emparejado con ese segundo teléfono también funciona.

## Nota sobre la pantalla encendida
Como la app se abre por `http://` (no `https://`), Chrome no permite usar la función oficial para mantener la pantalla encendida («Wake Lock»). La app usa un método alternativo, un video invisible. Si aun así la pantalla se apaga, prueba una de estas opciones:
- Sube el tiempo de espera de la pantalla en los ajustes de Android, o
- En Chrome del teléfono abre `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, agrega `http://<ip-de-tu-pc>:8000`, actívalo y reinicia Chrome. Eso también habilita el Wake Lock oficial.

## Si el teléfono no se conecta
- Comprueba que el teléfono y la PC estén en el **mismo Wi-Fi** (no en la red de invitados ni con datos móviles).
- En Windows, la red debe estar marcada como **privada**: Configuración → Red e Internet → propiedades de tu Wi-Fi. En una red pública, el puerto no se abre.
- Acepta el permiso de administrador al iniciar. El registro está en `%TEMP%\teleprompter-firewall.log`.
- En Mac o Linux, si usas un firewall, permite las conexiones entrantes de Python o del puerto 8000.
- Si usas una VPN, prueba a desconectarla.

## Privacidad y seguridad
- Los guiones se guardan en tu PC y en los navegadores donde abras la app. No se suben a internet.
- **PIN:** los demás dispositivos lo necesitan para entrar; en la PC del servidor no se pide. Se crea solo, cada dispositivo lo recuerda y puedes cambiarlo en **Control → Cambiar PIN**, lo que desconecta a todos los demás. Tras 5 fallos, ese dispositivo espera 5 minutos.
- **La conexión no va cifrada** (`http`): en un Wi-Fi público, alguien con conocimientos técnicos podría ver lo que se envía, incluido el PIN. Úsalo en redes de confianza y no expongas el puerto a internet.
- El servidor rechaza las peticiones de otras páginas web y solo responde por IP, `localhost` o el nombre de la PC. La app no carga código de terceros.
- El botón «Invítame un café» es un enlace a Ko-fi: no carga nada de ese sitio hasta que lo pulsas.
- El avance por voz es opcional y usa el reconocimiento de Chrome, que envía el audio a Google.

## Web y demo
La web de GitHub Pages tiene una portada (`web/`) y, en `/demo/`, una demo. La demo usa los mismos archivos que la app, sin servidor: los guiones quedan en el navegador de cada visitante y no hay control remoto ni pantallas sincronizadas. Se publica sola al subir cambios a `main` (en el repositorio, una vez: **Settings → Pages → Source → GitHub Actions**). Para verla en tu PC:

```
python demo/construir.py
python -m http.server 8080 --bind 127.0.0.1 --directory _site
```

## Archivos
- `server.py`: servidor web, biblioteca de guiones (API `/api/scripts`) y canal en tiempo real (Server-Sent Events).
- `iniciar.bat` / `iniciar.sh`: arrancan el servidor en Windows y en Mac o Linux.
- `firewall.ps1`: abre el puerto en el Firewall de Windows mientras el servidor corre y lo cierra al terminar.
- `static/index.html`, `styles.css`, `icons.svg`: la interfaz.
- `static/js/`: la lógica, en módulos — `main.js` (interfaz), `library.js` (biblioteca y sincronización), `prompter.js` (lectura), `format.js` (notas, pausas, énfasis, puntos clave y división en frases), `voice.js` (avance por voz), `preview.js` (vista previa), `keys.js` (botones), `state.js` (ajustes), `importers.js` (archivos), `net.js` (tiempo real), `config.js` (usuario de Ko-fi), `support.js` (botón de apoyo), `remote.js` (control remoto), `theme.js`, `util.js`.
- `web/`: la portada de la web.
- `demo/construir.py` y `.github/workflows/demo.yml`: crean y publican la web; `static/js/demo.js` tiene lo que solo aparece en ella.
- `static/remote.html`: la página del control remoto.
- `static/vendor/qrcode.min.js`: generador de códigos QR (copia local).
- `acceso.json`: se crea solo y guarda el PIN. Si lo borras, se crea otro al iniciar.
- `guiones.json`: se crea solo y guarda la biblioteca de guiones.

## Licencia
| Uso | ¿Se puede? |
|---|---|
| Uso personal, escuelas, ONG y organismos públicos | Sí, gratis |
| Grabar tus propios videos, aunque los monetices | Sí, gratis |
| Modificarlo y compartirlo gratis, con la misma licencia y los avisos | Sí |
| Venderlo, cobrar por él o incluirlo en un producto o servicio de pago | No |
| Usarlo dentro de una empresa, agencia o productora | No, sin permiso del autor |

Es un resumen; lo que vale es el texto de [PolyForm Noncommercial 1.0.0](LICENSE) y el [permiso para creadores](PERMISO-CREADORES.md). El código está disponible para todos, pero al no permitir el uso comercial no es «código abierto» en sentido estricto.

Incluye [QRCode.js](https://github.com/davidshimjs/qrcodejs), que conserva su [licencia MIT](static/vendor/LICENSE-qrcodejs.txt).
