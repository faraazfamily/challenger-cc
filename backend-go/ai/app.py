"""The AI helper of The Challengers: a small server that only the Go API next door can reach
(127.0.0.1). The Go side (internal/server/ai.go) starts it, limits how often people may ask, and
passes their questions on.

POST /ask {app, lang, question, tables, facts, previous} -> {answer, title, widgets, mode, understood}
"""
import json
import logging
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import basic
import brain
import club
from spec import LANGS, MAX_ANSWER, MAX_FACT, MAX_FACTS, MAX_QUESTION, clean_tables, clean_widgets, clip

MAX_BODY = 400_000


def handle(body):
    question = clip(body.get("question"), MAX_QUESTION)
    if not question:
        raise ValueError("question")
    lang = body.get("lang") if body.get("lang") in LANGS else "en"
    web = body.get("app") == "web"
    if web:
        tables, facts = club.tables(), ["These are the records of The Challengers cricket club."]
    else:
        tables = clean_tables(body.get("tables") or {})
        raw = body.get("facts")
        facts = [clip(f, MAX_FACT) for f in raw[:MAX_FACTS]] if isinstance(raw, list) else []
    previous = None
    before = body.get("previous")
    if isinstance(before, dict) and before.get("question"):
        previous = {"question": clip(before["question"], MAX_QUESTION), "answer": clip(before.get("answer"), MAX_ANSWER // 4),
                    "widgets": clean_widgets(before.get("widgets"), tables)}
    out = brain.ask(question, tables, facts, lang, previous) or basic.answer(question, tables)
    if web:  # the website has no tables of its own: send the ones the widgets use
        used = {w["table"] for w in out["widgets"]}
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
        self.reply(200, {"smart": brain.ready()})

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
    if brain.ready():
        threading.Thread(target=brain.client, daemon=True).start()
    port = int(os.environ.get("AI_PORT") or 5055)
    logging.info("ai: listening on %d (%s)", port, brain.MODEL if brain.ready() else "built-in engine only, no key set")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
