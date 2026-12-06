#[cfg(test)]
mod profile_tests {
    use crate::types::*;
    use crate::profile::ProfileManager;
    use crate::analyzer::KeystrokeAnalyzer;

    fn create_test_sequence(user_id: &str, text: &str, hold_time: u64, flight_time: u64) -> KeystrokeSequence {
        let mut events = Vec::new();
        let mut timestamp = 1000u64;
        
        for ch in text.chars() {
            events.push(KeystrokeEvent {
                key: ch.to_string(),
                code: format!("Key{}", ch.to_uppercase()),
                r#type: KeyEventType::Keydown,
                timestamp,
                target_id: None,
            });
            timestamp += hold_time;
            events.push(KeystrokeEvent {
                key: ch.to_string(),
                code: format!("Key{}", ch.to_uppercase()),
                r#type: KeyEventType::Keyup,
                timestamp,
                target_id: None,
            });
            timestamp += flight_time;
        }
        
        KeystrokeSequence {
            user_id: user_id.to_string(),
            session_id: uuid::Uuid::new_v4().to_string(),
            typed_text: text.to_string(),
            target_text: text.to_string(),
            events,
            timings: vec![],
            start_time: 1000,
            end_time: timestamp,
            metadata: SequenceMetadata {
                user_agent: "test".to_string(),
                screen_resolution: "1920x1080".to_string(),
                keyboard_layout: Some("en-US".to_string()),
                device_type: DeviceType::Desktop,
                input_type: InputType::Text,
            },
        }
    }

    fn create_test_sequences(user_id: &str, texts: &[&str], hold_time: u64, flight_time: u64) -> Vec<KeystrokeSequence> {
        texts.iter().enumerate().map(|(i, text)| {
            create_test_sequence(&format!("{}_seq{}", user_id, i), text, hold_time, flight_time)
        }).collect()
    }

    #[test]
    fn test_create_profile() {
        let manager = ProfileManager::new();
        let analyzer = KeystrokeAnalyzer::new();
        let sequences = create_test_sequences("user1", &["hello", "world", "test", "rust", "code"], 80, 70);
        
        let profile = manager.create_profile("user1", &sequences).unwrap();
        
        assert_eq!(profile.user_id, "user1");
        assert_eq!(profile.sample_count, 5);
        let quality = analyzer.assess_profile_quality(&profile);
        assert!(quality > 0.0);
        assert!(profile.statistics.consistency >= 0.0);
        assert!(profile.statistics.typing_speed > 0.0);
    }

    #[test]
    fn test_create_profile_insufficient_samples() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user2", &["hello"], 80, 70);
        
        let result = manager.create_profile("user2", &sequences);
        assert!(result.is_err());
    }

    #[test]
    fn test_profile_quality_assessment() {
        let manager = ProfileManager::new();
        let analyzer = KeystrokeAnalyzer::new();
        
        // High quality sequences
        let good_sequences = create_test_sequences("user3", &["hello", "world", "test", "rust", "code", "data", "model", "train"], 80, 70);
        let profile = manager.create_profile("user3", &good_sequences).unwrap();
        
        let quality = analyzer.assess_profile_quality(&profile);
        assert!(quality > 0.5); // Should be reasonably high quality
        
        let warnings = analyzer.check_profile_warnings(&profile);
        assert!(warnings.is_empty() || warnings.len() <= 2);
    }

    #[test]
    fn test_update_profile() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user4", &["hello", "world", "test", "rust", "code"], 80, 70);
        let profile = manager.create_profile("user4", &sequences).unwrap();
        
        // Add new sequences
        let new_sequences = create_test_sequences("user4", &["data", "model", "train", "test", "code"], 80, 70);
        
        let (updated_profile, _quality, changed) = manager.update_profile("user4", &new_sequences, &profile).unwrap();
        
        assert!(changed);
        assert!(updated_profile.sample_count > profile.sample_count);
        assert!(updated_profile.version == profile.version + 1);
    }

    #[test]
    fn test_update_profile_low_quality_rejected() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user5", &["hello", "world", "test", "rust", "code"], 80, 70);
        let profile = manager.create_profile("user5", &sequences).unwrap();
        
        // Add low quality sequences (very short hold times)
        let bad_sequences = create_test_sequences("user5", &["a", "b", "c", "d", "e"], 1, 1);
        
        let (updated_profile, _quality, changed) = manager.update_profile("user5", &bad_sequences, &profile).unwrap();
        
        // Low quality sequences should be rejected
        assert!(!changed);
        assert_eq!(updated_profile.sample_count, profile.sample_count);
        assert_eq!(updated_profile.version, profile.version);
    }

    #[test]
    fn test_update_profile_ignores_already_recorded_sequences() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user5", &["hello", "world", "test", "rust", "code"], 80, 70);
        let profile = manager.create_profile("user5", &sequences).unwrap();

        let (updated, _, changed) = manager.update_profile("user5", &sequences, &profile).unwrap();

        assert!(!changed);
        assert_eq!(updated.version, profile.version);
        assert_eq!(updated.sample_count, profile.sample_count);
    }

    #[test]
    fn test_compute_profile_statistics() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user6", &["hello", "world", "test", "rust", "code"], 100, 50);
        let profile = manager.create_profile("user6", &sequences).unwrap();
        
        // Check hold time statistics
        assert!(!profile.statistics.hold_times.is_empty());
        for stat in &profile.statistics.hold_times {
            assert!(stat.mean > 0.0);
            assert!(stat.count > 0);
        }
        
        // Check digraph statistics
        assert!(!profile.statistics.flight_times.is_empty() || !profile.statistics.press_press_times.is_empty());
    }

    #[test]
    fn test_profile_warnings_low_samples() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user7", &["hello", "world", "test", "rust", "code"], 80, 70);
        let profile = manager.create_profile("user7", &sequences).unwrap();
        
        let analyzer = KeystrokeAnalyzer::new();
        let warnings = analyzer.check_profile_warnings(&profile);
        
        // With 5 samples, some keys may have < 3 samples, triggering "Keys with insufficient samples"
        assert!(warnings.iter().any(|w| w.contains("Keys with insufficient samples")));
    }

    #[test]
    fn test_profile_version_increments() {
        let manager = ProfileManager::new();
        let sequences = create_test_sequences("user8", &["hello", "world", "test", "rust", "code"], 80, 70);
        let profile = manager.create_profile("user8", &sequences).unwrap();
        
        assert_eq!(profile.version, 1);
        
        let new_sequences = create_test_sequences("user8", &["data", "model"], 80, 70);
        let (updated_profile, _, _) = manager.update_profile("user8", &new_sequences, &profile).unwrap();
        
        assert_eq!(updated_profile.version, 2);
    }
}
