import io
import os
import ssl
import time
import secrets
from pathlib import Path
import smtplib
from email.message import EmailMessage
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv

load_dotenv(dotenv_path=Path(__file__).resolve().parent / ".env", override=True)

app = Flask(__name__)
CORS(app)

SMTP_SENDER = os.environ.get("SMTP_SENDER", "").strip()
SMTP_APP_PASSWORD = os.environ.get("SMTP_APP_PASSWORD", "").replace(" ", "").strip()

LABEL_TO_SELECT = {
    "electronics": "electronics",
    "laptop": "electronics",
    "phone": "electronics",
    "charger": "electronics",
    "calculator": "electronics",
    "fan": "electronics",
    "bag": "wallets-bags",
    "backpack": "wallets-bags",
    "wallet": "wallets-bags",
    "purse": "wallets-bags",
    "umbrella": "wallets-bags",
    "id": "ids-keys",
    "ids-keys": "ids-keys",
    "key": "ids-keys",
    "keys": "ids-keys",
    "keychain": "ids-keys",
    "keyring": "ids-keys",
    "padlock": "ids-keys",
    "lanyard": "ids-keys",
    "book": "books",
    "textbook": "books",
    "notebook": "books",
    "folder": "books",
    "jacket": "clothing",
    "hoodie": "clothing",
    "shirt": "clothing",
    "uniform": "clothing",
    "cap": "clothing",
    "hat": "clothing",
    "shoes": "clothing",
    "glasses": "clothing",
    "sunglasses": "clothing",
    "shades": "clothing",
    "bottle": "personal-gear",
    "tumbler": "personal-gear",
    "personal-gear": "personal-gear",
    "aquaflask": "personal-gear",
    "hydroflask": "personal-gear",
    "flask": "personal-gear",
    "thermos": "personal-gear",
    "mug": "personal-gear",

}

# In-memory OTP store: { "student@csucc.edu.ph": { "code": "482910", "expires": 1700000000 } }
otp_store = {}
OTP_TTL_SECONDS = 300  # 5 minutes

# Lazy-loaded Text ML Engine
ml_engine = None
ml_load_error = None


def get_ml_engine():
    global ml_engine, ml_load_error
    if ml_engine is None:
        try:
            from ml_engine import CampusMLEngine
            ml_engine = CampusMLEngine()
            ml_load_error = None
        except Exception as exc:
            ml_load_error = str(exc)
            return None
    return ml_engine


def map_label_to_category(raw_label: str) -> str | None:
    cleaned = (raw_label or "").strip().lower()
    if not cleaned:
        return None
    if cleaned in LABEL_TO_SELECT:
        return LABEL_TO_SELECT[cleaned]
    for key, select_val in LABEL_TO_SELECT.items():
        if key in cleaned or cleaned in key:
            return select_val
    return None


def send_otp_email(recipient_email: str, code: str) -> None:
    if not SMTP_SENDER or not SMTP_APP_PASSWORD:
        raise RuntimeError("SMTP_SENDER or SMTP_APP_PASSWORD is missing in .env")

    msg = EmailMessage()
    msg["Subject"] = f"{code} is your Campus Finder verification code"
    msg["From"] = f"Campus Finder CSUCC <{SMTP_SENDER}>"
    msg["To"] = recipient_email
    msg.set_content(
        f"Hello,\n\n"
        f"Your 6-digit Campus Finder verification PIN is: {code}\n"
        f"This code expires in 5 minutes.\n\n"
        f"— Campus Finder ML System"
    )

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20, context=context) as smtp:
        smtp.login(SMTP_SENDER, SMTP_APP_PASSWORD)
        smtp.send_message(msg)


@app.route("/api/auth/send-otp", methods=["POST"])
def request_otp():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()

    if not email.endswith("@csucc.edu.ph"):
        return jsonify({"error": "Access Denied: Only @csucc.edu.ph emails are permitted."}), 403

    code = f"{secrets.randbelow(900000) + 100000}"
    otp_store[email] = {
        "code": code,
        "expires": time.time() + OTP_TTL_SECONDS
    }

    try:
        send_otp_email(email, code)
        return jsonify({"message": f"Verification code sent to {email}"}), 200
    except Exception as exc:
        print(f"[SMTP ERROR] {exc}")
        return jsonify({"error": f"Failed to send email: {str(exc)}"}), 500


