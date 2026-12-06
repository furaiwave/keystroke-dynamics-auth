//! Shared types for the keystroke processor
//! Must match the TypeScript types in @keystroke-auth/shared

use serde::{Deserialize, Serialize};

/// Keystroke event from the client
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystrokeEvent {
    pub key: String,
    pub code: String,
    pub r#type: KeyEventType,
    pub timestamp: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeyEventType {
    Keydown,
    Keyup,
}

/// Calculated timing for a single key
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyTiming {
    pub key: String,
    pub hold_time: f64,
    pub flight_time: f64,
    pub press_press_time: f64,
    pub release_release_time: f64,
}

/// Complete keystroke sequence for analysis
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystrokeSequence {
    pub user_id: String,
    pub session_id: String,
    pub typed_text: String,
    pub target_text: String,
    pub events: Vec<KeystrokeEvent>,
    pub timings: Vec<KeyTiming>,
    pub start_time: u64,
    pub end_time: u64,
    pub metadata: SequenceMetadata,
}

impl KeystrokeSequence {
    pub fn duration_seconds(&self) -> anyhow::Result<f64> {
        self.end_time.checked_sub(self.start_time)
            .map(|duration| duration as f64 / 1000.0)
            .ok_or_else(|| anyhow::anyhow!("Sequence end time precedes start time"))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SequenceMetadata {
    pub user_agent: String,
    pub screen_resolution: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyboard_layout: Option<String>,
    pub device_type: DeviceType,
    pub input_type: InputType,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceType {
    Desktop,
    Mobile,
    Tablet,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InputType {
    Password,
    Text,
    Email,
    Free,
}

/// User's keystroke profile built from multiple samples
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystrokeProfile {
    pub user_id: String,
    pub version: u32,
    pub samples: Vec<KeystrokeSample>,
    pub statistics: ProfileStatistics,
    pub created_at: u64,
    pub updated_at: u64,
    pub sample_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystrokeSample {
    pub sequence_id: String,
    pub typed_text: String,
    pub timings: Vec<KeyTiming>,
    pub quality: f64,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProfileStatistics {
    pub hold_times: Vec<KeyStatistic>,
    pub flight_times: Vec<DigraphStatistic>,
    pub press_press_times: Vec<DigraphStatistic>,
    pub release_release_times: Vec<DigraphStatistic>,
    pub typing_speed: f64,
    pub consistency: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyStatistic {
    pub key: String,
    pub mean: f64,
    pub std_dev: f64,
    pub min: f64,
    pub max: f64,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DigraphStatistic {
    pub digraph: String,
    pub mean: f64,
    pub std_dev: f64,
    pub min: f64,
    pub max: f64,
    pub count: usize,
}

/// Authentication details returned after verification
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthDetails {
    pub hold_time_score: f64,
    pub flight_time_score: f64,
    pub press_press_score: f64,
    pub release_release_score: f64,
    pub overall_similarity: f64,
    pub anomaly_flags: Vec<AnomalyFlag>,
    pub compared_samples: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnomalyFlag {
    pub r#type: AnomalyType,
    pub severity: AnomalySeverity,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub affected_keys: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnomalyType {
    TimingDeviation,
    SpeedChange,
    PatternMismatch,
    InsufficientData,
    ReplaySuspected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnomalySeverity {
    Low,
    Medium,
    High,
}

/// Statistics for a single sequence
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SequenceStatistics {
    pub total_keys: usize,
    pub unique_keys: usize,
    pub avg_hold_time: f64,
    pub avg_flight_time: f64,
    pub typing_speed: f64,
    pub rhythm_consistency: f64,
}

/// Verification decision
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VerificationDecision {
    Accept,
    Reject,
    Challenge,
}

// ============================================
// HTTP API Types (Gateway ↔ Processor)
// ============================================

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
pub enum ProcessorPayload {
    #[serde(rename = "enroll")]
    Enroll(Box<EnrollPayload>),
    #[serde(rename = "verify")]
    Verify(Box<VerifyPayload>),
    #[serde(rename = "analyze")]
    Analyze(Box<AnalyzePayload>),
    #[serde(rename = "update_profile")]
    UpdateProfile(Box<UpdateProfilePayload>),
}

#[derive(Debug, Deserialize)]
pub struct ProcessorRequest {
    pub id: String,
    #[serde(flatten)]
    pub payload: ProcessorPayload,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type")]
pub enum ProcessorResult {
    #[serde(rename = "enroll")]
    Enroll(EnrollResult),
    #[serde(rename = "verify")]
    Verify(VerifyResult),
    #[serde(rename = "analyze")]
    Analyze(AnalyzeResult),
    #[serde(rename = "update_profile")]
    UpdateProfile(UpdateProfileResult),
}

#[derive(Debug, Serialize)]
pub struct ProcessorResponse {
    pub id: String,
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<ProcessorResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

// Payload types
#[derive(Debug, Deserialize)]
pub struct EnrollPayload {
    pub user_id: String,
    pub sequences: Vec<KeystrokeSequence>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
pub struct VerifyPayload {
    pub user_id: String,
    pub sequence: KeystrokeSequence,
    pub profile: KeystrokeProfile,
    pub threshold: f64,
}

#[derive(Debug, Deserialize)]
pub struct AnalyzePayload {
    pub sequence: KeystrokeSequence,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfilePayload {
    pub user_id: String,
    pub new_sequences: Vec<KeystrokeSequence>,
    pub current_profile: KeystrokeProfile,
}

// Result types
#[derive(Debug, Serialize)]
pub struct EnrollResult {
    pub profile: KeystrokeProfile,
    pub quality_score: f64,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct VerifyResult {
    pub score: f64,
    pub decision: VerificationDecision,
    pub details: AuthDetails,
}

#[derive(Debug, Serialize)]
pub struct AnalyzeResult {
    pub timings: Vec<KeyTiming>,
    pub statistics: SequenceStatistics,
    pub anomalies: Vec<AnomalyFlag>,
}

#[derive(Debug, Serialize)]
pub struct UpdateProfileResult {
    pub profile: KeystrokeProfile,
    pub quality_score: f64,
    pub changed: bool,
}

// ============================================
// Configuration
// ============================================

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct ProcessorConfig {
    pub min_hold_time: f64,
    pub max_hold_time: f64,
    pub min_flight_time: f64,
    pub max_flight_time: f64,
    pub min_samples_for_enrollment: usize,
    pub default_threshold: f64,
    pub challenge_threshold: f64,
}

impl Default for ProcessorConfig {
    fn default() -> Self {
        Self {
            min_hold_time: 10.0,
            max_hold_time: 2000.0,
            min_flight_time: -500.0,
            max_flight_time: 3000.0,
            min_samples_for_enrollment: 5,
            default_threshold: 0.75,
            challenge_threshold: 0.6,
        }
    }
}