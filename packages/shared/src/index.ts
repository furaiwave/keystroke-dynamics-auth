/**
 * Shared types for Keystroke Dynamics Authentication System
 * Used by frontend, gateway, and Rust processor
 */

// ============================================
// Keystroke Events & Timing
// ============================================

export interface KeystrokeEvent {
  key: string;
  code: string;
  type: 'keydown' | 'keyup';
  timestamp: number; // Unix timestamp in milliseconds
  targetId?: string; // Input element identifier
}

export interface KeyTiming {
  key: string;
  holdTime: number;        // Key press duration (keydown to keyup)
  flightTime: number;      // Time between this keyup and next keydown
  pressPressTime: number;  // Time between consecutive keydowns
  releaseReleaseTime: number; // Time between consecutive keyups
}

export interface KeystrokeSequence {
  userId: string;
  sessionId: string;
  typedText: string;
  targetText: string;      // Expected text (for verification)
  events: KeystrokeEvent[];
  timings: KeyTiming[];
  startTime: number;
  endTime: number;
  metadata: SequenceMetadata;
}

export interface SequenceMetadata {
  userAgent: string;
  screenResolution: string;
  keyboardLayout?: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  inputType: 'password' | 'text' | 'email' | 'free';
}

// ============================================
// User & Authentication
// ============================================

export interface User {
  id: string;
  email: string;
  username: string;
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
  isActive: boolean;
  keystrokeProfile?: KeystrokeProfile;
  settings: UserSettings;
}

export interface UserSettings {
  authenticationMode: string; // 'keystroke-only' | 'keystroke+password' | 'adaptive'
  sensitivity: string; // 'low' | 'medium' | 'high'
  requireReenrollment: boolean;
  maxFailedAttempts: number;
}

export interface KeystrokeProfile {
  userId: string;
  version: number;
  samples: KeystrokeSample[];
  statistics: ProfileStatistics;
  createdAt: number;
  updatedAt: number;
  sampleCount: number;
  qualityScore: number; // 0-1 overall profile quality score
}

export interface KeystrokeSample {
  sequenceId: string;
  typedText: string;
  timings: KeyTiming[];
  quality: number; // 0-1 quality score
  timestamp: number;
}

export interface ProfileStatistics {
  // Hold time statistics per key
  holdTimes: KeyStatistic[];
  // Flight time statistics per digraph
  flightTimes: DigraphStatistic[];
  // Press-press times
  pressPressTimes: DigraphStatistic[];
  // Release-release times
  releaseReleaseTimes: DigraphStatistic[];
  // Overall typing speed (chars per minute)
  typingSpeed: number;
  // Consistency score (0-1)
  consistency: number;
}

export interface KeyStatistic {
  key: string;
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  count: number;
}

export interface DigraphStatistic {
  digraph: string; // e.g., "th", "he", "in"
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  count: number;
}

// ============================================
// Authentication Flow
// ============================================

export type AuthStage = 'enrollment' | 'verification' | 'continuous' | 're-enrollment';

export interface AuthRequest {
  userId: string;
  stage: AuthStage;
  sequence: KeystrokeSequence;
  challengeText?: string; // For verification stage
}

export interface AuthResponse {
  success: boolean;
  userId: string;
  stage: AuthStage;
  score: number; // 0-1 similarity score
  threshold: number;
  decision: 'accept' | 'reject' | 'challenge' | 'require_reenrollment';
  details: AuthDetails;
  sessionToken?: string;
  expiresAt?: number;
}

export interface AuthDetails {
  holdTimeScore: number;
  flightTimeScore: number;
  pressPressScore: number;
  releaseReleaseScore: number;
  overallSimilarity: number;
  anomalyFlags: AnomalyFlag[];
  comparedSamples: number;
}

export interface AnomalyFlag {
  type: 'timing_deviation' | 'speed_change' | 'pattern_mismatch' | 'insufficient_data' | 'replay_suspected';
  severity: 'low' | 'medium' | 'high';
  description: string;
  affectedKeys?: string[];
}

