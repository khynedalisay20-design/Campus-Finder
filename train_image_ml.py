from pathlib import Path
import random
import cv2
import joblib
import numpy as np
from PIL import Image, ImageOps, ImageEnhance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split
import torch
from torchvision import transforms
from torchvision.models import MobileNet_V2_Weights, mobilenet_v2

BASE_DIR = Path(__file__).resolve().parent
DATASET_DIR = BASE_DIR / "image_dataset"
MODEL_OUT = BASE_DIR / "image_model.joblib"
MAX_PER_CLASS = 3000
FRAMES_PER_VIDEO = 12
RANDOM_SEED = 42

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
VIDEO_EXTS = {".mp4", ".mov", ".avi", ".mkv"}

INFER_TRANSFORM = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])


def load_backbone():
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    weights = MobileNet_V2_Weights.DEFAULT
    model = mobilenet_v2(weights=weights)
    model.classifier = torch.nn.Identity()
    model.to(device)
    model.eval()
    return model, device


def prepare_pil(img: Image.Image) -> Image.Image:
    return ImageOps.exif_transpose(img).convert("RGB")


def generate_augmented_views(img: Image.Image) -> list[Image.Image]:
    base = prepare_pil(img)
    return [
        base,
        ImageOps.mirror(base),
        ImageEnhance.Brightness(base).enhance(1.12),
        ImageEnhance.Contrast(base).enhance(1.10),
    ]


def extract_video_frames(video_path: Path, num_frames: int = FRAMES_PER_VIDEO) -> list[Image.Image]:
    cap = cv2.VideoCapture(str(video_path))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    frames = []

    if total_frames > 0:
        indices = np.linspace(0, total_frames - 1, num=min(num_frames, total_frames), dtype=int)
        for idx in indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx))
            ok, frame = cap.read()
            if ok and frame is not None:
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                frames.append(Image.fromarray(rgb))
    cap.release()
    return frames


@torch.no_grad()
def extract_embedding(img: Image.Image, model, device) -> np.ndarray:
    tensor = INFER_TRANSFORM(prepare_pil(img)).unsqueeze(0).to(device)
    emb = model(tensor).squeeze(0).cpu().numpy().astype(np.float32)
    norm = np.linalg.norm(emb) + 1e-8
    return emb / norm


def load_pil_from_sample(sample: tuple[Path, int | None]) -> Image.Image:
    file_path, frame_idx = sample
    if frame_idx is None:
        with Image.open(file_path) as im:
            return prepare_pil(im)
    cap = cv2.VideoCapture(str(file_path))
    cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
    ok, frame = cap.read()
    cap.release()
    if not ok or frame is None:
        raise ValueError(f"Could not read frame {frame_idx} from {file_path.name}")
    return Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))


def main():
    if not DATASET_DIR.exists():
        raise FileNotFoundError(f"Create '{DATASET_DIR}' with category folders first.")

    rng = random.Random(RANDOM_SEED)
    backbone, device = load_backbone()

    # Each sample is ((file_path, frame_idx_or_None), label)
    samples: list[tuple[tuple[Path, int | None], str]] = []

    for class_dir in sorted(DATASET_DIR.iterdir()):
        if not class_dir.is_dir():
            continue
        label = class_dir.name.strip().lower()
        class_items: list[tuple[Path, int | None]] = []

        for p in class_dir.iterdir():
            ext = p.suffix.lower()
            if ext in IMAGE_EXTS:
                class_items.append((p, None))
            elif ext in VIDEO_EXTS:
                cap = cv2.VideoCapture(str(p))
                total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
                cap.release()
                if total > 0:
                    indices = np.linspace(0, total - 1, num=min(FRAMES_PER_VIDEO, total), dtype=int)
                    for idx in indices:
                        class_items.append((p, int(idx)))

        rng.shuffle(class_items)
        selected = class_items[:MAX_PER_CLASS]
        print(f"Loaded {len(selected)} image/video frames for class '{label}'")
        for item in selected:
            samples.append((item, label))

    if len(samples) < 8 or len({lbl for _, lbl in samples}) < 2:
        raise ValueError("Need images or .mp4 videos in at least 2 category folders inside 'image_dataset/'.")

    # Group split by source file so frames from the same .mp4 never leak across train/test
    unique_files = sorted({item[0] for item, _ in samples})
    file_to_label = {item[0]: lbl for item, lbl in samples}
    train_files, test_files = train_test_split(
        unique_files,
        test_size=0.2,
        random_state=RANDOM_SEED,
        stratify=[file_to_label[f] for f in unique_files],
    )
    train_file_set = set(train_files)

    train_samples = [s for s in samples if s[0][0] in train_file_set]
    test_samples = [s for s in samples if s[0][0] not in train_file_set]

    X_train, y_train = [], []
    for sample_item, label in train_samples:
        try:
            im = load_pil_from_sample(sample_item)
            for view in generate_augmented_views(im):
                X_train.append(extract_embedding(view, backbone, device))
                y_train.append(label)
        except Exception as exc:
            print(f"Skipping train {sample_item[0].name}: {exc}")

    X_test, y_test = [], []
    for sample_item, label in test_samples:
        try:
            im = load_pil_from_sample(sample_item)
            X_test.append(extract_embedding(im, backbone, device))
            y_test.append(label)
        except Exception as exc:
            print(f"Skipping test {sample_item[0].name}: {exc}")

    clf = LogisticRegression(
        C=2.5,
        max_iter=1000,
        class_weight="balanced",
        random_state=RANDOM_SEED,
    )
    clf.fit(np.vstack(X_train), np.array(y_train))

    preds = clf.predict(np.vstack(X_test))
    acc = accuracy_score(np.array(y_test), preds)
    print(f"\nMobileNetV2 Validation Accuracy: {acc * 100:.2f}%\n")
    print(classification_report(np.array(y_test), preds, zero_division=0))

    X_full, y_full = [], []
    for sample_item, label in samples:
        try:
            im = load_pil_from_sample(sample_item)
            for view in generate_augmented_views(im):
                X_full.append(extract_embedding(view, backbone, device))
                y_full.append(label)
        except Exception:
            pass

    clf.fit(np.vstack(X_full), np.array(y_full))

    joblib.dump(
        {
            "model": clf,
            "classes": list(clf.classes_),
            "backbone": "mobilenet_v2_default",
            "input_size": 232,
        },
        MODEL_OUT,
    )
    print(f"Saved MobileNetV2 image model to {MODEL_OUT} with classes: {list(clf.classes_)}")


if __name__ == "__main__":
    main()