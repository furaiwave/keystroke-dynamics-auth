//! Offline accuracy evaluation on the CMU Keystroke Dynamics Benchmark
//! (Killourhy & Maxion, 2009: 51 subjects x 400 repetitions of ".tie5Roanl" + Enter).
//!
//! Each CMU row (hold H, down-down DD, up-down UD) is turned back into keydown/keyup
//! events and sent through the production pipeline (`ProfileManager` + `Verifier`),
//! so the numbers describe the real system, not a re-implementation.
//!
//! Usage:
//!   cargo run --release --bin evaluate -- <DSL-StrongPasswordData.csv> [--train 10,50,200] [--impostors 5]
//!
//! Protocol (as in the benchmark paper):
//!   * train  : first N genuine repetitions of the subject
//!   * genuine: repetitions 201..400 of the same subject
//!   * impostor: first `--impostors` repetitions of every other subject
//! A score is "higher = more genuine". EER is computed per subject (oracle threshold)
//! and averaged; FAR/FRR at the production threshold are pooled over all subjects.

#![allow(dead_code)]

#[path = "../analyzer.rs"]
mod analyzer;
#[path = "../profile.rs"]
mod profile;
#[path = "../statistics.rs"]
mod statistics;
#[path = "../types.rs"]
mod types;
#[path = "../verification.rs"]
mod verification;

use std::collections::BTreeMap;
use std::env;
use std::fs;

use anyhow::{anyhow, bail, Context, Result};

use profile::ProfileManager;
use types::*;
use verification::Verifier;

const GENUINE_TEST_START: usize = 200; // reps 201..400
const PRODUCTION_ACCEPT: f64 = 0.75;
const PRODUCTION_CHALLENGE: f64 = 0.60;

/// One CMU repetition: 11 key labels, holds, down-down intervals (10).
#[derive(Clone)]
struct Rep {
    hold: Vec<f64>, // seconds
    dd: Vec<f64>,   // seconds
    ud: Vec<f64>,   // seconds
}

struct Dataset {
    keys: Vec<String>,
    subjects: BTreeMap<String, Vec<Rep>>,
}

fn key_label(name: &str) -> String {
    match name {
        "period" => ".".into(),
        "five" => "5".into(),
        "Shift.r" => "R".into(),
        "Return" => "Enter".into(),
        other => other.into(),
    }
}

fn load(path: &str) -> Result<Dataset> {
    let text = fs::read_to_string(path).with_context(|| format!("reading {path}"))?;
    let mut lines = text.lines();
    let header: Vec<&str> = lines.next().ok_or_else(|| anyhow!("empty file"))?.split(',').collect();
    let col = |name: &str| header.iter().position(|h| *h == name).ok_or_else(|| anyhow!("missing column {name}"));

    // Key order is the order of the H.* columns.
    let raw_keys: Vec<&str> = header.iter().filter_map(|h| h.strip_prefix("H.")).collect();
    if raw_keys.len() < 2 {
        bail!("no H.* columns found");
    }
    let h_idx: Vec<usize> = raw_keys.iter().map(|k| col(&format!("H.{k}"))).collect::<Result<_>>()?;
    let dd_idx: Vec<usize> = raw_keys.windows(2).map(|w| col(&format!("DD.{}.{}", w[0], w[1]))).collect::<Result<_>>()?;
    let ud_idx: Vec<usize> = raw_keys.windows(2).map(|w| col(&format!("UD.{}.{}", w[0], w[1]))).collect::<Result<_>>()?;
    let subj_idx = col("subject")?;
    let sess_idx = col("sessionIndex")?;
    let rep_idx = col("rep")?;

    let mut rows: BTreeMap<String, Vec<(u32, u32, Rep)>> = BTreeMap::new();
    for (n, line) in lines.enumerate().filter(|(_, l)| !l.trim().is_empty()) {
        let f: Vec<&str> = line.split(',').collect();
        if f.len() != header.len() {
            bail!("line {}: expected {} fields, got {}", n + 2, header.len(), f.len());
        }
        let num = |i: usize| f[i].parse::<f64>().with_context(|| format!("line {}: bad number", n + 2));
        let rep = Rep {
            hold: h_idx.iter().map(|&i| num(i)).collect::<Result<_>>()?,
            dd: dd_idx.iter().map(|&i| num(i)).collect::<Result<_>>()?,
            ud: ud_idx.iter().map(|&i| num(i)).collect::<Result<_>>()?,
        };
        rows.entry(f[subj_idx].to_string())
            .or_default()
            .push((f[sess_idx].parse()?, f[rep_idx].parse()?, rep));
    }

    let subjects = rows
        .into_iter()
        .map(|(s, mut v)| {
            v.sort_by_key(|(sess, rep, _)| (*sess, *rep));
            (s, v.into_iter().map(|(_, _, r)| r).collect())
        })
        .collect();
    Ok(Dataset { keys: raw_keys.iter().map(|k| key_label(k)).collect(), subjects })
}