// ============================================
// Continuous Authentication
// ============================================

export interface ContinuousAuthSession {
  id: string;
  userId: string;
  startedAt: number;
  lastActivityAt: number;
  status: 'active' | 'suspended' | 'terminated' | 'expired' | 'challenged';
  riskScore: number; // 0-1, higher = more risky
  recentSequences: KeystrokeSequence[];
  verificationHistory: VerificationResult[];
}

export interface VerificationResult {
  timestamp: number;
  sequenceId: string;
  score: number;
  decision: VerificationDecision;
  riskContribution: number;
}

export interface ContinuousAuthConfig {
  verificationInterval: number; // ms
  minSequencesForDecision: number;
  riskThreshold: number;
  challengeThreshold: number;
  sessionTimeout: number; // ms
  maxRiskBeforeLockout: number;
}

// ============================================
// API Types
// ============================================

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiError;
  timestamp: number;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ============================================
// WebSocket Events (Gateway <-> Frontend)
// ============================================

export interface WsEventMap {
  // Client -> Gateway
  'auth:start': { userId: string; stage: AuthStage; challengeText?: string };
  'auth:keystroke': { sequenceId: string; event: KeystrokeEvent };
  'auth:end': { sequenceId: string; typedText: string };
  'auth:cancel': { sequenceId: string };
  'continuous:start': { userId: string; config?: Partial<ContinuousAuthConfig> };
  'continuous:stop': { sessionId: string };
  'continuous:keystroke': { sessionId: string; event: KeystrokeEvent };
  'profile:get': { userId: string };
  'profile:update': { userId: string; settings: Partial<UserSettings> };

  // Gateway -> Client
  'auth:result': AuthResponse;
  'auth:progress': { sequenceId: string; progress: number; message: string };
  'auth:challenge': { challengeText: string; reason: string };
  'continuous:status': { sessionId: string; status: ContinuousAuthSession['status']; riskScore: number };
  'continuous:verification': VerificationResult;
  'continuous:alert': { sessionId: string; level: 'warning' | 'critical'; message: string; actionRequired: boolean };
  'profile:data': { profile: KeystrokeProfile };
  'error': { code: string; message: string };
}

// ============================================
// Rust Processor Communication (Gateway <-> Processor)
// ============================================

export interface ProcessorRequest {
  id: string;
  type: 'enroll' | 'verify' | 'analyze' | 'update_profile';
  payload: EnrollPayload | VerifyPayload | AnalyzePayload | UpdateProfilePayload;
}

export interface EnrollPayload {
  userId: string;
  sequences: KeystrokeSequence[];
}

export interface VerifyPayload {
  userId: string;
  sequence: KeystrokeSequence;
  profile: KeystrokeProfile;
  threshold: number;
}

export interface AnalyzePayload {
  sequence: KeystrokeSequence;
}

export interface UpdateProfilePayload {
  userId: string;
  newSequences: KeystrokeSequence[];
  currentProfile: KeystrokeProfile;
}

export interface ProcessorResponse {
  id: string;
  success: boolean;
  result?: EnrollResult | VerifyResult | AnalyzeResult | UpdateProfileResult;
  error?: string;
}

export interface EnrollResult {
  profile: KeystrokeProfile;
  qualityScore: number;
  warnings: string[];
}

export type VerificationDecision = 'accept' | 'reject' | 'challenge' | 'require_reenrollment';

export interface VerifyResult {
  score: number;
  decision: VerificationDecision;
  details: AuthDetails;
}

export interface AnalyzeResult {
  timings: KeyTiming[];
  statistics: SequenceStatistics;
  anomalies: AnomalyFlag[];
}

export interface UpdateProfileResult {
  profile: KeystrokeProfile;
  qualityScore: number;
  changed: boolean;
}

export interface SequenceStatistics {
  totalKeys: number;
  uniqueKeys: number;
  avgHoldTime: number;
  avgFlightTime: number;
  typingSpeed: number; // CPM
  rhythmConsistency: number; // 0-1
}

