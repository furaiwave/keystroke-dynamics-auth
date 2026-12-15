//! Verification engine: compare sequence against profile

use anyhow::Result;
use std::collections::HashMap;

use crate::types::*;
use crate::analyzer::KeystrokeAnalyzer;

/// Smallest spread assumed for a timing feature, in milliseconds. A key or digraph
/// seen only once has a measured deviation of 0, which would reject any human repeat.
const MIN_STD_DEV_MS: f64 = 10.0;

/// Observations of a key needed before a deviation from it counts as an anomaly.
/// Two near-identical presses give a tiny spread and absurd z-scores.
const MIN_OBSERVATIONS_FOR_ANOMALY: usize = 5;

pub struct Verifier {
    config: ProcessorConfig,
}

impl Verifier {
    pub fn new() -> Self {
        Self {
            config: ProcessorConfig::default(),
        }
    }

    pub fn with_config(config: ProcessorConfig) -> Self {
        Self { config }
    }

    /// Verify a keystroke sequence against a user profile
    pub fn verify(
        &self,
        sequence: &KeystrokeSequence,
        profile: &KeystrokeProfile,
        threshold: f64,
    ) -> Result<VerifyResult> {
        // Extract timings if not provided
        sequence.duration_seconds()?;
        let timings = if sequence.timings.is_empty() {
            KeystrokeAnalyzer::new().extract_timings(&sequence.events)?
        } else {
            sequence.timings.clone()
        };

        if timings.is_empty() {
            return Ok(VerifyResult {
                score: 0.0,
                decision: VerificationDecision::Reject,
                details: AuthDetails {
                    hold_time_score: 0.0,
                    flight_time_score: 0.0,
                    press_press_score: 0.0,
                    release_release_score: 0.0,
                    overall_similarity: 0.0,
                    anomaly_flags: vec![AnomalyFlag {
                        r#type: AnomalyType::InsufficientData,
                        severity: AnomalySeverity::High,
                        description: "No valid keystroke timings extracted".to_string(),
                        affected_keys: None,
                    }],
                    compared_samples: 0,
                },
            });
        }

        // Compute similarity scores for each timing dimension
        let hold_time_score = self.compute_hold_time_similarity(&timings, profile);
        let flight_time_score = self.compute_flight_time_similarity(&timings, profile);
        let press_press_score = self.compute_press_press_similarity(&timings, profile);
        let release_release_score = self.compute_release_release_similarity(&timings, profile);

        // Detect anomalies
        let anomalies = self.detect_anomalies(&timings, profile);

        // Weighted overall similarity
        let overall_similarity = self.compute_weighted_score(
            hold_time_score,
            flight_time_score,
            press_press_score,
            release_release_score,
            &anomalies,
        );

        // Make decision
        let decision = if overall_similarity >= threshold {
            VerificationDecision::Accept
        } else if overall_similarity >= self.config.challenge_threshold {
            VerificationDecision::Challenge
        } else {
            VerificationDecision::Reject
        };

        Ok(VerifyResult {
            score: overall_similarity,
            decision,
            details: AuthDetails {
                hold_time_score,
                flight_time_score,
                press_press_score,
                release_release_score,
                overall_similarity,
                anomaly_flags: anomalies,
                compared_samples: profile.sample_count,
            },
        })
    }

    /// Compute hold time similarity using Gaussian probability
    fn compute_hold_time_similarity(&self, timings: &[KeyTiming], profile: &KeystrokeProfile) -> f64 {
        let mut total_score = 0.0;
        let mut count = 0;

        // Build lookup map for profile hold times
        let profile_hold: HashMap<_, _> = profile.statistics.hold_times.iter()
            .map(|s| (s.key.clone(), (s.mean, s.std_dev.max(MIN_STD_DEV_MS))))
            .collect();

        for timing in timings {
            if let Some((mean, std_dev)) = profile_hold.get(&timing.key) {
                // Use Gaussian PDF to compute probability density
                let score = self.gaussian_similarity(timing.hold_time, *mean, *std_dev);
                total_score += score;
                count += 1;
            }
        }

        if count == 0 { 0.5 } else { total_score / count as f64 }
    }

