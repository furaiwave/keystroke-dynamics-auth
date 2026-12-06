//! Keystroke sequence analyzer

use std::collections::HashMap;

use anyhow::Result;

use crate::types::*;

pub struct KeystrokeAnalyzer {
    min_hold_time: f64,
    max_hold_time: f64,
    min_flight_time: f64,
    max_flight_time: f64,
}

impl KeystrokeAnalyzer {
    pub fn new() -> Self {
        Self {
            min_hold_time: 10.0,    // 10ms minimum
            max_hold_time: 2000.0,  // 2s maximum
            min_flight_time: -500.0, // Allow negative (overlap)
            max_flight_time: 3000.0, // 3s maximum
        }
    }

    /// Extract key timings from raw keystroke events
    pub fn extract_timings(&self, events: &[KeystrokeEvent]) -> Result<Vec<KeyTiming>> {
        let mut sorted: Vec<_> = events.iter().collect();
        sorted.sort_by_key(|event| event.timestamp);
        let mut pressed = HashMap::new();
        let mut pairs = Vec::new();

        for event in sorted {
            let identity = if event.code.is_empty() { &event.key } else { &event.code };
            match event.r#type {
                KeyEventType::Keydown => {
                    pressed.entry(identity).or_insert(event);
                }
                KeyEventType::Keyup => {
                    if let Some(down) = pressed.remove(identity) {
                        let hold = (event.timestamp - down.timestamp) as f64;
                        if (self.min_hold_time..=self.max_hold_time).contains(&hold) {
                            pairs.push((down, event));
                        }
                    }
                }
            }
        }

