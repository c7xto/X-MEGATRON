"""Run the bot on the OptikLink panel host (Python only, Node borrowed from ../whatsapp).

start.py runs this from the bot folder. It installs the locked npm packages when the lock
file changes, waits until .env has a SESSION_ID, then runs the bot and restarts it with backoff.
Never exits by itself: start.py's restart wait would also hold up the bots beside it.
"""

import hashlib
import os
import re
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# Only basic settings reach Node; the bot reads the rest from its own .env
# (dotenv does not override variables that are already set).
KEEP_ENV = {"HOME", "LANG", "LC_ALL", "PATH", "TZ", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"}


def say(text):
    print(f"megatron: {text}", flush=True)


def node_bin():
    found = sorted((ROOT.parent / "whatsapp" / ".node").glob("node-v*-linux-x64/bin"))
    if not found:
        raise RuntimeError("no Node in ../whatsapp/.node yet")
    return found[-1]


def install(bin_dir):
    env = {k: v for k, v in os.environ.items() if k in KEEP_ENV}
    env["PATH"] = f"{bin_dir}{os.pathsep}{env.get('PATH', '')}"
    # package.json too: its allowScripts list decides which install scripts npm runs
    lock = hashlib.sha256((ROOT / "package.json").read_bytes() + (ROOT / "package-lock.json").read_bytes()).hexdigest()
    stamp = ROOT / "node_modules" / ".lock-sha256"
    if not stamp.exists() or stamp.read_text() != lock:
        say("installing packages")
        # install scripts stay on: sharp (stickers) and ffmpeg-static fetch their binaries
        subprocess.run([str(bin_dir / "npm"), "ci", "--omit=dev", "--no-audit", "--no-fund"],
                       cwd=ROOT, env={**env, "npm_config_cache": str(ROOT / ".npm-cache")}, check=True, timeout=1200)
        subprocess.run(["rm", "-rf", str(ROOT / ".npm-cache")])
        stamp.write_text(lock)
    return env


def has_session():
    try:
        return bool(re.search(r"^\s*SESSION_ID\s*=\s*\S+~\S+", (ROOT / ".env").read_text(), re.M))
    except OSError:
        return False


def main():
    while True:
        try:
            bin_dir = node_bin()
            env = install(bin_dir)
            break
        except Exception as error:
            say(f"setup failed ({type(error).__name__}: {error}), trying again in 5 min")
            time.sleep(300)
    if not has_session():
        say("waiting for SESSION_ID in .env (checked every 30 s)")
        while not has_session():
            time.sleep(30)
    delay = 5
    while True:
        started = time.monotonic()
        # the bot restarts itself above 400 MB RSS; this host has far less to spare
        code = subprocess.call([str(bin_dir / "node"), "--max-old-space-size=160", "index.js"], cwd=ROOT, env=env)
        delay = 5 if time.monotonic() - started > 600 else min(delay * 2, 300)
        say(f"exited ({code}), starting again in {delay} s")
        time.sleep(delay)


if __name__ == "__main__":
    main()
