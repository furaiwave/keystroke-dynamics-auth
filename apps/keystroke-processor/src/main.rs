//! Keystroke Dynamics Authentication Processor
//! High-performance Rust engine for keystroke pattern analysis
//! Runs as HTTP REST API server

use std::net::SocketAddr;
use std::sync::Arc;

use anyhow::Result;
use axum::{
    extract::{Extension, Json},
    http::StatusCode,
    response::Json as JsonResponse,
    routing::{get, post},
    Router,
};
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing::{error, info};

mod types;
mod analyzer;
mod profile;
mod verification;
mod statistics;

#[cfg(test)]
mod analyzer_tests;
#[cfg(test)]
mod profile_tests;
#[cfg(test)]
mod verification_tests;

use types::*;
use analyzer::KeystrokeAnalyzer;
use profile::ProfileManager;
use verification::Verifier;

#[derive(Clone)]
struct AppState {
    analyzer: Arc<KeystrokeAnalyzer>,
    profile_manager: Arc<ProfileManager>,
    verifier: Arc<Verifier>,
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    // Initialize logging
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .with_target(false)
        .init();

    info!("Starting Keystroke Dynamics Processor v{}", env!("CARGO_PKG_VERSION"));

    // Load configuration
    let config = ProcessorConfig::default();
    let port = std::env::var("PROCESSOR_PORT")
        .unwrap_or_else(|_| "8081".to_string())
        .parse::<u16>()?;

    // Initialize components
    let analyzer = Arc::new(KeystrokeAnalyzer::new());
    let profile_manager = Arc::new(ProfileManager::with_config(config.clone()));
    let verifier = Arc::new(Verifier::with_config(config));

    let state = AppState {
        analyzer,
        profile_manager,
        verifier,
    };

