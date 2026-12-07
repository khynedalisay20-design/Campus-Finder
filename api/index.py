import os
import sys
from urllib.parse import unquote

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import app as flask_app

def app(environ, start_response):
    raw_uri = environ.get("REQUEST_URI") or environ.get("HTTP_X_VERCEL_FORWARDED_URL")
    if raw_uri and "/api/" in raw_uri:
        path = unquote(raw_uri.split("?", 1)[0])
        if path.startswith("http"):
            path = "/" + path.split("/", 3)[-1]
        environ["PATH_INFO"] = path
    return flask_app(environ, start_response)