        pairs.sort_by_key(|(down, _)| down.timestamp);
        Ok(pairs.iter().enumerate().map(|(index, &(down, up))| {
            let mut timing = KeyTiming {
                key: down.key.clone(),
                hold_time: (up.timestamp - down.timestamp) as f64,
                flight_time: 0.0,
                press_press_time: 0.0,
                release_release_time: 0.0,
            };
            if let Some(&(next_down, next_up)) = pairs.get(index + 1) {
                timing.flight_time = (next_down.timestamp as f64 - up.timestamp as f64)
                    .clamp(self.min_flight_time, self.max_flight_time);
                timing.press_press_time = (next_down.timestamp - down.timestamp) as f64;
                timing.release_release_time = next_up.timestamp as f64 - up.timestamp as f64;
            }
            timing
        }).collect())
    }

    /// Analyze a complete keystroke sequence
    pub fn analyze_sequence(&self, sequence: &KeystrokeSequence) -> Result<AnalyzeResult> {
        let timings = if sequence.timings.is_empty() {
            self.extract_timings(&sequence.events)?
        } else {
            sequence.timings.clone()
        };

        let statistics = self.compute_statistics(
            &timings, sequence.duration_seconds()?, sequence.typed_text.chars().count(),
        );
        let anomalies = self.detect_anomalies(&timings, &statistics);

        Ok(AnalyzeResult {
            timings,
            statistics,
            anomalies,
        })
    }

    /// Compute statistical measures for a sequence
    fn compute_statistics(&self, timings: &[KeyTiming], duration_secs: f64, text_length: usize) -> SequenceStatistics {
        if timings.is_empty() {
            return SequenceStatistics {
                total_keys: 0,
                unique_keys: 0,
                avg_hold_time: 0.0,
                avg_flight_time: 0.0,
                typing_speed: 0.0,
                rhythm_consistency: 0.0,
            };
        }

        let total_keys = timings.len();
        let unique_keys = timings.iter().map(|t| &t.key).collect::<std::collections::HashSet<_>>().len();

        let hold_times: Vec<f64> = timings.iter().map(|t| t.hold_time).collect();
        let flight_times: Vec<f64> = timings.iter().map(|t| t.flight_time).filter(|&f| f > 0.0).collect();
        let press_press_times: Vec<f64> = timings.iter().map(|t| t.press_press_time).filter(|&p| p > 0.0).collect();

        let avg_hold_time = hold_times.iter().sum::<f64>() / hold_times.len() as f64;
        let avg_flight_time = if flight_times.is_empty() { 0.0 } else { flight_times.iter().sum::<f64>() / flight_times.len() as f64 };

        // Typing speed in characters per minute
        let typing_speed = if duration_secs > 0.0 {
            (text_length as f64 / duration_secs) * 60.0
        } else {
            0.0
        };

        // Rhythm consistency: inverse of coefficient of variation for press-press times
        let rhythm_consistency = if press_press_times.len() > 1 {
            let mean = press_press_times.iter().sum::<f64>() / press_press_times.len() as f64;
            let variance = press_press_times.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / press_press_times.len() as f64;
            let std_dev = variance.sqrt();
            if mean > 0.0 {
                1.0 / (1.0 + std_dev / mean) // 0-1 scale, higher = more consistent
            } else {
                0.0
            }
        } else {
            0.5
        };

        SequenceStatistics {
            total_keys,
            unique_keys,
            avg_hold_time,
            avg_flight_time,
            typing_speed,
            rhythm_consistency,
        }
    }

    /// Detect anomalies in keystroke patterns
    fn detect_anomalies(&self, timings: &[KeyTiming], stats: &SequenceStatistics) -> Vec<AnomalyFlag> {
        let mut anomalies = Vec::new();

        if timings.is_empty() {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::InsufficientData,
                severity: AnomalySeverity::High,
                description: "No valid keystroke timings extracted".to_string(),
                affected_keys: None,
            });
            return anomalies;
        }

        // Check for timing deviations (outliers)
        let hold_times: Vec<f64> = timings.iter().map(|t| t.hold_time).collect();
        let mean_hold = hold_times.iter().sum::<f64>() / hold_times.len() as f64;
        let std_hold = if hold_times.len() > 1 {
            let variance = hold_times.iter().map(|&x| (x - mean_hold).powi(2)).sum::<f64>() / hold_times.len() as f64;
            variance.sqrt()
        } else { 0.0 };

        for timing in timings {
            let z_score = if std_hold > 0.0 { (timing.hold_time - mean_hold).abs() / std_hold } else { 0.0 };
            if z_score > 3.0 {
                anomalies.push(AnomalyFlag {
                    r#type: AnomalyType::TimingDeviation,
                    severity: if z_score > 5.0 { AnomalySeverity::High } else { AnomalySeverity::Medium },
                    description: format!("Hold time outlier for key '{}': {:.1}ms (z-score: {:.1})", timing.key, timing.hold_time, z_score),
                    affected_keys: Some(vec![timing.key.clone()]),
                });
            }
        }

        // Check for speed changes
        if stats.typing_speed > 400.0 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::SpeedChange,
                severity: AnomalySeverity::Medium,
                description: format!("Unusually high typing speed: {:.0} CPM", stats.typing_speed),
                affected_keys: None,
            });
        } else if stats.typing_speed < 30.0 && stats.total_keys > 10 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::SpeedChange,
                severity: AnomalySeverity::Low,
                description: format!("Unusually low typing speed: {:.0} CPM", stats.typing_speed),
                affected_keys: None,
            });
        }

        // Check rhythm consistency
        if stats.rhythm_consistency < 0.3 && stats.total_keys > 5 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::PatternMismatch,
                severity: AnomalySeverity::Medium,
                description: format!("Low rhythm consistency: {:.2}", stats.rhythm_consistency),
                affected_keys: None,
            });
        }

        // Check for potential replay attacks (too perfect timing)
        if stats.rhythm_consistency > 0.98 && stats.total_keys > 10 {
            anomalies.push(AnomalyFlag {
                r#type: AnomalyType::ReplaySuspected,
                severity: AnomalySeverity::High,
                description: "Suspiciously consistent timing pattern - possible replay attack".to_string(),
                affected_keys: None,
            });
        }

        anomalies
    }

    /// Assess overall quality of a profile (0-1)
    pub fn assess_profile_quality(&self, profile: &KeystrokeProfile) -> f64 {
        if profile.samples.is_empty() {
            return 0.0;
        }

        let sample_quality: f64 = profile.samples.iter().map(|s| s.quality).sum::<f64>() / profile.samples.len() as f64;
        let sample_count_factor = (profile.sample_count as f64 / 10.0).min(1.0); // Max quality at 10+ samples
        let consistency_factor = profile.statistics.consistency;

        (sample_quality * 0.4 + sample_count_factor * 0.3 + consistency_factor * 0.3).min(1.0)
    }

    /// Check for profile warnings
    pub fn check_profile_warnings(&self, profile: &KeystrokeProfile) -> Vec<String> {
        let mut warnings = Vec::new();

        if profile.sample_count < 5 {
            warnings.push(format!("Low sample count: {} (recommended: 10+)", profile.sample_count));
        }

        if profile.statistics.consistency < 0.5 {
            warnings.push(format!("Low consistency score: {:.2}", profile.statistics.consistency));
        }

        if profile.statistics.typing_speed < 50.0 {
            warnings.push(format!("Low typing speed: {:.0} CPM", profile.statistics.typing_speed));
        }

        // Check for keys with insufficient data
        let keys_with_few_samples: Vec<_> = profile.statistics.hold_times.iter()
            .filter(|s| s.count < 3)
            .map(|s| s.key.clone())
            .collect();
        if !keys_with_few_samples.is_empty() {
            warnings.push(format!("Keys with insufficient samples: {}", keys_with_few_samples.join(", ")));
        }

        warnings
    }
}

impl Default for KeystrokeAnalyzer {
    fn default() -> Self {
        Self::new()
    }
}
