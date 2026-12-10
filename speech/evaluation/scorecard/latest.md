# ASR scorecard: production baseline

2026-12-10 · production baseline · commit 011fdb0 · deltas against production baseline (2026-12-10)

Config: production defaults

```
ru accept 58.3% (+0.0) | ctx 79.2% (+0.0) | FA 4.9% (+0.0) | reading 52.5% (+0.0) | pages 58.3% (+0.0) | stalls 2.17 (+0.00) | highlight 0.99 s (+0.00 s) | WER 4.8% (+0.0) | p95 565 ms (+0%)
kk accept 61.8% (+0.0) | ctx 77.5% (+0.0) | FA 4.8% (+0.0) | reading 76.1% (+0.0) | pages 75.0% (+0.0) | stalls 1.63 (+0.00) | highlight 1.07 s (+0.00 s) | WER 4.6% (+0.0) | p95 560 ms (+0%)
en accept 70.2% (+0.0) | ctx 86.9% (+0.0) | FA 4.0% (+0.0) | reading 61.0% (+0.0) | pages 54.2% (+0.0) | stalls 2.00 (+0.00) | highlight 0.87 s (+0.00 s) | WER 4.4% (+0.0) | p95 706 ms (+0%)
load p95 2.40 s (+0%) at 16 readers
```

## 1. Word acceptance

| Metric | ru | kk | en |
| --- | --- | --- | --- |
| accept | 58.3% (+0.0) <sub>n=360</sub> | 61.8% (+0.0) <sub>n=356</sub> | 70.2% (+0.0) <sub>n=228</sub> |
| accept after a word | 79.2% (+0.0) <sub>n=120</sub> | 77.5% (+0.0) <sub>n=120</sub> | 86.9% (+0.0) <sub>n=61</sub> |
| reading credit, word by word | 52.5% (+0.0) <sub>n=179</sub> | 76.1% (+0.0) <sub>n=180</sub> | 61.0% (+0.0) <sub>n=187</sub> |
| reading credit, fluent | 82.7% (+0.0) <sub>n=179</sub> | 92.2% (+0.0) <sub>n=180</sub> | 91.4% (+0.0) <sub>n=187</sub> |
| asked to repeat (correct word) | 0.0% (+0.0) <sub>n=360</sub> | 0.0% (+0.0) <sub>n=356</sub> | 0.0% (+0.0) <sub>n=228</sub> |

## 2. False acceptance by type

| Metric | ru | kk | en |
| --- | --- | --- | --- |
| FA | 4.9% (+0.0) <sub>n=1039</sub> | 4.8% (+0.0) <sub>n=943</sub> | 4.0% (+0.0) <sub>n=1077</sub> |
| FA near word | 6.3% (+0.0) <sub>n=781</sub> | 6.5% (+0.0) <sub>n=691</sub> | 4.6% (+0.0) <sub>n=835</sub> |
| FA near word after a word | 8.1% (+0.0) <sub>n=629</sub> | 2.7% (+0.0) <sub>n=550</sub> | 3.4% (+0.0) <sub>n=677</sub> |
| FA other word | 0.0% (+0.0) <sub>n=119</sub> | 0.0% (+0.0) <sub>n=120</sub> | 0.0% (+0.0) <sub>n=120</sub> |
| FA truncated | 2.3% (+0.0) <sub>n=87</sub> | 0.0% (+0.0) <sub>n=80</sub> | 7.1% (+0.0) <sub>n=70</sub> |
| FA noise | 0.0% (+0.0) <sub>n=52</sub> | 0.0% (+0.0) <sub>n=52</sub> | 0.0% (+0.0) <sub>n=52</sub> |
| FA skipped word | 0.0% (+0.0) <sub>n=24</sub> | 0.0% (+0.0) <sub>n=24</sub> | 0.0% (+0.0) <sub>n=24</sub> |
| FA substituted word | 0.0% (+0.0) <sub>n=24</sub> | 0.0% (+0.0) <sub>n=24</sub> | 0.0% (+0.0) <sub>n=23</sub> |
| FA silent page | 0.0% (+0.0) <sub>n=24</sub> | 0.0% (+0.0) <sub>n=24</sub> | 0.0% (+0.0) <sub>n=24</sub> |

## 3. Pages, stalls, drift

| Metric | ru | kk | en |
| --- | --- | --- | --- |
| pages finished, word by word | 58.3% (+0.0) <sub>n=24</sub> | 75.0% (+0.0) <sub>n=24</sub> | 54.2% (+0.0) <sub>n=24</sub> |
| pages finished, fluent | 79.2% (+0.0) <sub>n=24</sub> | 87.5% (+0.0) <sub>n=24</sub> | 87.5% (+0.0) <sub>n=24</sub> |
| pages with every word credited, word by word | 8.3% (+0.0) <sub>n=24</sub> | 50.0% (+0.0) <sub>n=24</sub> | 29.2% (+0.0) <sub>n=24</sub> |
| pages finished after a skipped word | 37.5% (+0.0) <sub>n=24</sub> | 54.2% (+0.0) <sub>n=24</sub> | 37.5% (+0.0) <sub>n=24</sub> |
| stalls per page, word by word | 2.17 (+0.00) | 1.63 (+0.00) | 2.00 (+0.00) |
| stalls per page, fluent | 0.21 (+0.00) | 0.21 (+0.00) | 0.04 (+0.00) |
| drift behind, word by word | 1.72 (+0.00) | 1.27 (+0.00) | 1.54 (+0.00) |
| drift behind, fluent | 1.53 (+0.00) | 1.36 (+0.00) | 1.43 (+0.00) |
| drift ahead (max) | 5.00 (+0.00) | 4.00 (+0.00) | 3.00 (+0.00) |
| credit lag median, word by word | 1.50 s (+0%) | 1.37 s (+0%) | 1.25 s (+0%) |

