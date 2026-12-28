"""The AI helper of The Challengers: a small server that only the Go API next door can reach
(127.0.0.1). The Go side (internal/server/ai.go) starts it, limits how often people may ask, and
passes their questions on. The AI is our own (nlu.py, write.py, boards.py): no key, no cost, and
nothing is sent to any other company.

POST /ask {app, lang, question, tables, info, previous} -> {answer, title, widgets, mode, understood}
"""
import json
import logging
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import club
import mind
from spec import LANGS, MAX_QUESTION, clean_info, clean_tables, clip

MAX_BODY = 400_000


def handle(body):
    question = clip(body.get("question"), MAX_QUESTION)
    if not question:
        raise ValueError("question")
    lang = body.get("lang") if body.get("lang") in LANGS else "en"
    before = body.get("previous")
    before = clip(before.get("question"), MAX_QUESTION) if isinstance(before, dict) else ""
    if body.get("app") != "web":
        return mind.answer(question, clean_tables(body.get("tables") or {}), clean_info(body.get("info")), lang, before)
    tables = club.tables()
    out = mind.answer(question, tables, None, lang, before, club.last_match(tables))
    used = {w["table"] for w in out["widgets"]}  # the website has no tables of its own: send the ones the widgets use
    out["tables"] = {k: v for k, v in tables.items() if k in used}
    return out


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data):
        raw = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self.reply(200, {"status": "ok"})

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if self.path != "/ask" or not 0 < size <= MAX_BODY:
                raise ValueError("request")
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError("body")
            self.reply(200, handle(body))
        except (ValueError, KeyError, TypeError):
            self.reply(400, {"error": "bad request"})
        except Exception:
            logging.exception("ai: request failed")
            self.reply(500, {"error": "failed"})

    def log_message(self, *args):  # questions are not logged
        pass


def stop_with_parent():
    """The Go server holds our stdin open; when it goes away, so do we."""
    sys.stdin.buffer.read()
    os._exit(0)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if os.environ.get("AI_CHILD"):
        threading.Thread(target=stop_with_parent, daemon=True).start()
    port = int(os.environ.get("AI_PORT") or 5055)
    logging.info("ai: listening on %d", port)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
