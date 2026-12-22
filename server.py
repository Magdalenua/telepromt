"""Servidor del teleprompter para la red local.

Sirve la app web (carpeta static/), la biblioteca de guiones compartida entre
dispositivos y un canal en tiempo real (Server-Sent Events) para el control remoto.

Uso:  python server.py [puerto] [--sin-firewall]      (puerto por defecto 8000)
"""
import hashlib
import hmac
import http.server
import ipaddress
import json
import os
import queue
import re
import secrets
import socket
import sys
import threading
import time
import uuid
from urllib.parse import parse_qs, unquote, urlparse

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(BASE, "static")
LIBRARY_FILE = os.path.join(BASE, "guiones.json")
LEGACY_FILE = os.path.join(BASE, "guion.json")  # versión anterior: un solo guion compartido
ACCESS_FILE = os.path.join(BASE, "acceso.json")  # PIN y clave de las sesiones
MAX_BODY = 5 * 1024 * 1024
PORT_TRIES = 11

_args = [a for a in sys.argv[1:] if not a.startswith("--")]
_flags = {a for a in sys.argv[1:] if a.startswith("--")}
PORT = int(_args[0]) if _args else int(os.environ.get("PORT", 8000))
NO_FIREWALL = "--sin-firewall" in _flags or bool(os.environ.get("TP_NO_FIREWALL"))

# La página solo puede cargar y conectarse a lo que sirve este mismo servidor.
SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


class ApiError(Exception):
    def __init__(self, status, message, extra=None):
        super().__init__(message)
        self.status = status
        self.extra = extra or {}


# ---------- Tiempo real ----------
clients = set()
clients_lock = threading.Lock()


def disconnect_all():
    """Corta los canales abiertos: cada navegador se vuelve a conectar (si aún tiene permiso)."""
    with clients_lock:
        for q in list(clients):
            clients.discard(q)
            try:
                q.put_nowait(None)
            except queue.Full:
                pass


def broadcast(msg):
    data = json.dumps(msg, ensure_ascii=False)
    with clients_lock:
        for q in list(clients):
            try:
                q.put_nowait(data)
            except queue.Full:
                clients.discard(q)  # no está leyendo: se desconecta y el navegador reconecta solo


