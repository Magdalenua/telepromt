"""Crea en _site/ la web para GitHub Pages: la portada (web/) y, en demo/, la app de static/ sin servidor.

Uso:  python demo/construir.py [usuario/repositorio]
En GitHub Actions, el repositorio se toma solo de GITHUB_REPOSITORY.
"""
import filecmp
import os
import re
import shutil
import sys
import tempfile
import time

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(BASE, "static")
WEB = os.path.join(BASE, "web")
SITE = os.path.join(BASE, "_site")
# Páginas que necesitan el servidor.
SKIP = shutil.ignore_patterns("remote.html", "login.html", "remote.js", "login.js")
# GitHub Pages no deja configurar cabeceras: la política de seguridad va en la página.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "object-src 'none'; base-uri 'none'; form-action 'self'")


def replace_once(path, old, new):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if text.count(old) != 1:
        sys.exit(f"Error: se esperaba una vez «{old.strip()}» en {os.path.basename(path)}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))


def retry(action, *args):
    """OneDrive o el antivirus pueden tener un archivo ocupado un momento."""
    for attempt in range(20):
        try:
            return action(*args)
        except PermissionError:
            if attempt == 19:
                raise
            time.sleep(0.25)


def files_in(root):
    return {os.path.relpath(os.path.join(folder, name), root)
            for folder, _, names in os.walk(root) for name in names}


def publish(source, target):
    """Deja target igual que source, tocando solo los archivos que cambian."""
    new = files_in(source)
    for name in new:
        src, dst = os.path.join(source, name), os.path.join(target, name)
        if not (os.path.isfile(dst) and filecmp.cmp(src, dst, shallow=False)):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            retry(shutil.copyfile, src, dst)
    for name in files_in(target) - new:
        retry(os.remove, os.path.join(target, name))


def build(repo, out):
    demo = os.path.join(out, "demo")
    shutil.copytree(WEB, out, dirs_exist_ok=True)
    shutil.copytree(SRC, demo, ignore=SKIP, dirs_exist_ok=True)
    shutil.copy(os.path.join(BASE, "docs", "ajustes.jpg"), out)
    for name in ("LICENSE", "PERMISO-CREADORES.md"):
        shutil.copy(os.path.join(BASE, name), out)
    config = os.path.join(demo, "js", "config.js")
    replace_once(config, "export const DEMO = false;", "export const DEMO = true;")
    replace_once(config, "export const REPO = '';", f"export const REPO = '{repo}';")
    charset = '  <meta charset="utf-8">\n'
    for folder in (out, demo):
        replace_once(os.path.join(folder, "index.html"), charset,
                     f'{charset}  <meta http-equiv="Content-Security-Policy" content="{CSP}">\n')


def main():
    repo = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("GITHUB_REPOSITORY", "")
    if repo and not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        sys.exit("Error: el repositorio debe tener la forma usuario/repositorio")
    with tempfile.TemporaryDirectory() as tmp:
        build(repo, tmp)
        publish(tmp, SITE)
    print(f"Web creada en _site/ ({repo or 'sin repositorio: no habrá enlaces de descarga'})")


if __name__ == "__main__":
    main()
