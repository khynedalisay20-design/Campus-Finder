import io
import os
import time
import secrets
from pathlib import Path
import smtplib
from email.message import EmailMessage
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

# Configure via environment variables
SMTP_SENDER = os.environ.get("SMTP_SENDER", "khynejayhyle.dalisay@csucc.edu.ph")
SMTP_APP_PASSWORD = os.environ.get("SMTP_APP_PASSWORD", "")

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
    "key": "ids-keys",
    "keys": "ids-keys",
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
    msg = EmailMessage()
    msg["Subject"] = f"{code} is your Campus Finder verification code"
    msg["From"] = f"Campus Finder CSUCC <{SMTP_SENDER}>"
    msg["To"] = recipient_email
    msg.set_content(
        f"Hello,\n\n"
        f"Your 6-digit Campus Finder verification PIN is: {code}\n"
        f"This code expires in 5 minutes.\n\n"
        f"If you did not request this login, you can safely ignore this email.\n"
        f"— Campus Finder ML System"
    )

    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as smtp:
        smtp.login(SMTP_SENDER, SMTP_APP_PASSWORD.replace(" ", ""))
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
        return None

    if _img_clf_bundle is None:
        _img_clf_bundle = joblib.load(model_path)
        _mobilenet_device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        backbone = mobilenet_v2(weights=MobileNet_V2_Weights.DEFAULT)
        backbone.classifier = torch.nn.Identity()
        backbone.to(_mobilenet_device).eval()
        _mobilenet_backbone = backbone
        _mobilenet_transform = transforms.Compose([
            transforms.Resize((232, 232)),
            transforms.CenterCrop(224),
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
    best_conf = float(probs[ranked_idx[0]])
    mapped = map_label_to_category(best_raw) or best_raw
    top_preds = [
        {
            "label": str(classes[i]).title(),
            "category": map_label_to_category(str(classes[i])) or str(classes[i]),
            "confidence": round(float(probs[i]), 4),
        }
        for i in ranked_idx[:3]
    ]
    return mapped, best_raw.title(), best_conf, top_preds


# Lazy-loaded CLIP Vision-Language model
_clip_device = None
_clip_model = None
_clip_processor = None


def _get_clip():
    global _clip_device, _clip_model, _clip_processor
    if _clip_model is None:
        import torch
        from transformers import CLIPProcessor, CLIPModel

        _clip_device = "cuda" if torch.cuda.is_available() else "cpu"
        _clip_model_id = "openai/clip-vit-base-patch32"
        print(f"Loading CLIP model ({_clip_model_id}) on {_clip_device}...")
        _clip_model = CLIPModel.from_pretrained(_clip_model_id).to(_clip_device)
        _clip_processor = CLIPProcessor.from_pretrained(_clip_model_id)
        _clip_model.eval()
    return _clip_device, _clip_model, _clip_processor


CLIP_PROMPTS = [
    # Electronics
    ("a close-up photo of a smartphone, mobile phone, iPhone, or Android device", "electronics", "Smartphone"),
    ("a close-up photo of a laptop, tablet, scientific calculator, charger, powerbank, earphones, or portable mini fan", "electronics", "Electronics"),
    # Wallets & Bags (separated so small wallets aren't drowned out by backpacks)
    ("a close-up photo of a leather wallet, bifold wallet, cardholder wallet, coin purse, or clutch", "wallets-bags", "Wallet / Purse"),
    ("a close-up photo of a backpack, school bag, sling bag, tote bag, handbag, or umbrella", "wallets-bags", "Bag / Backpack"),
    # IDs & Keys
    ("a close-up photo of a student ID card, school ID badge, lanyard strap, or metal keys on a keychain", "ids-keys", "ID / Keys"),
    # Books & Materials
    ("a close-up photo of a printed book, textbook, spiral notebook, binder, or paper folder", "books", "Book / Notebook"),
    # Clothing & Wearables
    ("a close-up photo of sunglasses, shades, eyeglasses, a jacket, hoodie, shirt, cap, hat, or shoes", "clothing", "Sunglasses / Clothing"),
    # Personal Gear
    ("a close-up photo of a reusable water bottle, insulated tumbler, hydroflask, thermos, or mug", "personal-gear", "Water Bottle / Tumbler"),
]


def _classify_with_clip(pil_img) -> tuple[str, str, float, list[dict]]:
    import torch
    from PIL import ImageOps

    device, model, processor = _get_clip()
    clean_img = ImageOps.exif_transpose(pil_img).convert("RGB")
    views = [clean_img, ImageOps.mirror(clean_img)]
    texts = [p[0] for p in CLIP_PROMPTS]

    with torch.no_grad():
        inputs = processor(text=texts, images=views, return_tensors="pt", padding=True).to(device)
        outputs = model(**inputs)
        probs = outputs.logits_per_image.softmax(dim=1).mean(dim=0).cpu().numpy()

    cat_scores: dict[str, float] = {}
    cat_best_label: dict[str, tuple[float, str]] = {}
    for idx, (_, cat, label) in enumerate(CLIP_PROMPTS):
        score = float(probs[idx])
        cat_scores[cat] = cat_scores.get(cat, 0.0) + score
        if cat not in cat_best_label or score > cat_best_label[cat][0]:
            cat_best_label[cat] = (score, label)

    ranked_cats = sorted(cat_scores.items(), key=lambda x: x[1], reverse=True)
    best_cat, best_conf = ranked_cats[0]
    best_label = cat_best_label[best_cat][1]

    top_preds = [
        {
            "label": cat_best_label[cat][1],
            "category": cat,
            "confidence": round(conf, 4),
        }
        for cat, conf in ranked_cats[:3]
    ]
    return best_cat, best_label, best_conf, top_preds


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
        result = _classify_with_joblib(pil_img)
        if result and result[2] >= 0.32:
            mapped, best_label, best_conf, top_predictions = result
        else:
            result = _classify_with_joblib(pil_img)
        if result and result[2] >= 0.32:
            mapped, best_label, best_conf, top_predictions = result
        else:
            mapped, best_label, best_conf, top_predictions = _classify_with_clip(pil_img)

        return jsonify({
            "category": mapped,
            "detected_label": best_label,
            "confidence": round(best_conf, 4),
            "top_predictions": top_predictions,
            "low_confidence": best_conf < 0.30,
            "fallback": False,
        }), 200
    except Exception as exc:
        print(f"[classify_image Error]: {exc}")
        return jsonify({
            "category": None,
            "detected_label": None,
            "confidence": 0.0,
            "fallback": True,
            "detail": str(exc)
        }), 200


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