# ---------- Archivos ----------
def write_json_atomic(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    for attempt in range(10):  # OneDrive puede bloquear el archivo un momento mientras sincroniza
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 9:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                raise
            time.sleep(0.2)


# ---------- Acceso con PIN ----------
class Access:
    """PIN para los demás dispositivos. Quien lo acierta recibe una cookie de sesión.

    La cookie se calcula con una clave secreta y el PIN: al cambiar el PIN, dejan de valer todas.
    """
    COOKIE = "tp_sesion"
    IP_TRIES, IP_WINDOW = 5, 5 * 60          # fallos por dispositivo
    ALL_TRIES, ALL_WINDOW = 50, 60 * 60      # fallos entre todos, por si alguien cambia de IP

    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        self.fails = []  # (momento, ip)
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            self.pin, self.secret = data["pin"], data["secret"]
            if not re.fullmatch(r"[0-9]{6}", self.pin) or len(self.secret) < 32:
                raise ValueError
        except (OSError, ValueError, KeyError, TypeError):
            self.renew()

    def renew(self):
        with self.lock:
            self.pin = f"{secrets.randbelow(10 ** 6):06d}"
            self.secret = secrets.token_hex(32)
            self.fails = []
            try:
                write_json_atomic(self.path, {"pin": self.pin, "secret": self.secret})
            except OSError as e:
                print(f"  Aviso: no se pudo guardar el PIN ({e}); cambiará la próxima vez.")

    def token(self):
        return hmac.new(self.secret.encode(), self.pin.encode(), hashlib.sha256).hexdigest()

    def valid_cookie(self, header):
        for part in (header or "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == self.COOKIE and hmac.compare_digest(value.encode(), self.token().encode()):
                return True
        return False

    def login(self, ip, pin):
        with self.lock:
            now = time.monotonic()
            self.fails = [(t, i) for t, i in self.fails if now - t < self.ALL_WINDOW]
            mine = [t for t, i in self.fails if i == ip and now - t < self.IP_WINDOW]
            if len(mine) >= self.IP_TRIES or len(self.fails) >= self.ALL_TRIES:
                raise ApiError(429, "Demasiados intentos. Espera unos minutos y vuelve a probar.")
            if not hmac.compare_digest(str(pin).encode(), self.pin.encode()):
                self.fails.append((now, ip))
                raise ApiError(401, "PIN incorrecto")
            self.fails = [(t, i) for t, i in self.fails if i != ip]
            return self.token()


def now_ms():
    return int(time.time() * 1000)


class Library:
    """Biblioteca de guiones en memoria, guardada en guiones.json en cada cambio."""

    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        self.scripts = self._load()

    def _load(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                scripts = json.load(f).get("scripts", {})
            if isinstance(scripts, dict):
                return scripts
            raise ValueError("formato desconocido")
        except FileNotFoundError:
            pass
        except (OSError, ValueError, AttributeError) as e:
            backup = self.path + f".danado-{int(time.time())}"
            print(f"  Aviso: no se pudo leer {os.path.basename(self.path)} ({e}).")
            try:
                os.replace(self.path, backup)
                print(f"  Se guardó una copia en {os.path.basename(backup)} y se empieza una biblioteca vacía.\n")
            except OSError:
                pass
        return self._migrate_legacy()

    def _migrate_legacy(self):
        try:
            with open(LEGACY_FILE, encoding="utf-8") as f:
                old = json.load(f)
        except (OSError, ValueError):
            return {}
        text = str(old.get("text", ""))
        if not text.strip():
            return {}
        stamp = int(old.get("updated") or now_ms())
        sid = uuid.uuid4().hex[:12]
        return {sid: {"id": sid, "name": "Guion compartido", "text": text, "created": stamp, "updated": stamp}}

    def all(self):
        with self.lock:
            return sorted(self.scripts.values(), key=lambda s: s["updated"], reverse=True)

    def get(self, sid):
        with self.lock:
            doc = self.scripts.get(sid)
        if not doc:
            raise ApiError(404, "Ese guion no existe")
        return doc

    def put(self, sid, msg):
        name = str(msg.get("name") or "").strip()[:120] or "Sin título"
        text = str(msg.get("text") or "")
        base = msg.get("base")
        with self.lock:
            current = self.scripts.get(sid)
            if current and isinstance(base, (int, float)) and current["updated"] > base:
                raise ApiError(409, "El guion cambió en otro dispositivo", {"script": current})
            stamp = max(now_ms(), current["updated"] + 1 if current else 0)
            created = current["created"] if current else int(msg.get("created") or stamp)
            doc = {"id": sid, "name": name, "text": text, "created": created, "updated": stamp}
            scripts = {**self.scripts, sid: doc}
            self._persist(scripts)
            self.scripts = scripts
        return doc

    def delete(self, sid):
        with self.lock:
            if sid not in self.scripts:
                return False
            scripts = {k: v for k, v in self.scripts.items() if k != sid}
            self._persist(scripts)
            self.scripts = scripts
        return True

    def _persist(self, scripts):
        try:
            write_json_atomic(self.path, {"version": 1, "scripts": scripts})
        except OSError as e:
            raise ApiError(500, f"No se pudo guardar en la PC: {e}")


library = Library(LIBRARY_FILE)
access = Access(ACCESS_FILE)


def lan_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return [ip for ip in ips if not ip.startswith("127.")] or ["127.0.0.1"]


def host_allowed(header):
    """Solo se atiende por IP, localhost o el nombre de esta PC.

    Si una página de internet hace que su dominio apunte a esta PC (DNS rebinding), el navegador
    manda ese dominio en Host: se rechaza y no puede leer los guiones.
    """
    try:
        name = (urlparse(f"//{header}").hostname or "").rstrip(".")
    except ValueError:
        return False
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        pass
    pc = socket.gethostname().lower()
    return name in {"localhost", pc, f"{pc}.local"}


# ---------- HTTP ----------
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".svg": "image/svg+xml",
        ".webmanifest": "application/manifest+json",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        # Archivos: el navegador revalida (304 si no cambiaron). API: nunca se guarda.
        api = self.path.startswith("/api/")
        self.send_header("Cache-Control", "no-store" if api else "no-cache")
        for name, value in SECURITY_HEADERS.items():
            self.send_header(name, value)
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)  # no mostrar el contenido de las carpetas

    def check_origin(self, method):
        """Rechaza lo que pidan otras páginas web abiertas en un navegador de la red."""
        host = self.headers.get("Host", "")
        if not host_allowed(host):
            raise ApiError(403, "Dirección no permitida: usa la que muestra la consola")
        if method in ("GET", "HEAD"):
            return
        origin = self.headers.get("Origin")
        if origin is not None and urlparse(origin).netloc.lower() != host.lower():
            raise ApiError(403, "Petición de otro sitio web rechazada")

    def log_message(self, fmt, *args):
        if not self.path.startswith("/api/"):
            super().log_message(fmt, *args)

    def is_local(self):
        return ipaddress.ip_address(self.client_address[0]).is_loopback

    def is_authorized(self):
        """Esta PC entra sin PIN; los demás dispositivos, con la cookie que da el PIN."""
        return self.is_local() or access.valid_cookie(self.headers.get("Cookie"))

    def send_login_page(self):
        with open(os.path.join(ROOT, "login.html"), "rb") as f:
            body = f.read()
        self.send_response(401)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, obj, status=200, headers=None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self, limit=MAX_BODY):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ApiError(400, "Content-Length inválido")
        if length < 0:
            raise ApiError(400, "Content-Length inválido")
        if length > limit:
            self.close_connection = True
            # Se descarta el cuerpo para que el navegador reciba la respuesta y no un corte de conexión.
            remaining = min(length, 16 * limit)
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 65536))
                if not chunk:
                    break
                remaining -= len(chunk)
            raise ApiError(413, "El guion es demasiado grande (máximo 5 MB)" if limit == MAX_BODY else "Petición demasiado grande")
        try:
            msg = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            raise ApiError(400, "JSON inválido")
        if not isinstance(msg, dict):
            raise ApiError(400, "Se esperaba un objeto JSON")
        return msg

    def route(self, method):
        url = urlparse(self.path)
        path = url.path
        query = parse_qs(url.query)
        try:
            self.check_origin(method)
            if method == "POST" and path == "/api/login":
                token = access.login(self.client_address[0], self.read_json(1024).get("pin"))
                cookie = f"{access.COOKIE}={token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax"
                return self.send_json({"ok": True}, headers={"Set-Cookie": cookie})
            if not self.is_authorized():
                raise ApiError(401, "Este dispositivo necesita el PIN")
            if method == "POST" and path == "/api/pin":
                if not self.is_local():
                    raise ApiError(403, "El PIN solo se puede cambiar desde la PC del servidor")
                access.renew()
                disconnect_all()
                print(f"  PIN nuevo: {access.pin}")
                return self.send_json({"pin": access.pin})
            if path == "/api/scripts" or path.startswith("/api/scripts/"):
                return self.scripts_api(method, path, query)
            if method == "GET" and path == "/api/events":
                return self.event_stream()
            if method == "GET" and path == "/api/info":
                return self.send_json({"ips": lan_ips(), "port": PORT, "pin": access.pin, "local": self.is_local()})
            if method == "POST" and path == "/api/cmd":
                msg = self.read_json()
                broadcast({"type": "cmd", "action": msg.get("action"), "value": msg.get("value")})
                return self.send_json({"ok": True})
            if method == "POST" and path == "/api/state":
                broadcast({**self.read_json(), "type": "state"})
                return self.send_json({"ok": True})
            raise ApiError(404, "No encontrado")
        except ApiError as e:
            self.send_json({"error": str(e), **e.extra}, e.status)
        except (ConnectionError, TimeoutError):
            pass
        except Exception as e:  # nunca dejar al cliente sin respuesta
            print(f"  Error inesperado en {method} {path}: {e!r}")
            try:
                self.send_json({"error": "Error interno del servidor"}, 500)
            except OSError:
                pass

    def scripts_api(self, method, path, query):
        rest = path[len("/api/scripts"):].strip("/")
        sender = (query.get("from") or [None])[0]
        if not rest:
            if method != "GET":
                raise ApiError(405, "Método no permitido")
            return self.send_json({"scripts": library.all()})
        sid = unquote(rest)
        if not ID_RE.match(sid):
            raise ApiError(400, "Identificador inválido")
        if method == "GET":
            return self.send_json(library.get(sid))
        if method == "PUT":
            msg = self.read_json()
            doc = library.put(sid, msg)
            broadcast({"type": "library", "action": "put", "id": sid, "updated": doc["updated"], "from": msg.get("from")})
            return self.send_json({"id": sid, "updated": doc["updated"], "created": doc["created"]})
        if method == "DELETE":
            if library.delete(sid):
                broadcast({"type": "library", "action": "delete", "id": sid, "from": sender})
            return self.send_json({"ok": True})
        raise ApiError(405, "Método no permitido")

    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith("/api/"):
            return self.route("GET")
        if path in ("/remote", "/control"):
            self.path = "/remote.html"
        if not self.page_allowed("GET"):
            return
        # Los guiones solo salen por la API; aquí basta con mostrar el PIN en lugar de las páginas.
        if (path == "/" or self.path.endswith(".html")) and not self.is_authorized():
            return self.send_login_page()
        super().do_GET()

    def do_HEAD(self):
        if self.page_allowed("HEAD"):
            super().do_HEAD()

    def page_allowed(self, method):
        try:
            self.check_origin(method)
            return True
        except ApiError as e:
            self.send_error(e.status, "Direccion no permitida")
            return False

    def do_POST(self):
        self.route("POST")

    def do_PUT(self):
        self.route("PUT")

    def do_DELETE(self):
        self.route("DELETE")

    def event_stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        q = queue.Queue(maxsize=200)
        with clients_lock:
            clients.add(q)
        try:
            self.wfile.write(b"retry: 2000\n\n")
            self.wfile.flush()
            while True:
                with clients_lock:
                    if q not in clients:
                        break  # se descartó por no leer a tiempo
                try:
                    data = q.get(timeout=15)
                    if data is None:
                        break  # cambió el PIN
                    self.wfile.write(f"data: {data}\n\n".encode("utf-8"))
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except OSError:
            pass
        finally:
            with clients_lock:
                clients.discard(q)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    # En Windows SO_REUSEADDR deja que dos servidores usen el mismo puerto: se pide uso exclusivo.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            return  # el teléfono cerró la conexión; no es un error del servidor
        super().handle_error(request, client_address)


