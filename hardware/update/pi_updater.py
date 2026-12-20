"""Pi updater. Run from a stable path outside the version directories."""
import base64
import fcntl
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import time
import uuid
from datetime import datetime
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

VERSION = re.compile(r"(?:initial|\d{1,6}\.\d{1,6}\.\d{1,6})")
MAX_EXPANDED = 256 * 1024 * 1024


def atomic_json(path, value):
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as output:
        json.dump(value, output)
        output.flush()
        os.fsync(output.fileno())
    tmp.replace(path)
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def extract_bundle(path, target):
    total, seen = 0, set()
    with tarfile.open(path, "r:gz") as archive:
        for member in archive:
            relative = PurePosixPath(member.name)
            if (not member.isfile() or relative.is_absolute() or ".." in relative.parts
                    or any(part.startswith(".") for part in relative.parts)
                    or relative in seen or len(seen) >= 1000):
                raise ValueError("Archive contains an invalid entry")
            seen.add(relative)
            total += member.size
            if total > MAX_EXPANDED:
                raise ValueError("Unpacked bundle exceeds limit")
            output = target.joinpath(*relative.parts)
            output.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(member) as source, output.open("xb") as destination:
                shutil.copyfileobj(source, destination)
    if not (target / "edge_client.py").is_file() or not (target / "check_runtime.py").is_file():
        raise ValueError("Missing runtime entrypoint")


