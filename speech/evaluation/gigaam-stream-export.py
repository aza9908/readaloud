"""Export a GigaAM streaming model (v4_rnnt or multilingual_v2_rnnt) for the Bookser speech server.

Usage: python -I gigaam-stream-export.py MODEL OUT_DIR

Runs on a GitHub runner (the weights come from Sber's CDN, MD5-checked by the gigaam package). Writes:
  OUT_DIR/fp32/   the streaming frontend and step graphs (dynamic context: 160/320/640 ms in one graph),
                  the raw head's RNN-T predictor and joint, bookser.json (everything the Node runtime
                  needs: mel window and filterbank, vocabulary, language vectors, graph IO), SHA256SUMS
  OUT_DIR/int8/   the same with the step graph quantised to int8 (dynamic, MatMul weights only)
  OUT_DIR/reference.json  what GigaAM's own Python ONNX streaming runner writes for a public test clip at
                  each context and precision, the first second of log-mel features, and CPU time per chunk
                  with one thread (the Node runtime is checked against this file)
The full-context graph and the punctuated (e2e) head are exported by `to_onnx` too and then removed: the
server only needs the raw head (lowercase, no punctuation), which is what reading compares with the page.
"""
import hashlib
import json
import os
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch

import gigaam
from gigaam.onnx_utils import OnnxGigaAMStreaming, load_onnx

MODEL, OUT = sys.argv[1], Path(sys.argv[2])
LANGUAGES = {"v4_rnnt": ["ru", "en"], "multilingual_v2_rnnt": ["kk", "ru", "en"]}[MODEL]
torch.set_num_threads(os.cpu_count() or 4)


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as source:
        for block in iter(lambda: source.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def session_factory(threads, swap=None):
    """Sessions with one intra-op thread (as the server runs them); the full-context graph is never loaded."""
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    options.log_severity_level = 3

    def create(path):
        path = Path(path)
        if path.name.endswith("_encoder.onnx") or path.name.endswith("_advance.onnx"):
            return None
        if swap and path.name in swap:
            path = path.parent / swap[path.name]
        return ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])

    return create


def copy_graph(source, target):
    """Copy a graph with its weights; over 2 GB the weights go to one external file next to it
    (`NAME.onnx.data`, which onnxruntime-node loads from the same directory)."""
    model = onnx.load(str(source), load_external_data=True)
    size = sum(t.ByteSize() for t in model.graph.initializer)
    if size < 1.9e9:
        onnx.save(model, str(target))
    else:
        onnx.save(model, str(target), save_as_external_data=True, all_tensors_to_one_file=True, location=target.name + ".data")