// Additional processor communication types (flat structure for HTTP API)
export type ProcessorPayloadType = 'enroll' | 'verify' | 'analyze' | 'update_profile';

export interface BaseProcessorPayload {
  type: ProcessorPayloadType;
}

export interface EnrollPayload extends BaseProcessorPayload {
  type: 'enroll';
  userId: string;
  sequences: KeystrokeSequence[];
}

export interface VerifyPayload extends BaseProcessorPayload {
  type: 'verify';
  userId: string;
  sequence: KeystrokeSequence;
  profile: KeystrokeProfile;
  threshold: number;
}

export interface AnalyzePayload extends BaseProcessorPayload {
  type: 'analyze';
  sequence: KeystrokeSequence;
}

export interface UpdateProfilePayload extends BaseProcessorPayload {
  type: 'update_profile';
  userId: string;
  newSequences: KeystrokeSequence[];
  currentProfile: KeystrokeProfile;
}

export type ProcessorPayload = EnrollPayload | VerifyPayload | AnalyzePayload | UpdateProfilePayload;

export interface ProcessorRequest {
  id: string;
  type: ProcessorPayloadType;
  payload: ProcessorPayload;
}

export type ProcessorResultType = 'enroll' | 'verify' | 'analyze' | 'update_profile';

export interface BaseProcessorResult {
  type: ProcessorResultType;
}

export interface EnrollResult extends BaseProcessorResult {
  type: 'enroll';
  profile: KeystrokeProfile;
  qualityScore: number;
  warnings: string[];
}

export interface VerifyResult extends BaseProcessorResult {
  type: 'verify';
  score: number;
  decision: VerificationDecision;
  details: AuthDetails;
}

export interface AnalyzeResult extends BaseProcessorResult {
  type: 'analyze';
  timings: KeyTiming[];
  statistics: SequenceStatistics;
  anomalies: AnomalyFlag[];
}

export interface UpdateProfileResult extends BaseProcessorResult {
  type: 'update_profile';
  profile: KeystrokeProfile;
  qualityScore: number;
  changed: boolean;
}

export type ProcessorResult = EnrollResult | VerifyResult | AnalyzeResult | UpdateProfileResult;

export interface ProcessorResponse {
  id: string;
  success: boolean;
  result?: ProcessorResult;
  error?: string;
}

// ============================================
// Enrollment Flow
// ============================================

export interface EnrollmentStep {
  step: number;
  totalSteps: number;
  challengeText: string;
  instruction: string;
  minQuality: number;
}

export interface EnrollmentSession {
  id: string;
  userId: string;
  currentStep: number;
  totalSteps: number;
  completedSequences: KeystrokeSequence[];
  startedAt: number;
  status: 'in_progress' | 'completed' | 'failed' | 'cancelled';
  profile?: KeystrokeProfile;
}

// ============================================
// Admin / Analytics
// ============================================

export interface AuthAttempt {
  id: string;
  userId: string;
  timestamp: number;
  stage: AuthStage;
  success: boolean;
  score: number;
  decision: AuthResponse['decision'];
  ipAddress?: string;
  userAgent?: string;
  anomalyFlags: AnomalyFlag[];
}

export interface SystemStats {
  totalUsers: number;
  activeUsers: number;
  totalAuthAttempts: number;
  successRate: number;
  avgScore: number;
  falseAcceptRate: number;
  falseRejectRate: number;
  enrollmentsToday: number;
  verificationsToday: number;
}

// Type guards for WebSocket events
export type WsClientEvent = WsEventMap[keyof WsEventMap];
export type WsServerEvent = WsEventMap[keyof WsEventMap];

// Utility types
export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export type RequireAtLeastOne<T, Keys extends keyof T = keyof T> = Pick<T, Exclude<keyof T, Keys>> & {
  [K in Keys]-?: Required<Pick<T, K>> & Partial<Pick<T, Exclude<Keys, K>>>;
}[Keys];