    /// Compute flight time similarity (digraph-based)
    fn compute_flight_time_similarity(&self, timings: &[KeyTiming], profile: &KeystrokeProfile) -> f64 {
        let mut total_score = 0.0;
        let mut count = 0;

        let profile_flight: HashMap<_, _> = profile.statistics.flight_times.iter()
            .map(|s| (s.digraph.clone(), (s.mean, s.std_dev.max(MIN_STD_DEV_MS))))
            .collect();

        for i in 0..timings.len().saturating_sub(1) {
            let digraph = format!("{}{}", timings[i].key, timings[i + 1].key);
            if let Some((mean, std_dev)) = profile_flight.get(&digraph) {
                let score = self.gaussian_similarity(timings[i].flight_time, *mean, *std_dev);
                total_score += score;
                count += 1;
            }
        }

        if count == 0 { 0.5 } else { total_score / count as f64 }
    }

    /// Compute press-press time similarity
    fn compute_press_press_similarity(&self, timings: &[KeyTiming], profile: &KeystrokeProfile) -> f64 {
        let mut total_score = 0.0;
        let mut count = 0;

        let profile_pp: HashMap<_, _> = profile.statistics.press_press_times.iter()
            .map(|s| (s.digraph.clone(), (s.mean, s.std_dev.max(MIN_STD_DEV_MS))))
            .collect();

        for i in 0..timings.len().saturating_sub(1) {
            let digraph = format!("{}{}", timings[i].key, timings[i + 1].key);
            if let Some((mean, std_dev)) = profile_pp.get(&digraph) {
                let score = self.gaussian_similarity(timings[i].press_press_time, *mean, *std_dev);
                total_score += score;
                count += 1;
            }
        }

        if count == 0 { 0.5 } else { total_score / count as f64 }
    }

    /// Compute release-release time similarity
    fn compute_release_release_similarity(&self, timings: &[KeyTiming], profile: &KeystrokeProfile) -> f64 {
        let mut total_score = 0.0;
        let mut count = 0;

        let profile_rr: HashMap<_, _> = profile.statistics.release_release_times.iter()
            .map(|s| (s.digraph.clone(), (s.mean, s.std_dev.max(MIN_STD_DEV_MS))))
            .collect();

        for i in 0..timings.len().saturating_sub(1) {
            let digraph = format!("{}{}", timings[i].key, timings[i + 1].key);
            if let Some((mean, std_dev)) = profile_rr.get(&digraph) {
                let score = self.gaussian_similarity(timings[i].release_release_time, *mean, *std_dev);
                total_score += score;
                count += 1;
            }
        }

        if count == 0 { 0.5 } else { total_score / count as f64 }
    }

    /// Gaussian-based similarity (0-1)
    fn gaussian_similarity(&self, value: f64, mean: f64, std_dev: f64) -> f64 {
        if std_dev <= 0.0 {
            // When std_dev is zero/negative, use a reasonable absolute threshold
            // 10ms is more reasonable for keystroke timing
            return if (value - mean).abs() < 10.0 { 1.0 } else { 0.0 };
        }

        // Use normalized Gaussian: exp(-0.5 * z^2)
        let z = (value - mean).abs() / std_dev;
        (-0.5 * z * z).exp()
    }

    /// Compute weighted overall score with anomaly penalties
    fn compute_weighted_score(
        &self,
        hold: f64,
        flight: f64,
        press_press: f64,
        release_release: f64,
        anomalies: &[AnomalyFlag],
    ) -> f64 {
        // Base weights (can be tuned)
        let weights = [0.35, 0.25, 0.20, 0.20]; // hold, flight, press-press, release-release
        let scores = [hold, flight, press_press, release_release];

        let mut weighted_sum = 0.0;
        let mut weight_sum = 0.0;

        for (w, s) in weights.iter().zip(scores.iter()) {
            if *s >= 0.0 {
                weighted_sum += w * s;
                weight_sum += w;
            }
        }

        let base_score = if weight_sum > 0.0 {
            weighted_sum / weight_sum
        } else {
            0.5
        };

        // Apply anomaly penalties
        let penalty: f64 = anomalies.iter().map(|a| match a.severity {
            AnomalySeverity::Low => 0.02,
            AnomalySeverity::Medium => 0.05,
            AnomalySeverity::High => 0.15,
        }).sum();

        (base_score - penalty).clamp(0.0, 1.0)
    }