def main():
    work = OUT / "export"
    work.mkdir(parents=True, exist_ok=True)
    stream = gigaam.load_model(MODEL, fp16_encoder=False, device="cpu", streaming=True, future_context_ms=640)
    model = stream.model
    contexts = [dict(c) for c in model.cfg.streaming.contexts]
    print("contexts", contexts)
    prefix = stream.to_onnx(str(work))  # dynamic context
    manifest = json.loads((work / f"{prefix}.streaming.json").read_text())
    print("manifest", json.dumps(manifest, indent=1))
    print("files", sorted(p.name for p in work.iterdir()))

    # ── what the Node runtime needs ──
    mel = model.preprocessor.featurizer[0]
    spectrogram = mel.spectrogram
    raw = model.decodings["raw"]
    tokenizer = raw.tokenizer
    vocab = [tokenizer.id_to_str(i) for i in range(len(tokenizer))]
    head_cfg = model.cfg.heads["raw"]
    languages = {}
    conditioning = model.cfg.get("language_conditioning")
    if conditioning:
        from gigaam.language import LanguageEmbedding

        embedding = LanguageEmbedding(conditioning)
        print("model languages", list(embedding.languages))
        for code in LANGUAGES + [None]:
            try:
                languages[code or "auto"] = embedding.encode_tags(code, 1)[0].float().tolist()
            except Exception as error:  # noqa: BLE001
                print("no language vector for", code, error)
    meta = dict(
        model=MODEL, prefix=prefix, gigaam_commit=os.environ.get("GIGAAM_COMMIT", ""),
        sample_rate=int(model.cfg.preprocessor.sample_rate), n_fft=int(spectrogram.n_fft), hop=int(spectrogram.hop_length),
        win_length=int(spectrogram.win_length), power=float(spectrogram.power or 2.0), n_mels=int(model.cfg.preprocessor.features),
        center=bool(spectrogram.center), window=spectrogram.window.float().tolist(),
        # torchaudio's filterbank, (n_fft // 2 + 1) x n_mels, row-major
        mel_fb=mel.mel_scale.fb.float().flatten().tolist(),
        frame_shift_ms=manifest["frame_shift_ms"], subsampling_factor=manifest["subsampling_factor"],
        encoder_dim=manifest["encoder_dim"], contexts=contexts, frontend_states=manifest["frontend"]["states"],
        states=manifest["states"], vocab=vocab, charwise=bool(getattr(tokenizer, "charwise", False)), blank=int(raw.blank_id),
        max_symbols=int(getattr(raw, "max_symbols", 10)), pred_hidden=int(head_cfg.decoder.pred_hidden),
        pred_rnn_layers=int(head_cfg.decoder.pred_rnn_layers), languages=languages,
        default_language=model.default_language,
        files=dict(frontend=manifest["frontend"]["file"], step=manifest["step"]["file"],
                   decoder=f"{prefix}_raw_decoder.onnx", joint=f"{prefix}_raw_joint.onnx"),
    )

    # ── int8 step graph ──
    from onnxruntime.quantization import QuantType, quantize_dynamic

    step = work / meta["files"]["step"]
    step_int8 = work / (step.stem + ".int8.onnx")
    quantize_dynamic(str(step), str(step_int8), weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul", "Gemm"],
                     per_channel=False, use_external_data_format=step.stat().st_size + sum(p.stat().st_size for p in work.glob("*.data")) > 1.9e9,
                     extra_options={"MatMulConstBOnly": True})

    # ── graph IO, for the runtime and the log ──
    io = {}
    for key in ("frontend", "step", "decoder", "joint"):
        session = session_factory(1)(work / meta["files"][key])
        io[key] = dict(inputs=[dict(name=i.name, shape=i.shape, type=i.type) for i in session.get_inputs()],
                       outputs=[dict(name=o.name, shape=o.shape, type=o.type) for o in session.get_outputs()])
        print(key, json.dumps(io[key]))
    meta["io"] = io

    # ── reference: GigaAM's own ONNX streaming runner on a public clip ──
    audio = gigaam.load_audio(gigaam.utils.download_short_audio())
    reference = dict(model=MODEL, samples=int(audio.numel()), runs=[])
    feats, _ = model.preprocessor(audio[: 16000 + meta["n_fft"]][None], torch.tensor([16000 + meta["n_fft"]]))
    reference["features_first_second"] = feats[0].float().numpy().round(5).tolist()
    reference["audio_sha256"] = hashlib.sha256(audio.numpy().astype(np.float32).tobytes()).hexdigest()
    reference["audio_first_second"] = audio[:16000].numpy().round(6).tolist()
    packet = 4000  # 0.25 s, about the app's look size
    for precision, swap in (("fp32", None), ("int8", {step.name: step_int8.name})):
        sessions, cfg = load_onnx(str(work), prefix, session_factory=session_factory(1, swap))
        for context in sorted(c["future_context_ms"] for c in contexts):
            runner = OnnxGigaAMStreaming(cfg, sessions, language=LANGUAGES[0], future_context_ms=context)
            partials, spent = [], 0.0
            for start in range(0, audio.numel(), packet):
                began = time.process_time()
                partial = runner.transcribe_partial(audio[start:start + packet])
                spent += time.process_time() - began
                partials.append(partial["raw"].text)
            began = time.process_time()
            tail = runner.flush()
            spent += time.process_time() - began
            partials.append(tail["raw"].text)
            state = runner.decoder_states["raw"]
            run = dict(precision=precision, context=context, language=LANGUAGES[0], packet=packet, partials=partials,
                       text="".join(partials), tokens=list(state.tokens), frames=list(state.frames),
                       cpu_seconds=round(spent, 4), audio_seconds=audio.numel() / 16000,
                       core_per_stream=round(spent / (audio.numel() / 16000), 4))
            print("REFERENCE", json.dumps(run, ensure_ascii=False))
            reference["runs"].append(run)
    (OUT / "reference.json").write_text(json.dumps(reference, ensure_ascii=False))

    # ── prune and lay out the two precisions ──
    keep = {meta["files"][k] for k in ("frontend", "step", "decoder", "joint")}
    for precision in ("fp32", "int8"):
        target = OUT / precision
        target.mkdir(parents=True, exist_ok=True)
        files = dict(meta["files"])
        for name in keep:
            source = work / name
            if precision == "int8" and name == step.name:
                source, name = step_int8, step_int8.name
                files["step"] = name
            copy_graph(source, target / name)
        info = dict(meta, files=files, precision=precision)
        (target / "bookser.json").write_text(json.dumps(info, ensure_ascii=False))
        sums = [f"{sha256(p)}  {p.name}" for p in sorted(target.iterdir()) if p.name != "SHA256SUMS"]
        (target / "SHA256SUMS").write_text("\n".join(sums) + "\n")
        print(precision, "\n".join(f"{line}  {(target / line.split()[-1]).stat().st_size}" for line in sums))
    shutil.rmtree(work)


if __name__ == "__main__":
    main()
