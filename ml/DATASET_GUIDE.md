# RoadGuard-AI Custom 24-Class GPU Training Guide

This guide explains how to train **your own custom `.pt` and `.onnx` object-detection weights** for all 24 RoadGuard-AI violation classes on a **free Google Colab T4 GPU** (or Kaggle / local CUDA GPU) and pair them with the live web app.

> **Why not train inside Render?** Free-tier web containers have 512 MB RAM and no GPU. Real detector training needs a CUDA GPU (`T4` / `L4` / `A100`).

---

## 1. All 24 Classes

### Core 14 Violations
`0: no_helmet`, `1: triple_riding`, `2: no_seatbelt`, `3: wrong_lane`, `4: signal_jump`, `5: wrong_side_driving`, `6: overspeeding`, `7: phone_while_driving`, `8: reckless_driving`, `9: illegal_parking`, `10: zebra_crossing_stop`, `11: tinted_glass`, `12: no_number_plate`, `13: overloaded_vehicle`

### Rare / Research-Grade 10 Violations
`14: modified_silencer_exhaust`, `15: high_beam_glare`, `16: tailgating`, `17: footpath_riding`, `18: one_way_entry`, `19: illegal_u_turn`, `20: emergency_lane_blocking`, `21: uncovered_hazardous_load`, `22: child_front_seat_lap`, `23: sunroof_standing`

---

## 2. Recommended Public Datasets & Data Sourcing

Combine public Indian-road datasets with targeted annotations for the rare classes (aim for **150–400 labeled instances per rare class** minimum):

1. **IDD (India Driving Dataset)** — base Indian motorcycles, autos, buses, trucks, lanes, and unstructured traffic.
2. **Helmet & Triple-Riding Datasets (Roboflow Universe / Kaggle)** — search `indian helmet triple riding yolo` and remap class IDs to `0` (`no_helmet`) and `1` (`triple_riding`).
3. **Indian ANPR Plates Dataset** — license plate localization & OCR crops for `no_number_plate` (`12`) and plate verification.
4. **Rare Violation Hard-Negative Collection** — collect short dashcam/CCTV frames (night high-beam glare, open sand trucks, footpath scooters, sunroof standing, child on lap, modified exhaust pipes, ambulance lane blocking) and label them in **Label Studio** or **CVAT** using YOLO format (`class cx cy w h`, normalized `0–1`).

Tip for **imbalanced rare classes**: duplicate/oversample images containing classes `14–23` **2–3×** in your training split and keep `copy_paste: 0.2` and `mixup: 0.15` enabled (already configured in `ml/train_roadguard_ensemble.py`).

---

## 3. Dataset Folder Structure

```text
datasets/roadguard24/
  images/
    train/
    val/
    test/
  labels/
    train/
    val/
    test/
```

Generate the matching `ml/data.yaml`:

```bash
python ml/train_roadguard_ensemble.py --init-yaml-only
```

---

## 4. Train a True Dual-Architecture Ensemble on Google Colab (Free T4 GPU)

Open a Colab notebook with **Runtime → Change runtime type → T4 GPU**, clone your repo, and run:

```bash
pip install -U ultralytics onnx onnxruntime

# Model A: YOLOv8m (fast CNN anchor-free detector, great on small riders & plates)
python ml/train_roadguard_ensemble.py \
  --data ml/data.yaml \
  --arch yolov8m \
  --epochs 80 \
  --imgsz 960 \
  --batch 16 \
  --export-onnx

# Model B: RT-DETR-L (transformer detector, stronger global context for
# lane/sign violations like one_way_entry, footpath_riding, emergency_lane_blocking)
python ml/train_roadguard_ensemble.py \
  --data ml/data.yaml \
  --arch rtdetr-l \
  --epochs 60 \
  --imgsz 640 \
  --batch 8 \
  --export-onnx
```

Each run writes:
- `runs/roadguard/roadguard_<arch>/weights/best.pt`
- `runs/roadguard/roadguard_<arch>/weights/best.onnx`
- `runs/roadguard/roadguard_<arch>/roadguard_metrics.json` (real `mAP@50`, `mAP@50-95`, precision, recall)

---

## 5. Combining Both Models with Weighted Boxes Fusion (WBF)

Because YOLOv8 (CNN) and RT-DETR (Vision Transformer) fail on different edge cases, fusing their bounding boxes with **Weighted Boxes Fusion (`ensemble-boxes`)** consistently reduces false positives compared to either detector alone:

```python
from ensemble_boxes import weighted_boxes_fusion
# Pass normalized [x1, y1, x2, y2] predictions from yolov8m + rtdetr-l
boxes, scores, labels = weighted_boxes_fusion(
    [yolo_boxes, rtdetr_boxes],
    [yolo_scores, rtdetr_scores],
    [yolo_labels, rtdetr_labels],
    weights=[1.0, 1.15],
    iou_thr=0.55,
    skip_box_thr=0.35,
)
```

---

## 6. Deploying Custom Weights Behind RoadGuard-AI

1. Host a small FastAPI + `onnxruntime` service on Hugging Face Spaces, Modal, or a GPU VM loading `best.onnx`.
2. Return detections in the same normalized `box_2d: [ymin, xmin, ymax, xmax]` (0–1000) format expected by `POST /api/scan-media` in `server.ts`.
3. Fuse those custom detector boxes into Stage 1 before RoadGuard-AI's existing **class-aware IoU NMS** and **Stage 2 magistrate verifier** run.

The active web app pipeline can be inspected anytime at `GET /api/pipeline`.
