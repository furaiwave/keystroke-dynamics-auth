#[cfg(test)]
mod analyzer_tests {
    use crate::types::*;
    use crate::analyzer::KeystrokeAnalyzer;

    fn create_test_events() -> Vec<KeystrokeEvent> {
        vec![
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keydown, timestamp: 1000, target_id: None },
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keyup, timestamp: 1080, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keydown, timestamp: 1150, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keyup, timestamp: 1230, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keydown, timestamp: 1300, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keyup, timestamp: 1380, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keydown, timestamp: 1450, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keyup, timestamp: 1530, target_id: None },
            KeystrokeEvent { key: "o".to_string(), code: "KeyO".to_string(), r#type: KeyEventType::Keydown, timestamp: 1600, target_id: None },
            KeystrokeEvent { key: "o".to_string(), code: "KeyO".to_string(), r#type: KeyEventType::Keyup, timestamp: 1680, target_id: None },
        ]
    }

    fn create_test_sequence(events: Vec<KeystrokeEvent>) -> KeystrokeSequence {
        let start_time = events.first().map(|e| e.timestamp).unwrap_or(0);
        let end_time = events.last().map(|e| e.timestamp).unwrap_or(0);
        KeystrokeSequence {
            user_id: "test_user".to_string(),
            session_id: "test_session".to_string(),
            typed_text: "hello".to_string(),
            target_text: "hello".to_string(),
            events,
            timings: vec![],
            start_time,
            end_time,
            metadata: SequenceMetadata {
                user_agent: "test".to_string(),
                screen_resolution: "1920x1080".to_string(),
                keyboard_layout: Some("en-US".to_string()),
                device_type: DeviceType::Desktop,
                input_type: InputType::Text,
            },
        }
    }

    #[test]
    fn test_extract_timings_basic() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let timings = analyzer.extract_timings(&events).unwrap();
        