    /// Detect anomalies in the sequence compared to profile
    fn detect_anomalies(&self, timings: &[KeyTiming], profile: &KeystrokeProfile) -> Vec<AnomalyFlag> {
        let mut anomalies = Vec::new();

        if timings.is_empty() {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::InsufficientData,
                severity: AnomalySeverity::High,
                description: "No valid keystroke timings".to_string(),
                affected_keys: None,
            });
            return anomalies;
        }

        // 1. Timing deviations (per key)
        let profile_hold: HashMap<_, _> = profile.statistics.hold_times.iter()
            .filter(|s| s.count >= MIN_OBSERVATIONS_FOR_ANOMALY)
            .map(|s| (s.key.clone(), (s.mean, s.std_dev)))
            .collect();

        for timing in timings {
            if let Some((mean, std_dev)) = profile_hold.get(&timing.key) {
                if *std_dev > 0.0 {
                    let z_score = (timing.hold_time - mean).abs() / std_dev;
                    if z_score > 3.0 {
                        anomalies.push(AnomalyFlag {
                            r#type: AnomalyType::TimingDeviation,
                            severity: if z_score > 5.0 { AnomalySeverity::High } else { AnomalySeverity::Medium },
                            description: format!(
                                "Hold time anomaly for '{}': {:.1}ms (expected {:.1}±{:.1}, z={:.1})",
                                timing.key, timing.hold_time, mean, std_dev, z_score
                            ),
                            affected_keys: Some(vec![timing.key.clone()]),
                        });
                    }
                }
            }
        }

        // 2. Speed change
        let seq_speed = self.estimate_typing_speed(timings);
        let speed_ratio = if profile.statistics.typing_speed > 0.0 {
            seq_speed / profile.statistics.typing_speed
        } else { 1.0 };

        if speed_ratio > 2.0 || speed_ratio < 0.5 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::SpeedChange,
                severity: if speed_ratio > 3.0 || speed_ratio < 0.33 {
                    AnomalySeverity::High
                } else {
                    AnomalySeverity::Medium
                },
                description: format!(
                    "Typing speed deviation: {:.0} CPM vs profile {:.0} CPM (ratio: {:.2})",
                    seq_speed, profile.statistics.typing_speed, speed_ratio
                ),
                affected_keys: None,
            });
        }

        // 3. Pattern mismatch (rhythm consistency)
        let seq_consistency = self.compute_rhythm_consistency(timings);
        if seq_consistency < 0.3 && profile.statistics.consistency > 0.6 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::PatternMismatch,
                severity: AnomalySeverity::Medium,
                description: format!(
                    "Rhythm pattern mismatch: {:.2} vs profile {:.2}",
                    seq_consistency, profile.statistics.consistency
                ),
                affected_keys: None,
            });
        }

        // 4. Replay attack detection (too perfect)
        if seq_consistency > 0.98 && timings.len() > 10 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::ReplaySuspected,
                severity: AnomalySeverity::High,
                description: "Suspiciously consistent timing - possible replay attack".to_string(),
                affected_keys: None,
            });
        }

        // 5. Insufficient profile data
        if profile.sample_count < 5 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::InsufficientData,
                severity: AnomalySeverity::Medium,
                description: format!("Profile has only {} samples (recommended: 10+)", profile.sample_count),
                affected_keys: None,
            });
        }

        anomalies
    }

    /// Estimate typing speed from timings (CPM)
    fn estimate_typing_speed(&self, timings: &[KeyTiming]) -> f64 {
        if timings.len() < 2 {
            return 0.0;
        }

        let total_time: f64 = timings.iter().map(|t| t.press_press_time).sum();
        if total_time <= 0.0 {
            return 0.0;
        }

        (timings.len() as f64 / (total_time / 1000.0)) * 60.0
    }

    /// Compute rhythm consistency (0-1)
    fn compute_rhythm_consistency(&self, timings: &[KeyTiming]) -> f64 {
        let press_press: Vec<f64> = timings.iter()
            .map(|t| t.press_press_time)
            .filter(|&t| t > 0.0)
            .collect();

        if press_press.len() < 2 {
            return 0.5;
        }

        let mean = press_press.iter().sum::<f64>() / press_press.len() as f64;
        let variance = press_press.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / press_press.len() as f64;
        let std_dev = variance.sqrt();

        if mean > 0.0 {
            1.0 / (1.0 + std_dev / mean)
        } else {
            0.0
        }
    }

}

impl Default for Verifier {
    fn default() -> Self {
        Self::new()
    }
}