## 4. Free transcription (base model)

| Metric | ru | kk | en |
| --- | --- | --- | --- |
| FLEURS WER | 4.8% (+0.0) <sub>n=1199</sub> | 4.6% (+0.0) <sub>n=787</sub> | 4.4% (+0.0) <sub>n=1377</sub> |
| FLEURS CER | 3.2% (+0.0) | 1.5% (+0.0) | 3.0% (+0.0) |
| KSC WER | – | 5.0% (+0.0) <sub>n=675</sub> | – |
| KSC CER | – | 0.9% (+0.0) | – |

## 5. Latency

| Metric | ru | kk | en |
| --- | --- | --- | --- |
| decode p50, 2 s window | 561 ms (+0%) | 557 ms (+0%) | 699 ms (+0%) |
| decode p95, 2 s window | 565 ms (+0%) <sub>n=72</sub> | 560 ms (+0%) <sub>n=72</sub> | 706 ms (+0%) <sub>n=72</sub> |
| latency to highlight (credit), word by word, median | 1.50 s (+0.00 s) | 1.37 s (+0.00 s) | 1.25 s (+0.00 s) |
| latency to highlight (credit), word by word, p90 | 3.77 s (+0.00 s) | 2.56 s (+0.00 s) | 3.41 s (+0.00 s) |
| latency to highlight (credit), fluent, median | 0.99 s (+0.00 s) | 1.07 s (+0.00 s) | 0.87 s (+0.00 s) |
| latency to highlight (credit), fluent, p90 | 2.22 s (+0.00 s) | 1.67 s (+0.00 s) | 1.21 s (+0.00 s) |
| latency to focus (partial result), word by word, median | 1.19 s (+0.00 s) | 0.65 s (+0.00 s) | 0.81 s (+0.00 s) |
| latency to focus (partial result), fluent, median | 0.38 s (+0.00 s) | 0.43 s (+0.00 s) | 0.30 s (+0.00 s) |

Load test: p50 2.31 s, p95 2.40 s (16 readers, kk, 4 decodes x 1 thread).

## 6. Robustness slices

| Metric | ru | kk | en |
| --- | --- | --- | --- |
| accept, adult voice | 58.6% (+0.0) <sub>n=116</sub> | 64.1% (+0.0) <sub>n=117</sub> | 78.9% (+0.0) <sub>n=57</sub> |
| accept, child-like pitch (+4/+6 st) | 58.7% (+0.0) <sub>n=155</sub> | 62.0% (+0.0) <sub>n=150</sub> | 79.5% (+0.0) <sub>n=78</sub> |
| accept, fast (x1.25) | 58.6% (+0.0) <sub>n=181</sub> | 62.8% (+0.0) <sub>n=180</sub> | 75.7% (+0.0) <sub>n=115</sub> |
| accept, slow (x0.8) | 55.8% (+0.0) <sub>n=181</sub> | 58.9% (+0.0) <sub>n=180</sub> | 66.1% (+0.0) <sub>n=115</sub> |
| accept, noise 20 dB | 55.8% (+0.0) <sub>n=181</sub> | 60.6% (+0.0) <sub>n=180</sub> | 71.3% (+0.0) <sub>n=115</sub> |
| accept, noise 10 dB | 48.6% (+0.0) <sub>n=181</sub> | 50.6% (+0.0) <sub>n=180</sub> | 50.4% (+0.0) <sub>n=115</sub> |
| accept, hardest words | 58.8% (+0.0) <sub>n=34</sub> | 66.7% (+0.0) <sub>n=90</sub> | 100.0% (+0.0) <sub>n=28</sub> |
| FA, fast | 4.2% (+0.0) <sub>n=526</sub> | 2.7% (+0.0) <sub>n=474</sub> | 3.6% (+0.0) <sub>n=531</sub> |
| FA, slow | 3.6% (+0.0) <sub>n=526</sub> | 4.6% (+0.0) <sub>n=474</sub> | 3.4% (+0.0) <sub>n=531</sub> |
| FA, noise 20 dB | 3.8% (+0.0) <sub>n=526</sub> | 4.4% (+0.0) <sub>n=474</sub> | 3.8% (+0.0) <sub>n=531</sub> |
| FA, noise 10 dB | 4.0% (+0.0) <sub>n=526</sub> | 3.6% (+0.0) <sub>n=474</sub> | 3.6% (+0.0) <sub>n=531</sub> |
| FA, hardest words | 8.3% (+0.0) <sub>n=72</sub> | 4.9% (+0.0) <sub>n=182</sub> | 16.7% (+0.0) <sub>n=84</sub> |

## Notes

- Baseline: workflow run 48617849705 (GitHub Actions, ubuntu-24.04, 2026-12-10), production configuration: GigaAM Multilingual v2 RNN-T int8, modified_beam_search 2 paths, page-word hotwords 3, text-aware kk,ru,en.

Definitions, data and thresholds: `speech/evaluation/SCORECARD.md`.
