# Accuracy evaluation

Offline evaluation of the Rust processor (`ProfileManager` + `Verifier`) on the public
**CMU Keystroke Dynamics Benchmark** (Killourhy & Maxion, "Comparing Anomaly-Detection
Algorithms for Keystroke Dynamics", DSN 2009): 51 subjects typed the password
`.tie5Roanl` + Enter 400 times each (8 sessions x 50 repetitions).

Reproduce:

```bash
cd apps/keystroke-processor
cargo run --release --bin evaluate -- path/to/DSL-StrongPasswordData.csv --train 10,50,200
```

## Method

- Each CMU row (hold `H`, down-down `DD`) is converted back into keydown/keyup events and
  sent through the production pipeline, so the numbers describe the real code path.
- **Train:** first N genuine repetitions of the subject (N = 10 is the app's enrollment size).
- **Genuine test:** repetitions 201-400 of the same subject (200 per subject).
- **Impostor test:** the first 5 repetitions of each of the other 50 subjects (250 per subject).
- Score = `overall_similarity` returned by `Verifier::verify` (higher = more genuine).
- **EER** is computed per subject with its own best threshold (as in the benchmark paper)
  and averaged. "Pooled EER" uses one threshold for all subjects, which is the realistic case.
- **FAR/FRR @ 0.75** use the processor's default accept threshold.
- **Baseline:** scaled Manhattan distance on the 31 raw CMU features. At N = 200 it gives
  9.62% EER; the paper reports 9.6% for the same detector and protocol, which confirms that
  the harness and protocol are implemented correctly.

## Results

| Train N | System EER (mean ± std) | Pooled EER @ threshold | Manhattan EER (mean ± std) | FAR @0.75 | FRR @0.75 | mean score genuine / impostor |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10  | 29.41% ± 17.61% | 31.04% @ 0.338 | 22.97% ± 13.75% | 0.16% | 99.72% | 0.405 / 0.215 |
| 50  | 17.76% ± 13.28% | 20.90% @ 0.513 | 15.45% ± 10.51% | 0.93% | 85.70% | 0.612 / 0.286 |
| 200 | 8.95% ± 7.67%   | 10.63% @ 0.634 | 9.62% ± 6.87%   | 1.76% | 41.24% | 0.751 / 0.328 |

Counting `challenge` as a pass (accept + challenge): FAR 4.18% / 10.35% / 14.59% and
FRR (reject only) 87.82% / 37.70% / 6.95% for N = 10 / 50 / 200.

The similarity score treats the spread of any timing feature as at least 10 ms. A key or
digraph seen once during enrollment has a measured deviation of 0; before this floor it was
treated as 1 ms, so almost any human repeat scored 0 on it.

## Findings

1. **Discrimination is reasonable once the profile is large.** With 200 samples the system
   (9.0%) is on par with the classic scaled-Manhattan detector (9.6%).
2. **The default thresholds are not calibrated.** The system separates genuine from impostor
   attempts (genuine mean 0.751 vs impostor 0.328 at N = 200), but the accept threshold of
   0.75 sits at about the genuine mean, so roughly half of genuine attempts fail. With the
   10-sample enrollment the app uses, genuine attempts average 0.405, so 99.7% are not
   accepted at 0.75. The EER-optimal pooled threshold moves from 0.34 (N = 10) to 0.63
   (N = 200), so it depends strongly on profile size.
3. **Why 0.75 is structurally too high.** The per-feature score is `exp(-z²/2)`. For a feature
   that really is Gaussian, its expected value is `1/√2 ≈ 0.707` even for the genuine user,
   so an average of such scores can hardly clear 0.75. Standard deviations estimated from a
   few samples make this worse.
4. **Small profiles are the weak point.** EER rises from 9.0% to 29.4% when going from 200
   to 10 samples. Both the system and the baseline degrade, but the system degrades more.

## Limitations

- CMU is a fixed 11-key password; the app uses free-form challenge texts, so digraph
  coverage and statistics differ. The numbers are not a prediction of in-app accuracy.
- The gateway lowers the threshold (`getThresholdForStage`: down to about 0.65 for
  verification and 0.60 for continuous authentication). This evaluation uses the processor
  default of 0.75 and does not simulate the gateway's adjustment or continuous-auth risk
  aggregation.
- Per-subject EER uses an oracle threshold per subject and is optimistic; pooled EER and
  FAR/FRR at a fixed threshold are the deployable numbers.
- Only 5 impostor repetitions per other subject are used (the benchmark's convention).
- Replay and other attack scenarios are not covered by this dataset.

## Suggested next steps

- Calibrate thresholds from enrollment data (for example, from the profile's own
  leave-one-out score distribution) instead of fixed constants.
- Replace or complement `exp(-z²/2)` with a score whose genuine expectation is near 1, or
  normalize scores against the profile.
- Re-run this evaluation after every change to the scoring code to track the effect.