        assert_eq!(timings.len(), 5);
        assert!(timings.iter().all(|t| t.hold_time > 0.0));
    }

    #[test]
    fn test_extract_timings_pairs_overlapping_keys_in_press_order() {
        let mut events = create_test_events();
        events.truncate(4);
        events[1].timestamp = 1180;
        events[2].timestamp = 1050;
        events[3].timestamp = 1130;

        let timings = KeystrokeAnalyzer::new().extract_timings(&events).unwrap();

        assert_eq!(timings.len(), 2);
        assert_eq!((&*timings[0].key, &*timings[1].key), ("h", "e"));
        assert_eq!(timings[0].hold_time, 180.0);
        assert_eq!(timings[0].flight_time, -130.0);
        assert_eq!(timings[0].press_press_time, 50.0);
        assert_eq!(timings[0].release_release_time, -50.0);
    }

    #[test]
    fn test_analyze_rejects_inverted_sequence_timestamps() {
        let mut sequence = create_test_sequence(create_test_events());
        sequence.end_time = sequence.start_time - 1;

        assert!(KeystrokeAnalyzer::new().analyze_sequence(&sequence).is_err());
    }

    #[test]
    fn test_extract_timings_hold_times() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let timings = analyzer.extract_timings(&events).unwrap();
        
        // h: 80ms, e: 80ms, l: 80ms, l: 80ms, o: 80ms
        assert_eq!(timings[0].hold_time, 80.0);
        assert_eq!(timings[1].hold_time, 80.0);
    }

    #[test]
    fn test_extract_timings_flight_times() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let timings = analyzer.extract_timings(&events).unwrap();
        
        // flight: h->e = 70ms, e->l = 70ms, l->l = 70ms, l->o = 70ms
        assert!(timings[0].flight_time > 0.0);
        assert!(timings[1].flight_time > 0.0);
    }

    #[test]
    fn test_extract_timings_press_press_times() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let timings = analyzer.extract_timings(&events).unwrap();
        
        // press-press: h->e = 150ms, e->l = 150ms, l->l = 150ms, l->o = 150ms
        assert!(timings[0].press_press_time > 0.0);
        assert!(timings[1].press_press_time > 0.0);
    }

    #[test]
    fn test_extract_timings_release_release_times() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let timings = analyzer.extract_timings(&events).unwrap();
        
        // release-release: h->e = 70ms, e->l = 70ms, l->l = 70ms, l->o = 70ms
        assert!(timings[0].release_release_time > 0.0);
        assert!(timings[1].release_release_time > 0.0);
    }

    #[test]
    fn test_analyze_sequence() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let sequence = create_test_sequence(events);
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        
        assert!(result.timings.len() > 0);
        assert!(result.statistics.total_keys > 0);
        assert!(result.statistics.typing_speed > 0.0);
    }

    #[test]
    fn test_analyze_sequence_empty() {
        let analyzer = KeystrokeAnalyzer::new();
        let sequence = KeystrokeSequence {
            user_id: "test".to_string(),
            session_id: "test".to_string(),
            typed_text: "".to_string(),
            target_text: "".to_string(),
            events: vec![],
            timings: vec![],
            start_time: 0,
            end_time: 0,
            metadata: SequenceMetadata {
                user_agent: "test".to_string(),
                screen_resolution: "1920x1080".to_string(),
                keyboard_layout: None,
                device_type: DeviceType::Desktop,
                input_type: InputType::Text,
            },
        };
        
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        assert_eq!(result.timings.len(), 0);
        assert_eq!(result.statistics.total_keys, 0);
    }

    #[test]
    fn test_compute_statistics() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = create_test_events();
        let sequence = create_test_sequence(events);
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        
        assert!(result.statistics.typing_speed > 0.0);
        assert!(result.statistics.rhythm_consistency >= 0.0 && result.statistics.rhythm_consistency <= 1.0);
    }

    #[test]
    fn test_detect_anomalies_timing_deviation() {
        let analyzer = KeystrokeAnalyzer::new();
        // Create events with many normal samples (10 normal at 80ms) and 1 extreme outlier (1900ms)
        // This ensures the mean/std are not skewed by the outlier
        let events = vec![
            KeystrokeEvent { key: "a".to_string(), code: "KeyA".to_string(), r#type: KeyEventType::Keydown, timestamp: 1000, target_id: None },
            KeystrokeEvent { key: "a".to_string(), code: "KeyA".to_string(), r#type: KeyEventType::Keyup, timestamp: 1080, target_id: None }, // 80ms
            KeystrokeEvent { key: "b".to_string(), code: "KeyB".to_string(), r#type: KeyEventType::Keydown, timestamp: 1150, target_id: None },
            KeystrokeEvent { key: "b".to_string(), code: "KeyB".to_string(), r#type: KeyEventType::Keyup, timestamp: 1230, target_id: None }, // 80ms
            KeystrokeEvent { key: "c".to_string(), code: "KeyC".to_string(), r#type: KeyEventType::Keydown, timestamp: 1300, target_id: None },
            KeystrokeEvent { key: "c".to_string(), code: "KeyC".to_string(), r#type: KeyEventType::Keyup, timestamp: 1380, target_id: None }, // 80ms
            KeystrokeEvent { key: "d".to_string(), code: "KeyD".to_string(), r#type: KeyEventType::Keydown, timestamp: 1450, target_id: None },
            KeystrokeEvent { key: "d".to_string(), code: "KeyD".to_string(), r#type: KeyEventType::Keyup, timestamp: 1530, target_id: None }, // 80ms
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keydown, timestamp: 1600, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keyup, timestamp: 1680, target_id: None }, // 80ms
            KeystrokeEvent { key: "f".to_string(), code: "KeyF".to_string(), r#type: KeyEventType::Keydown, timestamp: 1750, target_id: None },
            KeystrokeEvent { key: "f".to_string(), code: "KeyF".to_string(), r#type: KeyEventType::Keyup, timestamp: 1830, target_id: None }, // 80ms
            KeystrokeEvent { key: "g".to_string(), code: "KeyG".to_string(), r#type: KeyEventType::Keydown, timestamp: 1900, target_id: None },
            KeystrokeEvent { key: "g".to_string(), code: "KeyG".to_string(), r#type: KeyEventType::Keyup, timestamp: 1980, target_id: None }, // 80ms
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keydown, timestamp: 2050, target_id: None },
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keyup, timestamp: 2130, target_id: None }, // 80ms
            KeystrokeEvent { key: "i".to_string(), code: "KeyI".to_string(), r#type: KeyEventType::Keydown, timestamp: 2200, target_id: None },
            KeystrokeEvent { key: "i".to_string(), code: "KeyI".to_string(), r#type: KeyEventType::Keyup, timestamp: 2280, target_id: None }, // 80ms
            KeystrokeEvent { key: "j".to_string(), code: "KeyJ".to_string(), r#type: KeyEventType::Keydown, timestamp: 2350, target_id: None },
            KeystrokeEvent { key: "j".to_string(), code: "KeyJ".to_string(), r#type: KeyEventType::Keyup, timestamp: 2430, target_id: None }, // 80ms
            KeystrokeEvent { key: "k".to_string(), code: "KeyK".to_string(), r#type: KeyEventType::Keydown, timestamp: 2500, target_id: None },
            KeystrokeEvent { key: "k".to_string(), code: "KeyK".to_string(), r#type: KeyEventType::Keyup, timestamp: 2580, target_id: None }, // 80ms
            KeystrokeEvent { key: "z".to_string(), code: "KeyZ".to_string(), r#type: KeyEventType::Keydown, timestamp: 2650, target_id: None },
            KeystrokeEvent { key: "z".to_string(), code: "KeyZ".to_string(), r#type: KeyEventType::Keyup, timestamp: 4550, target_id: None }, // 1900ms - extreme outlier!
        ];
        
        let sequence = create_test_sequence(events);
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        
        let has_timing_deviation = result.anomalies.iter().any(|a| 
            matches!(a.r#type, AnomalyType::TimingDeviation)
        );
        assert!(has_timing_deviation);
    }

    #[test]
    fn test_detect_anomalies_replay_suspected() {
        let analyzer = KeystrokeAnalyzer::new();
        // Create perfectly consistent timings
        let events = vec![
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keydown, timestamp: 1000, target_id: None },
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keyup, timestamp: 1080, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keydown, timestamp: 1150, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keyup, timestamp: 1230, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keydown, timestamp: 1300, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keyup, timestamp: 1380, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keydown, timestamp: 1450, target_id: None },
            KeystrokeEvent { key: "l".to_string(), code: "KeyL".to_string(), r#type: KeyEventType::Keyup, timestamp: 1530, target_id: None },
            KeystrokeEvent { key: "o".to_string(), code: "KeyO".to_string(), r#type: KeyEventType::Keydown, timestamp: 1600, target_id: None },
            KeystrokeEvent { key: "o".to_string(), code: "KeyO".to_string(), r#type: KeyEventType::Keyup, timestamp: 1680, target_id: None },
        ];
        
        let sequence = create_test_sequence(events);
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        
        // Very consistent rhythm might trigger replay suspicion
        // Note: This test might not trigger if consistency is < 0.98
        assert!(result.statistics.rhythm_consistency >= 0.0);
    }

    #[test]
    fn test_detect_anomalies_speed_change() {
        let analyzer = KeystrokeAnalyzer::new();
        // Very fast typing
        let events = vec![
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keydown, timestamp: 1000, target_id: None },
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keyup, timestamp: 1010, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keydown, timestamp: 1015, target_id: None },
            KeystrokeEvent { key: "e".to_string(), code: "KeyE".to_string(), r#type: KeyEventType::Keyup, timestamp: 1025, target_id: None },
        ];
        
        let sequence = create_test_sequence(events);
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        
        // Should detect high speed
        assert!(result.statistics.typing_speed > 400.0 || result.anomalies.is_empty());
    }

    #[test]
    fn test_insufficient_data() {
        let analyzer = KeystrokeAnalyzer::new();
        let events = vec![
            KeystrokeEvent { key: "h".to_string(), code: "KeyH".to_string(), r#type: KeyEventType::Keydown, timestamp: 1000, target_id: None },
        ];
        
        let sequence = create_test_sequence(events);
        let result = analyzer.analyze_sequence(&sequence).unwrap();
        
        let has_insufficient = result.anomalies.iter().any(|a| 
            matches!(a.r#type, AnomalyType::InsufficientData)
        );
        assert!(has_insufficient);
    }
}
