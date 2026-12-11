
from pathlib import Path
from PIL import Image, ImageOps

BASE_DIR = Path(__file__).resolve().parent
SOURCE_DIR = BASE_DIR / "wallet_dataset_temp" / "train"
OUTPUT_DIR = BASE_DIR / "image_dataset" / "wallet"

IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"]

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

created = 0
skipped = 0

for label_file in sorted((SOURCE_DIR / "labels").glob("*.txt")):
    image_path = next(
        (
            SOURCE_DIR / "images" / (label_file.stem + ext)
            for ext in IMAGE_EXTENSIONS
            if (SOURCE_DIR / "images" / (label_file.stem + ext)).exists()
        ),
        None
    )

    if image_path is None:
        print("Missing image:", label_file.name)
        skipped += 1
        continue

    try:
        with Image.open(image_path) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            width, height = image.size

            lines = label_file.read_text(encoding="utf-8").splitlines()

            for index, line in enumerate(lines):
                values = line.strip().split()

                if len(values) < 7:
                    skipped += 1
                    continue

                class_id = int(float(values[0]))

                if class_id != 0:
                    continue

                coords = [float(v) for v in values[1:]]

                if len(coords) % 2 != 0:
                    skipped += 1
                    continue

                points = list(zip(coords[0::2], coords[1::2]))

                if len(points) < 3:
                    skipped += 1
                    continue

                xs = [p[0] for p in points]
                ys = [p[1] for p in points]

                left = min(xs) * width
                right = max(xs) * width
                top = min(ys) * height
                bottom = max(ys) * height

                pad_x = (right - left) * 0.10
                pad_y = (bottom - top) * 0.10

                box = (
                    max(0, int(left - pad_x)),
                    max(0, int(top - pad_y)),
                    min(width, int(right + pad_x)),
                    min(height, int(bottom + pad_y))
                )

                if box[2] <= box[0] or box[3] <= box[1]:
                    skipped += 1
                    continue

                cropped = image.crop(box)

                output_name = f"roboflow_{image_path.stem}_{index}.jpg"
                output_path = OUTPUT_DIR / output_name

                if output_path.exists():
                    skipped += 1
                    continue

                cropped.save(output_path, "JPEG", quality=95)
                created += 1

    except Exception as exc:
        print("Error:", label_file.name, exc)
        skipped += 1

print("\nWALLET CONVERSION COMPLETE")
print("New crops created:", created)
print("Skipped:", skipped)
print("Output folder:", OUTPUT_DIR)
