"""Bookser patch for sherpa-onnx v2.0.3: the NeMo modified beam search keeps its same-frame
early stop when a context graph (page-word hotwords) is present, for a stream that sets the option
"context_early_stop" to 1 (stream.setOption; speech/model.js does it per language). A stream without the
option decodes exactly as the stock library: the same code path, the same conditions.

Why: with hotwords, sherpa-onnx 2.0.3 turns the early stop off (`can_gain`), so every 40 ms frame
expands up to max_symbols_per_frame (10) rounds of decoder + joiner calls. That is about +40 % of
the decode time of a reading window (speech/evaluation/hotword-cost.cjs), the same for one hotword
as for 72. With the switch on, the stop compares bounds: a hypothesis on the frame can still gain
at most the context score it has not collected yet (largest node score of the graph minus its own
state's score), and a hypothesis beyond the frame can still lose the context score it holds.

Usage: python3 -I patch-context-early-stop.py SHERPA_ONNX_SOURCE_DIR
"""
import sys
from pathlib import Path

path = Path(sys.argv[1]) / "sherpa-onnx/csrc/offline-transducer-modified-beam-search-nemo-decoder.cc"
raw = path.read_bytes().decode("utf-8")
crlf = "\r\n" in raw
text = raw.replace("\r\n", "\n")

def replace(old, new):
    global text
    if text.count(old) != 1:
        raise SystemExit("patch does not apply: " + old.splitlines()[0])
    text = text.replace(old, new)

replace("#include <algorithm>\n#include <cmath>\n", "#include <algorithm>\n#include <cmath>\n#include <cstdlib>\n")
replace("static void MergeAndPrune(", '''// Bookser patch (per stream, option "context_early_stop" = 1; default off): keep the
// same-frame early stop when a context graph (hotwords) is present. A token extension can then
// raise a hypothesis by at most the context score it has not yet collected (the
// largest node score of the graph minus the score of its current state), and a
// hypothesis beyond this frame can still lose the context score it holds. The early
// stop compares those bounds instead of switching off. Without a context graph the
// decoder is unchanged.
static float MaxNodeScore(const ContextState *state, int32_t depth = 0) {
  float best = state->node_score;
  if (depth > 256) return best;
  for (const auto &pair : state->next) {
    best = std::max(best, MaxNodeScore(pair.second.get(), depth + 1));
  }
  return best;
}

static float HeldContext(const ContextState *state) {
  return state != nullptr ? state->node_score : 0.0f;
}

static void MergeAndPrune(''')
replace("    int32_t this_num_frames = utterance_lengths[b];", '''    const bool context_stop = context_graphs[b] != nullptr && ss != nullptr &&
                              ss[b]->GetOptionFloat("context_early_stop", 0.0f) > 0.5f;
    const float context_gain =
        context_stop ? MaxNodeScore(context_graphs[b]->Root()) : 0.0f;

    int32_t this_num_frames = utterance_lengths[b];''')
replace('''      bool can_gain = length_reward > 0 || context_graphs[b] != nullptr;
      if (same_frame && !is_tdt_ && !can_gain) {''', '''      bool can_gain = length_reward > 0 ||
                      (context_graphs[b] != nullptr && !context_stop);
      if (same_frame && !is_tdt_ && !can_gain) {''')
replace('''        float best = cur_hyps[0].log_prob;
        int32_t num_better = 0;
        for (int32_t k = t + 1;
             k < this_num_frames && num_better < max_active_paths_; ++k) {
          for (const auto &h : pending[k]) {
            num_better += h.log_prob > best;
          }
        }
        for (const auto &h : finished) {
          num_better += h.log_prob > best;
        }''', '''        float best = cur_hyps[0].log_prob;
        if (context_stop) {
          for (const auto &h : cur_hyps) {
            best = std::max(best, h.log_prob + context_gain -
                                      HeldContext(h.context_state));
          }
        }
        auto banked = [&](const NeMoHypothesis &h) {
          return context_stop ? h.log_prob - HeldContext(h.context_state)
                              : h.log_prob;
        };
        int32_t num_better = 0;
        for (int32_t k = t + 1;
             k < this_num_frames && num_better < max_active_paths_; ++k) {
          for (const auto &h : pending[k]) {
            num_better += banked(h) > best;
          }
        }
        for (const auto &h : finished) {
          num_better += banked(h) > best;
        }''')
path.write_bytes((text.replace("\n", "\r\n") if crlf else text).encode("utf-8"))
print("patched", path)
