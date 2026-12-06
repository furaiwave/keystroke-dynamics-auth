//! Profile management: creation, updating, and statistics computation

use std::collections::HashMap;
use anyhow::{Result, anyhow};
use chrono::Utc;

use crate::types::*;
use crate::analyzer::KeystrokeAnalyzer;

pub struct ProfileManager {
    config: ProcessorConfig,
}

impl ProfileManager {
    pub fn new() -> Self {
        Self {
            config: ProcessorConfig::default(),
        }
    }

    pub fn with_config(config: ProcessorConfig) -> Self {
        Self { config }
    }

    /// Create a new profile from enrollment sequences
    pub fn create_profile(&self, user_id: &str, sequences: &[KeystrokeSequence]) -> Result<KeystrokeProfile> {
        if sequences.len() < self.config.min_samples_for_enrollment {
            return Err(anyhow!(
                "Insufficient samples for enrollment: {} (minimum: {})",
                sequences.len(),
                self.config.min_samples_for_enrollment
            ));
        }

        let now = Utc::now().timestamp_millis() as u64;
        let mut samples = Vec::new();

        // Process each sequence
        for seq in sequences {
            let timings = if seq.timings.is_empty() {
                // Extract timings if not provided
                KeystrokeAnalyzer::new().extract_timings(&seq.events)?
            } else {
                seq.timings.clone()
            };

            if timings.is_empty() {
                return Err(anyhow!("Enrollment sample has no valid keystroke timings"));
            }
            let quality = self.assess_sequence_quality(&timings, seq.duration_seconds()?);

            samples.push(KeystrokeSample {
                sequence_id: seq.session_id.clone(),
                typed_text: seq.typed_text.clone(),
                timings,
                quality,
                timestamp: seq.end_time,
            });
        }

        // Compute profile statistics
        let statistics = self.compute_profile_statistics(&samples);
        let sample_count = samples.len();

        Ok(KeystrokeProfile {
            user_id: user_id.to_string(),
            version: 1,
            samples,
            statistics,
            created_at: now,
            updated_at: now,
            sample_count,
        })
    }

    /// Update existing profile with new sequences (adaptive learning)
    pub fn update_profile(
        &self,
        user_id: &str,
        new_sequences: &[KeystrokeSequence],
        current_profile: &KeystrokeProfile,
    ) -> Result<(KeystrokeProfile, f64, bool)> {
        let mut updated_samples = current_profile.samples.clone();

        let mut new_samples_count = 0;

        for seq in new_sequences {
            if updated_samples.iter().any(|sample| sample.sequence_id == seq.session_id) {
                continue;
            }
            let timings = if seq.timings.is_empty() {
                KeystrokeAnalyzer::new().extract_timings(&seq.events)?
            } else {
                seq.timings.clone()
            };

            let quality = self.assess_sequence_quality(&timings, seq.duration_seconds()?);

            // Only add high-quality samples
            if quality >= 0.5 {
                updated_samples.push(KeystrokeSample {
                    sequence_id: seq.session_id.clone(),
                    typed_text: seq.typed_text.clone(),
                    timings,
                    quality,
                    timestamp: seq.end_time,
                });
                new_samples_count += 1;
            }
        }

        if new_samples_count == 0 {
            return Ok((current_profile.clone(), self.assess_profile_quality(current_profile), false));
        }

        // Limit total samples to prevent unbounded growth (keep last 50)
        if updated_samples.len() > 50 {
            updated_samples = updated_samples.split_off(updated_samples.len() - 50);
        }

        let statistics = self.compute_profile_statistics(&updated_samples);
        let now = Utc::now().timestamp_millis() as u64;

        let updated_profile = KeystrokeProfile {
            user_id: user_id.to_string(),
            version: current_profile.version + 1,
            samples: updated_samples,
            statistics,
            created_at: current_profile.created_at,
            updated_at: now,
            sample_count: current_profile.sample_count + new_samples_count,
        };

        let quality_score = self.assess_profile_quality(&updated_profile);
        Ok((updated_profile, quality_score, true))
    }


