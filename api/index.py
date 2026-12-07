import os
import sys
from flask import request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import app

@app.before_request
def _restore_rewritten_path():
    real_path = request.args.get("path")
    if real_path:
        request.environ["PATH_INFO"] = real_path
        # Re-bind Flask's URL adapter to the restored path
        adapter = app.url_map.bind_to_environ(request.environ)
        request.url_rule, request.view_args = adapter.match(return_rule=True)