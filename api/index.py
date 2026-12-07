import os
import sys
from flask import request, jsonify

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import app, request_otp, verify_otp, google_sso, ml_classify, ml_match, classify_image

@app.route("/api/index.py", methods=["GET", "POST", "OPTIONS"])
def vercel_router():
    target = request.args.get("path", "")
    routes = {
        "/api/auth/send-otp": request_otp,
        "/api/auth/verify-otp": verify_otp,
        "/api/auth/google-sso": google_sso,
        "/api/ml/classify": ml_classify,
        "/api/ml/match": ml_match,
        "/api/ml/classify-image": classify_image,
    }
    handler = routes.get(target)
    if handler:
        return handler()
    return jsonify({"error": f"Unknown API route: {target}"}), 404