def create_server(port):
    for p in range(port, port + PORT_TRIES):
        try:
            return Server(("0.0.0.0", p), Handler), p
        except OSError:
            print(f"  El puerto {p} está ocupado (¿hay otro servidor abierto?). Probando el {p + 1}…")
    print(f"\n  No se encontró un puerto libre entre {port} y {port + PORT_TRIES - 1}.")
    print("  Cierra la otra ventana del teleprompter o indica otro puerto:  python server.py 9000\n")
    sys.exit(1)


def open_firewall():
    """Abre el puerto en el Firewall de Windows mientras este proceso viva (ver firewall.ps1).

    Pide permiso de administrador; el script espera a que el servidor termine
    (aunque se cierre la ventana) y vuelve a cerrar el puerto.
    """
    script = os.path.join(BASE, "firewall.ps1")
    if NO_FIREWALL or os.name != "nt" or not os.path.exists(script):
        return
    import ctypes
    args = (f'-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{script}" '
            f'-ServerPid {os.getpid()} -Port {PORT} -Python "{sys.executable}"')
    rc = ctypes.windll.shell32.ShellExecuteW(None, "runas", "powershell.exe", args, None, 0)
    if rc <= 32:
        print("  Aviso: no se abrió el puerto en el firewall (se rechazó el permiso de administrador).")
        print("  Los teléfonos no podrán conectarse; solo funcionará en esta PC.\n")


def main():
    global PORT
    server, PORT = create_server(PORT)
    open_firewall()
    count = len(library.scripts)
    print(f"\n  Teleprompter listo ({count} guion{'es' if count != 1 else ''} en la biblioteca).")
    # Solo la IP de la red principal (la que tiene salida a internet): las demás son de
    # adaptadores virtuales (VPN, WSL, VMware…) y no sirven para conectar el teléfono.
    ip = lan_ips()[0]
    print("  Abre en tu teléfono (misma red Wi-Fi):\n")
    print(f"    Teleprompter:    http://{ip}:{PORT}/")
    print(f"    Control remoto:  http://{ip}:{PORT}/remote\n")
    print(f"    PIN:             {access.pin}   (se pide una vez en cada dispositivo)\n")
    print(f"  En esta PC:        http://localhost:{PORT}/   (sin PIN)\n")
    if NO_FIREWALL:
        print("  Firewall: sin cambios (--sin-firewall).")
    print("  Ctrl+C para detener.\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