class Updater:
    def __init__(self, directory):
        self.root = directory.resolve()
        self.downloads = self.root / "downloads"
        self.releases = self.root / "releases"
        for path in (self.downloads, self.releases):
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.env = self.root / "shared" / ".env"
        from dotenv import dotenv_values

        config = dotenv_values(self.env)
        device = config["DEVICE_ID"]
        self.url = config["BACKEND_BASE_URL"].rstrip("/") + "/api/devices/" + quote(device, safe="") + "/pi-update"
        self.token = config["EDGE_RECOGNITION_TOKEN"]
        if len(self.token) < 32 or not self.url.startswith(("https://", "http://")):
            raise ValueError("Invalid backend URL or device credential")
        self.public_key = Path(os.environ["SMARTFACE_RELEASE_KEY"]).resolve()
        self.current = self.root / "current"
        self.state_file = self.root / "state.json"
        self.journal = self.root / "install.json"
        self.challenge = self.root / "boot-challenge.json"
        self.ready = self.root / "boot-ready.json"
        self.state = json.loads(self.state_file.read_text()) if self.state_file.is_file() else {
            "current": "initial", "previous": None, "initial": str(self.current.resolve(strict=True)),
        }
        atomic_json(self.state_file, self.state)

    def request(self, path, body=None, timeout=30):
        data = None if body is None else json.dumps(body).encode()
        req = Request(self.url + path, data=data, headers={
            "Authorization": "Bearer " + self.token, "Content-Type": "application/json",
        })
        return urlopen(req, timeout=timeout)

    def post(self, path, body):
        with self.request(path, body) as result:
            return json.load(result).get("data")

    def report(self, job, status, size=0, message=None):
        self.post(f"/{job}/progress", {"status": status, "bytes": size, "message": message})

    def target(self, version):
        if not VERSION.fullmatch(version):
            raise ValueError("Invalid version")
        return Path(self.state["initial"]) if version == "initial" else self.releases / version

    def switch(self, version):
        target = self.target(version)
        if not (target / "edge_client.py").is_file():
            raise ValueError("Release directory is missing")
        temp = self.root / ".next-current"
        temp.unlink(missing_ok=True)
        temp.symlink_to(target, target_is_directory=True)
        temp.replace(self.current)
        fd = os.open(self.root, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    @staticmethod
    def restart():
        subprocess.run(["sudo", "-n", "/usr/bin/systemctl", "restart", "smartface-edge.service"],
                       check=True, timeout=30)

    def verify(self, offer):
        manifest = base64.b64decode(offer["manifest"], validate=True)
        signature = base64.b64decode(offer["signature"], validate=True)
        if len(manifest) > 4096 or len(signature) != 64:
            raise ValueError("Unexpected signature or manifest size")
        mf, sf = self.downloads / "manifest.json", self.downloads / "manifest.sig"
        mf.write_bytes(manifest)
        sf.write_bytes(signature)
        subprocess.run(["openssl", "pkeyutl", "-verify", "-rawin", "-pubin", "-inkey", str(self.public_key),
                        "-in", str(mf), "-sigfile", str(sf)], check=True, timeout=10, stdout=subprocess.DEVNULL)
        data = json.loads(manifest)
        if (data["version"] != offer["job"]["version"] or data["target"] != "linux-arm64"
                or platform.machine().lower() not in ("aarch64", "arm64")
                or type(data["bytes"]) is not int or not 0 < data["bytes"] <= 64 * 1024 * 1024
                or not re.fullmatch(r"[a-f0-9]{64}", data["sha256"])):
            raise ValueError("Release is not compatible with this Pi")
        return data

    def prepare(self, offer):
        job = offer["job"]["id"]
        release = self.verify(offer)
        # Reserve space for the archive and its bounded extraction before starting.
        if shutil.disk_usage(self.root).free < release["bytes"] + MAX_EXPANDED:
            raise ValueError("Không đủ dung lượng để chuẩn bị bản cập nhật")
        bundle = self.downloads / "bundle.part"
        staging = self.releases / ".staging"
        self.report(job, "DOWNLOADING")
        count, last, digest = 0, 0.0, hashlib.sha256()
        try:
            with self.request(f"/{job}/bundle", timeout=60) as response, bundle.open("wb") as output:
                while chunk := response.read(256 * 1024):
                    count += len(chunk)
                    if count > release["bytes"]:
                        raise ValueError("Bundle exceeds manifest size")
                    digest.update(chunk)
                    output.write(chunk)
                    if time.monotonic() - last >= 1:
                        self.report(job, "DOWNLOADING", count)
                        last = time.monotonic()
            if count != release["bytes"] or digest.hexdigest() != release["sha256"]:
                raise ValueError("Bundle hash mismatch")
            shutil.rmtree(staging, ignore_errors=True)
            staging.mkdir(mode=0o700)
            extract_bundle(bundle, staging)
            (staging / ".env").symlink_to(self.env)
            with subprocess.Popen([sys.executable, "check_runtime.py"], cwd=staging) as check:
                deadline = time.monotonic() + 90
                try:
                    while check.poll() is None:
                        if time.monotonic() >= deadline:
                            raise TimeoutError("Runtime check took too long")
                        try:
                            check.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            self.report(job, "DOWNLOADING", count)
                    if check.returncode != 0:
                        raise RuntimeError("Kiểm tra môi trường Pi thất bại")
                finally:
                    if check.poll() is None:
                        check.kill()
            target = self.target(release["version"])
            if target.resolve() == self.current.resolve() or release["version"] == self.state["previous"]:
                if not target.is_dir():
                    raise ValueError("Retained version is missing")
            else:
                shutil.rmtree(target, ignore_errors=True)
                staging.replace(target)
            self.report(job, "READY", count)
        finally:
            bundle.unlink(missing_ok=True)
            shutil.rmtree(staging, ignore_errors=True)

    def recover(self):
        if not self.journal.exists():
            return
        entry = json.loads(self.journal.read_text())
        if entry["phase"] == "switching":
            self.challenge.unlink(missing_ok=True)
            self.switch(entry["previous"])
            self.restart()
            entry["phase"] = "rolled_back"
            atomic_json(self.journal, entry)
        elif entry["phase"] == "validated":
            self.state.update(current=entry["version"], previous=entry["previous"])
            atomic_json(self.state_file, self.state)
        phase = entry["phase"]
        self.report(entry["job"], "COMPLETE" if phase == "validated" else "ROLLED_BACK",
                    message=None if phase == "validated" else "Pi đã quay về bản trước")
        self.journal.unlink(missing_ok=True)
        self.challenge.unlink(missing_ok=True)
        self.cleanup()

    def install_locked(self, job):
        target = job["version"]
        previous = self.state["current"]
        entry = {"job": job["id"], "version": target, "previous": previous, "phase": "switching"}
        # Write recovery intent before the network claim and before changing the symlink.
        atomic_json(self.journal, {**entry, "phase": "claim"})
        try:
            self.report(job["id"], "INSTALLING")
        except HTTPError:
            self.journal.unlink(missing_ok=True)
            raise
        atomic_json(self.journal, entry)
        nonce = uuid.uuid4().hex
        self.ready.unlink(missing_ok=True)
        atomic_json(self.challenge, {"nonce": nonce, "path": str(self.target(target).resolve())})
        started = time.monotonic()
        self.switch(target)
        self.restart()
        while time.monotonic() - started < 60:
            if self.ready.is_file() and json.loads(self.ready.read_text()).get("nonce") == nonce:
                # Record local success before sending any possibly ambiguous HTTP acknowledgement.
                entry["phase"] = "validated"
                atomic_json(self.journal, entry)
                self.recover()
                return
            time.sleep(0.5)
        raise TimeoutError("Phiên bản mới không báo sẵn sàng trong 60 giây")

    def cleanup(self, keep=None):
        retained = {self.state["current"], self.state["previous"], keep}
        for path in self.releases.iterdir():
            if path.is_dir() and VERSION.fullmatch(path.name) and path.name not in retained:
                shutil.rmtree(path)

    def tick(self):
        with (self.root / "gate.lock").open("a") as guard:
            if self.journal.exists():
                entry = json.loads(self.journal.read_text())
                if entry["phase"] == "claim":
                    # An ambiguous claim never changed the running release.
                    try:
                        self.report(entry["job"], "FAILED", message="Pi chưa chuyển phiên bản")
                    except HTTPError as exc:
                        if exc.code != 409:
                            raise
                    self.journal.unlink(missing_ok=True)
                else:
                    fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    self.recover()
                    return
            offer = self.post("/poll", {"current": self.state["current"], "previous": self.state["previous"]})
            job = offer["job"]
            self.cleanup(job["version"] if job else None)
            if not job:
                return
            uuid.UUID(job["id"])
            if job["status"] == "INSTALLING":
                self.report(job["id"], "FAILED", message="Pi không còn thông tin chuyển phiên bản")
                return
            if job["status"] != "READY":
                try:
                    if job["rollback"]:
                        if job["version"] != self.state["previous"] or not self.target(job["version"]).is_dir():
                            raise ValueError("Bản quay lui không còn trên Pi")
                        self.report(job["id"], "READY")
                    else:
                        self.prepare(offer)
                except Exception as exc:
                    message = str(exc) if isinstance(exc, ValueError) else type(exc).__name__
                    self.report(job["id"], "FAILED", message=message[:240])
                return
            if job["scheduled_at"] and datetime.fromisoformat(job["scheduled_at"].replace("Z", "+00:00")).timestamp() > time.time():
                return
            if not self.target(job["version"]).is_dir():
                self.report(job["id"], "FAILED", message="Thiếu thư mục phiên bản")
                return
            try:
                fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return
            try:
                self.install_locked(job)
            except Exception:
                if self.journal.exists() and json.loads(self.journal.read_text())["phase"] == "switching":
                    self.recover()
                raise


if __name__ == "__main__":
    updater = Updater(Path(os.environ["SMARTFACE_UPDATE_ROOT"]))
    with (updater.root / "updater.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        while True:
            try:
                updater.tick()
            except Exception as error:
                print(f"[UPDATE] {type(error).__name__}", flush=True)
            time.sleep(5)