    /// Compute comprehensive profile statistics
    fn compute_profile_statistics(&self, samples: &[KeystrokeSample]) -> ProfileStatistics {
        let timings = samples.iter().flat_map(|sample| sample.timings.iter());
        // Hold time statistics per key
        let mut hold_map: HashMap<String, Vec<f64>> = HashMap::new();
        for t in timings.clone() {
            hold_map.entry(t.key.clone()).or_default().push(t.hold_time);
        }

        let hold_times: Vec<KeyStatistic> = hold_map
            .into_iter()
            .map(|(key, values)| {
                let mean = values.iter().sum::<f64>() / values.len() as f64;
                let std_dev = if values.len() > 1 {
                    let variance = values.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / values.len() as f64;
                    variance.sqrt()
                } else { 0.0 };
                KeyStatistic {
                    key,
                    mean,
                    std_dev,
                    min: values.iter().fold(f64::INFINITY, |a, &b| a.min(b)),
                    max: values.iter().fold(f64::NEG_INFINITY, |a, &b| a.max(b)),
                    count: values.len(),
                }
            })
            .collect();

        // Digraph statistics (flight, press-press, release-release)
        let flight_times = self.compute_digraph_stats(samples, |t| t.flight_time);
        let press_press_times = self.compute_digraph_stats(samples, |t| t.press_press_time);
        let release_release_times = self.compute_digraph_stats(samples, |t| t.release_release_time);

        // Overall typing speed (average across samples)
        let typing_speed = if samples.is_empty() {
            0.0
        } else {
            samples.iter().map(|s| {
                // Estimate from sequence length and timing
                let total_time: f64 = s.timings.iter().map(|t| t.press_press_time).sum();
                if total_time > 0.0 {
                    (s.typed_text.len() as f64 / (total_time / 1000.0)) * 60.0
                } else {
                    0.0
                }
            }).sum::<f64>() / samples.len() as f64
        };

        // Consistency: inverse of coefficient of variation for hold times
        let all_hold_times: Vec<f64> = timings.map(|t| t.hold_time).collect();
        let consistency = if all_hold_times.len() > 1 {
            let mean = all_hold_times.iter().sum::<f64>() / all_hold_times.len() as f64;
            let variance = all_hold_times.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / all_hold_times.len() as f64;
            let std_dev = variance.sqrt();
            if mean > 0.0 {
                1.0 / (1.0 + std_dev / mean)
            } else { 0.0 }
        } else { 0.5 };

        ProfileStatistics {
            hold_times,
            flight_times,
            press_press_times,
            release_release_times,
            typing_speed,
            consistency,
        }
    }

    /// Compute digraph statistics from timings
    fn compute_digraph_stats<F>(&self, samples: &[KeystrokeSample], get_value: F) -> Vec<DigraphStatistic>
    where
        F: Fn(&KeyTiming) -> f64,
    {
        let mut digraph_map: HashMap<String, Vec<f64>> = HashMap::new();

        for pair in samples.iter().flat_map(|sample| sample.timings.windows(2)) {
            if pair[0].press_press_time > 0.0 {
                let digraph = format!("{}{}", pair[0].key, pair[1].key);
                digraph_map.entry(digraph).or_default().push(get_value(&pair[0]));
            }
        }

        digraph_map
            .into_iter()
            .map(|(digraph, values)| {
                let mean = values.iter().sum::<f64>() / values.len() as f64;
                let std_dev = if values.len() > 1 {
                    let variance = values.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / values.len() as f64;
                    variance.sqrt()
                } else { 0.0 };
                DigraphStatistic {
                    digraph,
                    mean,
                    std_dev,
                    min: values.iter().fold(f64::INFINITY, |a, &b| a.min(b)),
                    max: values.iter().fold(f64::NEG_INFINITY, |a, &b| a.max(b)),
                    count: values.len(),
                }
            })
            .collect()
    }

    /// Assess quality of a single sequence (0-1)
    fn assess_sequence_quality(&self, timings: &[KeyTiming], duration: f64) -> f64 {
        if timings.is_empty() {
            return 0.0;
        }

        let mut score = 1.0;

        // Penalize too few keys
        if timings.len() < 5 {
            score *= timings.len() as f64 / 5.0;
        }

        // Penalize outliers
        let hold_times: Vec<f64> = timings.iter().map(|t| t.hold_time).collect();
        let mean_hold = hold_times.iter().sum::<f64>() / hold_times.len() as f64;
        let std_hold = if hold_times.len() > 1 {
            let variance = hold_times.iter().map(|&x| (x - mean_hold).powi(2)).sum::<f64>() / hold_times.len() as f64;
            variance.sqrt()
        } else { 0.0 };

        let outlier_ratio = hold_times.iter()
            .filter(|&&h| std_hold > 0.0 && (h - mean_hold).abs() / std_hold > 3.0)
            .count() as f64 / hold_times.len() as f64;
        score *= 1.0 - outlier_ratio * 0.5;

        // Penalize too short/long duration
        if duration < 1.0 || duration > 60.0 {
            score *= 0.7;
        }

        score.clamp(0.0, 1.0)
    }

    /// Assess overall profile quality (0-1)
    pub fn assess_profile_quality(&self, profile: &KeystrokeProfile) -> f64 {
        if profile.samples.is_empty() {
            return 0.0;
        }

        let sample_quality: f64 = profile.samples.iter().map(|s| s.quality).sum::<f64>() / profile.samples.len() as f64;
        let sample_count_factor = (profile.sample_count as f64 / 10.0).min(1.0);
        let consistency_factor = profile.statistics.consistency;

        (sample_quality * 0.4 + sample_count_factor * 0.3 + consistency_factor * 0.3).min(1.0)
    }
}

impl Default for ProfileManager {
    fn default() -> Self {
        Self::new()
    }
}
