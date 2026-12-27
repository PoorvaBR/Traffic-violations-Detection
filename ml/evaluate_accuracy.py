#!/usr/bin/env python3
"""
RoadGuard-AI Ground-Truth Accuracy Benchmark Script
---------------------------------------------------
Evaluates /api/scan-media across 'fast', 'verified', and 'strict' modes using
your own labeled ground-truth JSON file and reports REAL Precision, Recall,
F1-score, IoU-matched plate OCR exact-match %, and false-positive counts.

Usage:
  python3 ml/evaluate_accuracy.py --labels ml/ground_truth.json --api http://127.0.0.1:3000

Expected ground_truth.json format:
[
  {
    "image": "path/to/frame.jpg",
    "mimeType": "image/jpeg",
    "expected": [
      {
        "violationType": "Triple Riding",
        "plate": "DL13 AE 0190",
        "box": { "top": 52.0, "left": 22.0, "width": 13.0, "height": 36.0 }
      }
    ]
  }
]
"""

from __future__ import annotations

import argparse
import base64
import json
import urllib.request
from pathlib import Path


def iou(a: dict, b: dict) -> float:
    x1 = max(a["left"], b["left"])
    y1 = max(a["top"], b["top"])
    x2 = min(a["left"] + a["width"], b["left"] + b["width"])
    y2 = min(a["top"] + a["height"], b["top"] + b["height"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    if inter <= 0:
        return 0.0
    union = a["width"] * a["height"] + b["width"] * b["height"] - inter
    return inter / union if union > 0 else 0.0


def norm_plate(plate: str) -> str:
    return "".join(ch for ch in (plate or "").upper() if ch.isalnum())


def call_scan(api_base: str, image_path: Path, mime_type: str, mode: str) -> dict:
    raw = base64.b64encode(image_path.read_bytes()).decode("ascii")
    payload = {
        "imageBase64": f"data:{mime_type};base64,{raw}",
        "mimeType": mime_type,
        "cameraLabel": image_path.name,
        "ensembleMode": mode,
    }
    req = urllib.request.Request(
        f"{api_base.rstrip('/')}/api/scan-media",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        return json.loads(resp.read().decode("utf-8"))


def evaluate_mode(api_base: str, samples: list[dict], mode: str, iou_thr: float) -> dict:
    tp = fp = fn = 0
    plate_hits = plate_total = 0
    total_suppressed = 0

    for item in samples:
        img_path = Path(item["image"])
        mime_type = item.get("mimeType", "image/jpeg")
        expected = list(item.get("expected", []))
        res = call_scan(api_base, img_path, mime_type, mode)
        preds = list(res.get("detections", []))
        total_suppressed += int(res.get("suppressedCount", 0))

        matched_exp: set[int] = set()
        for pred in preds:
            best_idx = -1
            best_iou = 0.0
            for idx, exp in enumerate(expected):
                if idx in matched_exp:
                    continue
                if exp["violationType"] != pred.get("violationType"):
                    continue
                score = iou(pred["box"], exp["box"]) if "box" in exp else 1.0
                if score >= iou_thr and score > best_iou:
                    best_iou = score
                    best_idx = idx
            if best_idx >= 0:
                tp += 1
                matched_exp.add(best_idx)
                exp_plate = norm_plate(expected[best_idx].get("plate", ""))
                if exp_plate and exp_plate != "UNREADABLE":
                    plate_total += 1
                    if norm_plate(pred.get("plate", "")) == exp_plate:
                        plate_hits += 1
            else:
                fp += 1
        fn += len(expected) - len(matched_exp)

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    ocr_acc = (plate_hits / plate_total) if plate_total else None

    return {
        "mode": mode,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "suppressed_false_candidates": total_suppressed,
        "precision": round(precision * 100, 2),
        "recall": round(recall * 100, 2),
        "f1": round(f1 * 100, 2),
        "plate_exact_match_pct": round(ocr_acc * 100, 2) if ocr_acc is not None else None,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark RoadGuard-AI detection modes.")
    parser.add_argument("--labels", required=True, help="Path to ground_truth.json")
    parser.add_argument("--api", default="http://127.0.0.1:3000", help="Backend API base URL")
    parser.add_argument("--iou", type=float, default=0.45, help="IoU match threshold")
    parser.add_argument(
        "--modes",
        nargs="+",
        default=["fast", "verified", "strict"],
        choices=["fast", "verified", "strict"],
    )
    args = parser.parse_args()

    samples = json.loads(Path(args.labels).read_text(encoding="utf-8"))
    results = [evaluate_mode(args.api, samples, m, args.iou) for m in args.modes]
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