    // Build router
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/health", get(health_check))
        .route("/api/v1/analyze", post(analyze_sequence))
        .route("/api/v1/enroll", post(enroll_user))
        .route("/api/v1/verify", post(verify_sequence))
        .route("/api/v1/profile/update", post(update_profile))
        .layer(Extension(state))
        .layer(cors)
        .layer(TraceLayer::new_for_http());

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    info!("Processor listening on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}

async fn health_check() -> JsonResponse<serde_json::Value> {
    JsonResponse(serde_json::json!({
        "status": "healthy",
        "service": "keystroke-processor",
        "version": env!("CARGO_PKG_VERSION"),
        "timestamp": chrono::Utc::now().to_rfc3339(),
    }))
}

/// Analyze a keystroke sequence (extract timings, statistics, anomalies)
async fn analyze_sequence(
    Extension(state): Extension<AppState>,
    Json(request): Json<ProcessorRequest>,
) -> Result<JsonResponse<ProcessorResponse>, (StatusCode, JsonResponse<ProcessorResponse>)> {
    let id = request.id.clone();

    match request.payload {
        ProcessorPayload::Analyze(payload) => {
            match state.analyzer.analyze_sequence(&payload.sequence) {
                Ok(result) => Ok(JsonResponse(ProcessorResponse {
                    id,
                    success: true,
                    result: Some(ProcessorResult::Analyze(result)),
                    error: None,
                })),
                Err(e) => {
                    error!("Analysis failed for {}: {}", id, e);
                    Err((
                        StatusCode::UNPROCESSABLE_ENTITY,
                        JsonResponse(ProcessorResponse {
                            id,
                            success: false,
                            result: None,
                            error: Some(e.to_string()),
                        }),
                    ))
                }
            }
        }
        _ => Err((
            StatusCode::BAD_REQUEST,
            JsonResponse(ProcessorResponse {
                id,
                success: false,
                result: None,
                error: Some("Expected 'analyze' payload type".to_string()),
            }),
        )),
    }
}

/// Enroll a new user with multiple keystroke sequences
async fn enroll_user(
    Extension(state): Extension<AppState>,
    Json(request): Json<ProcessorRequest>,
) -> Result<JsonResponse<ProcessorResponse>, (StatusCode, JsonResponse<ProcessorResponse>)> {
    let id = request.id.clone();

    match request.payload {
        ProcessorPayload::Enroll(payload) => {
            match state.profile_manager.create_profile(&payload.user_id, &payload.sequences) {
                Ok(profile) => {
                    let quality = state.analyzer.assess_profile_quality(&profile);
                    let warnings = state.analyzer.check_profile_warnings(&profile);
                    Ok(JsonResponse(ProcessorResponse {
                        id,
                        success: true,
                        result: Some(ProcessorResult::Enroll(EnrollResult {
                            profile,
                            quality_score: quality,
                            warnings,
                        })),
                        error: None,
                    }))
                }
                Err(e) => {
                    error!("Enrollment failed for {}: {}", id, e);
                    Err((
                        StatusCode::UNPROCESSABLE_ENTITY,
                        JsonResponse(ProcessorResponse {
                            id,
                            success: false,
                            result: None,
                            error: Some(e.to_string()),
                        }),
                    ))
                }
            }
        }
        _ => Err((
            StatusCode::BAD_REQUEST,
            JsonResponse(ProcessorResponse {
                id,
                success: false,
                result: None,
                error: Some("Expected 'enroll' payload type".to_string()),
            }),
        )),
    }
}

/// Verify a keystroke sequence against a user profile
async fn verify_sequence(
    Extension(state): Extension<AppState>,
    Json(request): Json<ProcessorRequest>,
) -> Result<JsonResponse<ProcessorResponse>, (StatusCode, JsonResponse<ProcessorResponse>)> {
    let id = request.id.clone();

    match request.payload {
        ProcessorPayload::Verify(payload) => {
            match state.verifier.verify(&payload.sequence, &payload.profile, payload.threshold) {
                Ok(result) => Ok(JsonResponse(ProcessorResponse {
                    id,
                    success: true,
                    result: Some(ProcessorResult::Verify(result)),
                    error: None,
                })),
                Err(e) => {
                    error!("Verification failed for {}: {}", id, e);
                    Err((
                        StatusCode::UNPROCESSABLE_ENTITY,
                        JsonResponse(ProcessorResponse {
                            id,
                            success: false,
                            result: None,
                            error: Some(e.to_string()),
                        }),
                    ))
                }
            }
        }
        _ => Err((
            StatusCode::BAD_REQUEST,
            JsonResponse(ProcessorResponse {
                id,
                success: false,
                result: None,
                error: Some("Expected 'verify' payload type".to_string()),
            }),
        )),
    }
}

/// Update user profile with new sequences (adaptive learning)
async fn update_profile(
    Extension(state): Extension<AppState>,
    Json(request): Json<ProcessorRequest>,
) -> Result<JsonResponse<ProcessorResponse>, (StatusCode, JsonResponse<ProcessorResponse>)> {
    let id = request.id.clone();

    match request.payload {
        ProcessorPayload::UpdateProfile(payload) => {
            match state.profile_manager.update_profile(
                &payload.user_id,
                &payload.new_sequences,
                &payload.current_profile,
            ) {
                Ok((profile, quality, changed)) => Ok(JsonResponse(ProcessorResponse {
                    id,
                    success: true,
                    result: Some(ProcessorResult::UpdateProfile(UpdateProfileResult {
                        profile,
                        quality_score: quality,
                        changed,
                    })),
                    error: None,
                })),
                Err(e) => {
                    error!("Profile update failed for {}: {}", id, e);
                    Err((
                        StatusCode::UNPROCESSABLE_ENTITY,
                        JsonResponse(ProcessorResponse {
                            id,
                            success: false,
                            result: None,
                            error: Some(e.to_string()),
                        }),
                    ))
                }
            }
        }
        _ => Err((
            StatusCode::BAD_REQUEST,
            JsonResponse(ProcessorResponse {
                id,
                success: false,
                result: None,
                error: Some("Expected 'update_profile' payload type".to_string()),
            }),
        )),
    }
}