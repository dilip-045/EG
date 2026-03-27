import ee
import os

def load_backend_env(env_path: str) -> None:
    if not os.path.exists(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as f:
        for raw in f.read().splitlines():
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            # Override to ensure local .env is authoritative.
            # If val is empty, clear the variable so scripts can behave like "unset".
            if val == "":
                os.environ.pop(key, None)
            else:
                os.environ[key] = val


base_dir = os.path.dirname(os.path.abspath(__file__))
load_backend_env(os.path.join(base_dir, "backend", ".env"))

project = os.environ.get("EE_PROJECT_ID") or None
print("Using EE_PROJECT_ID:", project)
if project:
    ee.Initialize(project=project)
else:
    ee.Initialize()
print("EE init ok")

