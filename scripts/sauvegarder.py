#!/usr/bin/env python3
"""Create a portable snapshot of the garden in a new ZIP file."""
import argparse
import contextlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import zipfile
from datetime import datetime, timezone

PROJECT = Path(__file__).resolve().parents[2]
LIVE_DB = "potager.sqlite"
SQL_FILES = {LIVE_DB, LIVE_DB + "-wal", LIVE_DB + "-shm", LIVE_DB + "-journal"}
# Older maintenance tools on the original Mac can still find these two scripts.
CODE_LINKS = {"illustrations/crop-photos/download.mjs", "illustrations/crop-photos/integrate-generated.mjs"}
PROJECT_DOCUMENTS = ("output", "artifacts", "sources", "README.md", "CADRAGE.md",
                     "BACKLOG.md", "DEMARRAGE.md", "Installer les photos validées.command",
                     "Compléter les images des fiches.command")


def inventory(root, private_data=False):
    files = {}
    for p in root.rglob("*"):
        key = p.relative_to(root).as_posix()
        if (private_data and key in SQL_FILES) or p.name == ".DS_Store":
            continue
        if p.is_symlink():
            if private_data and key in CODE_LINKS:
                continue
            raise ValueError(f"Lien externe ou non archivable à vérifier : {p}")
        if p.is_file():
            stat = p.stat()
            files[key] = (stat.st_ino, stat.st_size, stat.st_mtime_ns)
    return files


def validate_attachments(state, data, files):
    def require(key):
        if key not in files:
            raise ValueError(f"Fichier référencé introuvable : {key}")
    extensions = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}
    for photo in state["photos"]:
        require(f"photos/{photo['id']}.{extensions[photo['mime']]}")
    for crop in state["crops"] + [c.get("cropSnapshot") or {} for c in state["cycles"]]:
        file = (crop.get("diagram") or {}).get("file")
        if file:
            require(f"diagrams/{file}")
    manifest = data / "illustrations/crop-photos/manifest.json"
    if manifest.exists():
        for photo in json.loads(manifest.read_text())["photos"].values():
            if photo.get("downloaded"):
                require(f"illustrations/crop-photos/{photo['file']}")


def write_archive(data, target, history):
    # Keep incomplete output outside the destination's visible ZIP names.
    with tempfile.TemporaryDirectory(prefix=".potager-", dir=target.parent) as work:
        db_copy = Path(work) / LIVE_DB
        archive = Path(work) / "archive.zip"
        with contextlib.closing(sqlite3.connect((data / LIVE_DB).as_uri() + "?mode=ro", uri=True)) as source:
            version = source.execute("PRAGMA data_version").fetchone()
            files = inventory(data, private_data=True)
            with contextlib.closing(sqlite3.connect(db_copy)) as snapshot:
                source.backup(snapshot)
                snapshot.execute("PRAGMA journal_mode=DELETE")
                if snapshot.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                    raise ValueError("Le contrôle d’intégrité SQLite a échoué.")
                row = snapshot.execute("SELECT value FROM app_state WHERE id=1").fetchone()
                if not row:
                    raise ValueError("La base ne contient aucun état du potager.")
                state = json.loads(row[0])
            validate_attachments(state, data, files)
            with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED, compresslevel=5) as bundle:
                bundle.write(db_copy, "data/" + LIVE_DB)
                for name in sorted(files):
                    bundle.write(data / name, "data/" + name)
                if history:
                    for name in PROJECT_DOCUMENTS:
                        item = history / name
                        if item.is_dir():
                            for key in sorted(inventory(item)):
                                bundle.write(item / key, "archives-projet/" + name + "/" + key)
                        elif item.is_file():
                            bundle.write(item, "archives-projet/" + name)
            if inventory(data, private_data=True) != files or source.execute("PRAGMA data_version").fetchone() != version:
                raise ValueError("Le potager a changé pendant la copie. Relancez la sauvegarde.")
        with zipfile.ZipFile(archive) as bundle:
            if bundle.testzip() is not None:
                raise ValueError("Le contrôle des fichiers ZIP a échoué.")
        if target.exists():
            raise FileExistsError(target)
        # The temporary file and the destination are on the same volume.
        archive.rename(target)
    return state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="Dossier de sauvegarde")
    parser.add_argument("--data", type=Path, default=os.environ.get("POTAGER_DATA_DIR") or PROJECT / "data")
    parser.add_argument("--archives-projet", type=Path, metavar="DOSSIER", help="Inclure les documents et travaux préparatoires du projet")
    args = parser.parse_args()
    os.umask(0o077)
    data = args.data.expanduser().resolve(strict=True)
    destination = args.destination.expanduser().resolve()
    if data == destination or data in destination.parents:
        parser.error("Choisissez une destination en dehors du dossier de données.")
    history = args.archives_projet.resolve(strict=True) if args.archives_projet else None
    if history and any((history / name) in (destination, *destination.parents) for name in PROJECT_DOCUMENTS):
        parser.error("Choisissez une destination en dehors des documents archivés.")
    destination.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d_%H%M%S_%fZ")
    target = destination / f"Potager-donnees-{stamp}.zip"
    state = write_archive(data, target, history)
    print(f"{target}\nRévision {state['revision']} · {len(state['crops'])} fiches · {len(state['cycles'])} cultures")


if __name__ == "__main__":
    main()