/// Rebuild keydown/keyup events (ms) from H and DD.
fn to_sequence(user: &str, id: &str, keys: &[String], rep: &Rep) -> KeystrokeSequence {
    let mut events = Vec::with_capacity(keys.len() * 2);
    let mut down = 0.0_f64;
    for (i, key) in keys.iter().enumerate() {
        if i > 0 {
            down += rep.dd[i - 1];
        }
        let (down_ms, up_ms) = ((down * 1000.0).round() as u64, ((down + rep.hold[i]) * 1000.0).round() as u64);
        for (ts, kind) in [(down_ms, KeyEventType::Keydown), (up_ms, KeyEventType::Keyup)] {
            events.push(KeystrokeEvent { key: key.clone(), code: key.clone(), r#type: kind, timestamp: ts, target_id: None });
        }
    }
    let start = events.iter().map(|e| e.timestamp).min().unwrap_or(0);
    let end = events.iter().map(|e| e.timestamp).max().unwrap_or(0);
    KeystrokeSequence {
        user_id: user.into(),
        session_id: id.into(),
        typed_text: ".tie5Roanl".into(),
        target_text: ".tie5Roanl".into(),
        events,
        timings: vec![],
        start_time: start,
        end_time: end,
        metadata: SequenceMetadata {
            user_agent: "cmu-benchmark".into(),
            screen_resolution: "n/a".into(),
            keyboard_layout: None,
            device_type: DeviceType::Desktop,
            input_type: InputType::Password,
        },
    }
}

// ---------- baseline: scaled Manhattan distance (Killourhy & Maxion) ----------

struct ManhattanModel {
    mean: Vec<f64>,
    mad: Vec<f64>,
}

fn features(r: &Rep) -> Vec<f64> {
    // H (11) + DD (10) + UD (10) = 31 features, same as the original benchmark
    r.hold.iter().chain(&r.dd).chain(&r.ud).copied().collect()
}

impl ManhattanModel {
    fn train(reps: &[Rep]) -> Self {
        let vecs: Vec<Vec<f64>> = reps.iter().map(features).collect();
        let d = vecs[0].len();
        let n = vecs.len() as f64;
        let mean: Vec<f64> = (0..d).map(|j| vecs.iter().map(|v| v[j]).sum::<f64>() / n).collect();
        let mad = (0..d)
            .map(|j| (vecs.iter().map(|v| (v[j] - mean[j]).abs()).sum::<f64>() / n).max(1e-3))
            .collect();
        Self { mean, mad }
    }

    /// Higher = more genuine.
    fn score(&self, r: &Rep) -> f64 {
        -features(r).iter().enumerate().map(|(j, x)| (x - self.mean[j]).abs() / self.mad[j]).sum::<f64>()
    }
}

// ---------- metrics ----------

/// Equal error rate (FAR == FRR). Higher score = more genuine.
fn eer(genuine: &[f64], impostor: &[f64]) -> f64 {
    eer_with_threshold(genuine, impostor).0
}

/// (EER, threshold at which it is reached).
fn eer_with_threshold(genuine: &[f64], impostor: &[f64]) -> (f64, f64) {
    let mut thresholds: Vec<f64> = genuine.iter().chain(impostor).copied().collect();
    thresholds.sort_by(|a, b| a.partial_cmp(b).unwrap());
    thresholds.dedup();
    let (mut best_gap, mut best, mut best_t) = (f64::INFINITY, 0.5, 0.0);
    for &t in &thresholds {
        let far = impostor.iter().filter(|&&s| s >= t).count() as f64 / impostor.len() as f64;
        let frr = genuine.iter().filter(|&&s| s < t).count() as f64 / genuine.len() as f64;
        if (far - frr).abs() < best_gap {
            best_gap = (far - frr).abs();
            best = (far + frr) / 2.0;
            best_t = t;
        }
    }
    (best, best_t)
}

/// Mean score of the genuine and impostor populations.
fn mean(xs: &[f64]) -> f64 {
    xs.iter().sum::<f64>() / xs.len() as f64
}

fn mean_std(xs: &[f64]) -> (f64, f64) {
    let m = xs.iter().sum::<f64>() / xs.len() as f64;
    let v = xs.iter().map(|x| (x - m).powi(2)).sum::<f64>() / xs.len() as f64;
    (m, v.sqrt())
}

#[derive(Default)]
struct Result_ {
    per_user_eer: Vec<f64>,
    // production operating points, pooled over subjects
    gen_total: usize,
    gen_accept: usize,
    gen_challenge: usize,
    imp_total: usize,
    imp_accept: usize,
    imp_challenge: usize,
    all_genuine: Vec<f64>,
    all_impostor: Vec<f64>,
}

fn evaluate(ds: &Dataset, train_n: usize, impostors: usize) -> Result<(Result_, Vec<f64>)> {
    let manager = ProfileManager::new();
    let verifier = Verifier::new();
    let mut ours = Result_::default();
    let mut baseline_eers = Vec::new();

    for (subject, reps) in &ds.subjects {
        if reps.len() <= GENUINE_TEST_START || train_n > GENUINE_TEST_START {
            bail!("subject {subject}: not enough repetitions for the protocol");
        }
        let train: Vec<KeystrokeSequence> = reps[..train_n]
            .iter()
            .enumerate()
            .map(|(i, r)| to_sequence(subject, &format!("{subject}-train-{i}"), &ds.keys, r))
            .collect();
        let profile = manager.create_profile(subject, &train)?;
        let manhattan = ManhattanModel::train(&reps[..train_n]);

        let mut gen = Vec::new();
        let mut imp = Vec::new();
        let (mut g_man, mut i_man) = (Vec::new(), Vec::new());

        for (i, r) in reps[GENUINE_TEST_START..].iter().enumerate() {
            let seq = to_sequence(subject, &format!("{subject}-gen-{i}"), &ds.keys, r);
            let res = verifier.verify(&seq, &profile, PRODUCTION_ACCEPT)?;
            gen.push(res.score);
            ours.gen_total += 1;
            match res.decision {
                VerificationDecision::Accept => ours.gen_accept += 1,
                VerificationDecision::Challenge => ours.gen_challenge += 1,
                VerificationDecision::Reject => {}
            }
            g_man.push(manhattan.score(r));
        }
        for (other, other_reps) in ds.subjects.iter().filter(|(o, _)| *o != subject) {
            for (i, r) in other_reps[..impostors].iter().enumerate() {
                let seq = to_sequence(other, &format!("{other}-imp-{i}"), &ds.keys, r);
                let res = verifier.verify(&seq, &profile, PRODUCTION_ACCEPT)?;
                imp.push(res.score);
                ours.imp_total += 1;
                match res.decision {
                    VerificationDecision::Accept => ours.imp_accept += 1,
                    VerificationDecision::Challenge => ours.imp_challenge += 1,
                    VerificationDecision::Reject => {}
                }
                i_man.push(manhattan.score(r));
            }
        }
        ours.per_user_eer.push(eer(&gen, &imp));
        baseline_eers.push(eer(&g_man, &i_man));
        ours.all_genuine.extend(gen);
        ours.all_impostor.extend(imp);
    }
    Ok((ours, baseline_eers))
}

fn main() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    let path = args
        .first()
        .filter(|a| !a.starts_with("--"))
        .ok_or_else(|| anyhow!("usage: evaluate <csv> [--train 10,50,200] [--impostors 5]"))?;
    let flag = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1));
    let train_sizes: Vec<usize> = flag("--train")
        .map(|s| s.split(',').map(|x| x.trim().parse()).collect::<Result<_, _>>())
        .transpose()?
        .unwrap_or_else(|| vec![10, 50, 200]);
    let impostors: usize = flag("--impostors").map(|s| s.parse()).transpose()?.unwrap_or(5);

    let ds = load(path)?;
    println!("CMU Keystroke Dynamics Benchmark: {} subjects, {} keys ({})", ds.subjects.len(), ds.keys.len(), ds.keys.join(" "));
    println!("genuine test = reps 201..400 per subject; impostor = first {impostors} reps of each other subject");
    println!("production thresholds: accept >= {PRODUCTION_ACCEPT}, challenge >= {PRODUCTION_CHALLENGE}\n");

    println!("| Train N | System EER (mean ± std) | System pooled EER @ threshold | Manhattan EER (mean ± std) | FAR @0.75 | FRR @0.75 | FAR (accept+challenge) | FRR (reject only) | mean score genuine / impostor |");
    println!("|--------:|------------------------:|------------------------------:|---------------------------:|----------:|----------:|-----------------------:|------------------:|------------------------------:|");
    for n in train_sizes {
        let (r, base) = evaluate(&ds, n, impostors)?;
        let (m, s) = mean_std(&r.per_user_eer);
        let (bm, bs) = mean_std(&base);
        let (pooled, pooled_t) = eer_with_threshold(&r.all_genuine, &r.all_impostor);
        let (g_mean, i_mean) = (mean(&r.all_genuine), mean(&r.all_impostor));
        let far = r.imp_accept as f64 / r.imp_total as f64;
        let frr = 1.0 - r.gen_accept as f64 / r.gen_total as f64;
        let far_soft = (r.imp_accept + r.imp_challenge) as f64 / r.imp_total as f64;
        let frr_hard = 1.0 - (r.gen_accept + r.gen_challenge) as f64 / r.gen_total as f64;
        println!(
            "| {n} | {:.2}% ± {:.2}% | {:.2}% @ {:.3} | {:.2}% ± {:.2}% | {:.2}% | {:.2}% | {:.2}% | {:.2}% | {:.3} / {:.3} |",
            m * 100.0, s * 100.0, pooled * 100.0, pooled_t, bm * 100.0, bs * 100.0,
            far * 100.0, frr * 100.0, far_soft * 100.0, frr_hard * 100.0, g_mean, i_mean
        );
    }
    Ok(())
}
