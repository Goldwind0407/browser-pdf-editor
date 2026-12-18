"""
Builds public/ocr/paddle/korean_PP-OCRv5_mobile_rec.onnx.gz from the official PaddleOCR Korean
recognition model (PaddlePaddle/korean_PP-OCRv5_mobile_rec on Hugging Face, Apache-2.0).

Run only when changing the model. The output is under version control, so builds do not need it.

  python -m venv .p2o
  .p2o/Scripts/python -m pip install paddlepaddle==3.1.1 paddle2onnx==2.1.0 onnx==1.17.0 onnxruntime pyyaml pillow
  .p2o/Scripts/python scripts/convert_korean_rec.py

Steps:
  1. Download the official files at a fixed revision and check their SHA-256.
  2. Convert with paddle2onnx (opset 11).
  3. Store the dictionary in the ONNX metadata (key "character", one entry per line), the format
     src/core/paddle-ocr.ts reads.
  4. Check the ONNX output against Paddle's own inference on rendered Korean lines (must decode
     identically, max logit difference < 1e-3).
  5. gzip -9 into public/ocr/paddle (Cloudflare's single-file limit is 25 MiB).

paddle2onnx 2.1.0 does not load with paddlepaddle 3.3 on Windows (DLL error) and needs at least
3.0.0.dev20250426, so paddlepaddle is pinned to 3.1.1.
"""
import gzip, hashlib, os, sys, tempfile, urllib.request

REPO = "https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec/resolve/c02ecaf1f22bfd1c618cce154fd19185b47e663a/"
FILES = {
    "inference.json": "562404e3c590c50c93778d5f0a94df21b47b5ab8f3ea6d47c7f8a7930c3bc844",
    "inference.pdiparams": "cac3e5f12cf04aaa77f6a5bc704e4e736ef2908476551891d84b41b4e9090462",
    "inference.yml": "f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998",
}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "ocr", "paddle", "korean_PP-OCRv5_mobile_rec.onnx.gz")
FONT = os.path.join(ROOT, "public", "fonts", "NotoSansKR-Regular.ttf")


def main():
    import numpy as np, onnx, onnxruntime as ort, paddle, yaml
    from PIL import Image, ImageDraw, ImageFont

    work = tempfile.mkdtemp()
    for name, sha in FILES.items():
        path = os.path.join(work, name)
        urllib.request.urlretrieve(REPO + name, path)
        got = hashlib.sha256(open(path, "rb").read()).hexdigest()
        if got != sha:
            sys.exit(f"{name}: SHA-256 mismatch ({got})")

    onnx_path = os.path.join(work, "rec.onnx")
    if os.system(f'paddle2onnx --model_dir "{work}" --model_filename inference.json --params_filename inference.pdiparams --save_file "{onnx_path}" --opset_version 11') != 0:
        sys.exit("paddle2onnx failed")

    chars = yaml.safe_load(open(os.path.join(work, "inference.yml"), encoding="utf-8"))["PostProcess"]["character_dict"]
    model = onnx.load(onnx_path)
    del model.metadata_props[:]
    prop = model.metadata_props.add()
    prop.key, prop.value = "character", "\n".join(chars)
    final = os.path.join(work, "rec-dict.onnx")
    onnx.save(model, final)

    font = ImageFont.truetype(FONT, 36)
    def tensor(text):
        im = Image.new("RGB", (int(font.getlength(text)) + 20, 48), "white")
        ImageDraw.Draw(im).text((10, 2), text, font=font, fill="black")
        a = (np.asarray(im).astype("float32")[:, :, ::-1] / 255 - 0.5) / 0.5
        return a.transpose(2, 0, 1)[None]
    def decode(logits):
        out, prev = [], -1
        for i in logits.argmax(-1)[0]:
            if i != prev and i != 0:
                out.append(chars[i - 1] if i - 1 < len(chars) else " ")
            prev = i
        return "".join(out)
    cfg = paddle.inference.Config(os.path.join(work, "inference.json"), os.path.join(work, "inference.pdiparams"))
    cfg.disable_gpu()
    pred = paddle.inference.create_predictor(cfg)
    sess = ort.InferenceSession(final)
    for text in ["행복마트 강남점", "서울특별시 강남구 테헤란로 123", "아메리카노 2잔 9,000", "감사합니다 또 방문해 주세요"]:
        x = tensor(text)
        h = pred.get_input_handle(pred.get_input_names()[0]); h.reshape(x.shape); h.copy_from_cpu(x); pred.run()
        ref = pred.get_output_handle(pred.get_output_names()[0]).copy_to_cpu()
        got = sess.run(None, {sess.get_inputs()[0].name: x})[0]
        diff = float(np.abs(got - ref).max())
        if decode(got) != decode(ref) or diff > 1e-3:
            sys.exit(f"ONNX output differs from Paddle on {text!r}: {decode(got)!r} vs {decode(ref)!r}, max diff {diff}")

    raw = open(final, "rb").read()
    gz = gzip.compress(raw, 9)
    if len(gz) > 25 * 1048576:
        sys.exit("still over 25 MiB after gzip")
    open(OUT, "wb").write(gz)
    print(f"{os.path.basename(OUT)}: {len(raw) / 1048576:.1f} MB -> {len(gz) / 1048576:.1f} MB")


if __name__ == "__main__":
    main()