@app.route("/api/auth/verify-otp", methods=["POST"])
def verify_otp():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    submitted_code = (data.get("code") or "").strip()
    student_id = (data.get("studentId") or "").strip()

    record = otp_store.get(email)
    if not record:
        return jsonify({"error": "No active verification request found. Please request a new code."}), 400

    if time.time() > record["expires"]:
        otp_store.pop(email, None)
        return jsonify({"error": "Verification code expired. Please request a new PIN."}), 400

    if not secrets.compare_digest(record["code"], submitted_code):
        return jsonify({"error": "Incorrect 6-digit PIN. Please check your inbox."}), 401

    otp_store.pop(email, None)
    display_name = " ".join(part.capitalize() for part in email.split("@")[0].split("."))

    return jsonify({
        "user": {
            "email": email,
            "studentId": student_id,
            "name": display_name,
            "role": "student",
            "verifiedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        }
    }), 200


@app.route("/api/auth/google-sso", methods=["POST"])
def google_sso():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    name = (data.get("name") or "").strip()

    if not email.endswith("@csucc.edu.ph"):
        return jsonify({
            "error": f"Access Denied: '{email}' is not a valid @csucc.edu.ph institutional address. Personal Gmail accounts are blocked."
        }), 403

    display_name = name if name else " ".join(part.capitalize() for part in email.split("@")[0].split("."))

    return jsonify({
        "user": {
            "email": email,
            "studentId": email.split("@")[0].upper(),
            "name": display_name,
            "role": "student",
            "verifiedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        }
    }), 200


@app.route("/api/ml/classify", methods=["POST"])
def ml_classify():
    data = request.get_json(silent=True) or {}
    title = data.get("title", "")
    description = data.get("description", "")
    location = data.get("location", "")
    engine = get_ml_engine()
    if engine is None:
        cat = map_label_to_category(f"{title} {description}") or "electronics"
        return jsonify({"category": cat, "confidence": 0.5, "fallback": True}), 200
    result = engine.classify_item(title=title, description=description, location=location)
    return jsonify(result), 200


@app.route("/api/ml/match", methods=["POST"])
def ml_match():
    data = request.get_json(silent=True) or {}
    title = data.get("title", "")
    description = data.get("description", "")
    location = data.get("location", "")
    top_k = int(data.get("top_k", 4))
    min_score = float(data.get("min_score", 0.15))
    engine = get_ml_engine()
    if engine is None:
        return jsonify({"matches": [], "fallback": True}), 200
    matches = engine.find_similar_items(
        title=title,
        description=description,
        location=location,
        top_k=top_k,
        min_score=min_score,
    )
    return jsonify({"matches": matches}), 200

_img_clf_bundle = None
_mobilenet_backbone = None
_mobilenet_device = None
_mobilenet_transform = None


def _classify_with_joblib(pil_img):
    global _img_clf_bundle, _mobilenet_backbone, _mobilenet_device, _mobilenet_transform
    import joblib, numpy as np, torch
    from PIL import ImageOps
    from torchvision import transforms
    from torchvision.models import MobileNet_V2_Weights, mobilenet_v2

    model_path = Path(__file__).resolve().parent / "image_model.joblib"
    if not model_path.exists():
        raise FileNotFoundError(f"Trained model not found at {model_path}. Run train_image_ml.py first.")

    if _img_clf_bundle is None:
        _img_clf_bundle = joblib.load(model_path)
        _mobilenet_device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        backbone = mobilenet_v2(weights=MobileNet_V2_Weights.DEFAULT)
        backbone.classifier = torch.nn.Identity()
        backbone.to(_mobilenet_device).eval()
        _mobilenet_backbone = backbone
        _mobilenet_transform = transforms.Compose([
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])

    clean_img = ImageOps.exif_transpose(pil_img).convert("RGB")
    views = [clean_img, ImageOps.mirror(clean_img)]
    embs = []
    with torch.no_grad():
        for v in views:
            t = _mobilenet_transform(v).unsqueeze(0).to(_mobilenet_device)
            e = _mobilenet_backbone(t).squeeze(0).cpu().numpy().astype(np.float32)
            embs.append(e / (np.linalg.norm(e) + 1e-8))

    clf = _img_clf_bundle["model"]
    classes = _img_clf_bundle["classes"]
    probs = clf.predict_proba(np.vstack(embs)).mean(axis=0)
    ranked_idx = np.argsort(probs)[::-1]

    best_raw = str(classes[ranked_idx[0]])
    mapped = map_label_to_category(best_raw) or best_raw
    best_conf = float(sum(
        probs[i] for i, c in enumerate(classes)
        if (map_label_to_category(str(c)) or str(c)) == mapped
    ))
    top_preds = [
        {
            "label": str(classes[i]).title(),
            "category": map_label_to_category(str(classes[i])) or str(classes[i]),
            "confidence": round(float(probs[i]), 4),
        }
        for i in ranked_idx[:3]
    ]
    return mapped, best_raw.title(), best_conf, top_preds


@app.route("/api/ml/classify-image", methods=["POST"])
def classify_image():
    if "image" not in request.files:
        return jsonify({"error": "No image uploaded under field 'image'."}), 400

    file = request.files["image"]
    if not file.filename:
        return jsonify({"error": "Empty filename."}), 400

    try:
        from PIL import Image
        pil_img = Image.open(io.BytesIO(file.read()))
        mapped, best_label, best_conf, top_predictions = _classify_with_joblib(pil_img)

        return jsonify({
            "category": mapped,
            "detected_label": best_label,
            "confidence": round(best_conf, 4),
            "top_predictions": top_predictions,
            "low_confidence": best_conf < 0.35,
            "fallback": False,
        }), 200
    
    except Exception as exc:
        print(f"[classify_image Error]: {exc}")
        return jsonify({
            "error": "Image classification failed.",
            "category": None,
            "detected_label": None,
            "confidence": 0.0,
            "fallback": True,
            "detail": str(exc)
        }), 500



@app.route("/api/index.py", methods=["GET", "POST", "OPTIONS"])
@app.route("/api/index", methods=["GET", "POST", "OPTIONS"])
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

@app.errorhandler(404)
def handle_vercel_404(e):
    target = request.args.get("path") or request.path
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
    return jsonify({
        "error": "Flask 404",
        "path": request.path,
        "query": dict(request.args)
    }), 404

if __name__ == "__main__":
    print("Starting Campus Finder Flask Auth & ML Server on http://127.0.0.1:5000")
    app.run(host="127.0.0.1", port=5000, debug=True)