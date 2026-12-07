import os
import sys
from urllib.parse import parse_qs

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import app as flask_app

def app(environ, start_response):
    qs = parse_qs(environ.get("QUERY_STRING", ""))
    if "path" in qs and qs["path"]:
        environ["PATH_INFO"] = qs["path"][0]
    return flask_app(environ, start_response)