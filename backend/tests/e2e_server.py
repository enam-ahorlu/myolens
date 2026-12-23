"""The API for the browser tests, with only Cloud Storage replaced.

Sign-in and Firestore go to the Firebase emulators and the real models run. The stand-in bucket
listens on its own port, so an upload is cross-origin exactly as in production, and it applies
the policy in ``infra/storage-cors.json``. Not a test module, and never deployed.

Run by ``frontend/playwright.config.ts``: ``python -m tests.e2e_server``.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.adapters.storage import get_object_store
from app.main import app

BUCKET_PORT = 8001
CORS_FILE = Path(__file__).resolve().parents[2] / "infra" / "storage-cors.json"


class LocalObjectStore:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def signed_upload_url(self, object_name: str, content_type: str) -> str:
        return f"http://localhost:{BUCKET_PORT}/{object_name}"

    def read_bytes(self, object_name: str) -> bytes:
        return self.objects[object_name]

    def size_bytes(self, object_name: str) -> int | None:
        blob = self.objects.get(object_name)
        return None if blob is None else len(blob)


def bucket_app(store: LocalObjectStore) -> FastAPI:
    rule = json.loads(CORS_FILE.read_text())[0]
    bucket = FastAPI()
    bucket.add_middleware(
        CORSMiddleware,
        allow_origins=rule["origin"],
        allow_methods=rule["method"],
        allow_headers=rule["responseHeader"],
    )

    @bucket.put("/{object_name:path}")
    async def put(object_name: str, request: Request) -> Response:
        store.objects[object_name] = await request.body()
        return Response(status_code=200)

    return bucket


def main() -> None:
    store = LocalObjectStore()
    app.dependency_overrides[get_object_store] = lambda: store
    bucket = uvicorn.Server(
        uvicorn.Config(bucket_app(store), port=BUCKET_PORT, log_level="warning")
    )
    threading.Thread(target=bucket.run, daemon=True).start()
    uvicorn.run(app, port=8000, log_level="warning")


if __name__ == "__main__":
    main()
