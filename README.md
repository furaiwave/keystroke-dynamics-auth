# Keystroke Dynamics Authentication System

A behavioral biometric authentication system based on keystroke dynamics (typing patterns). This is a diploma project implementing continuous authentication using Rust for high-performance analysis, NestJS for the API gateway, and React for the frontend.

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌────────────────────┐
│   React Frontend │────▶│  NestJS Gateway  │────▶│  Rust Processor    │
│   (Vite + TS)    │     │  (MySQL + TypeORM)│     │  (HTTP REST API)   │
└─────────────────┘     └──────────────────┘     └────────────────────┘
                              │
                              ▼
                        ┌──────────────────┐
                        │   MySQL Database │
                        └──────────────────┘
```

### Components

1. **Rust Processor** (`apps/keystroke-processor`) - High-performance keystroke analysis engine
   - Extracts timing features (hold time, flight time, press-press, release-release)
   - Builds user profiles from enrollment samples
   - Performs verification using Gaussian similarity scoring
   - Detects anomalies (replay attacks, timing deviations, speed changes)
   - Runs as HTTP REST server on port 8081

2. **NestJS Gateway** (`apps/gateway`) - API gateway with authentication
   - JWT-based authentication (access + refresh tokens)
   - User management and enrollment sessions
   - WebSocket support for continuous authentication
   - MySQL database with TypeORM (schema auto-synchronized outside production)
   - REST API on port 3000

3. **React Frontend** (`apps/frontend`) - Modern SPA with Vite
   - Enrollment wizard with 10 challenge texts
   - Real-time verification with visual feedback
   - Continuous authentication monitoring
   - Profile analytics and statistics
   - Tailwind CSS + Shadcn/ui components

## Features

- **Enrollment**: 10-step guided enrollment with quality validation
- **Verification**: Challenge-response authentication with detailed scoring
- **Continuous Auth**: Real-time monitoring with risk scoring and alerts
- **Adaptive Learning**: Profile updates with high-quality samples
- **Anomaly Detection**: Replay attacks, timing deviations, speed changes
- **WebSocket Support**: Real-time continuous auth status updates

## Prerequisites

- **Node.js** >= 20.0.0
- **Rust** >= 1.70 (with cargo)
- **MySQL** >= 8.0
- **npm** >= 9.0.0

## Quick Start

### 1. Clone and Install Dependencies

```bash
# Install all dependencies (Node.js + Rust)
npm run install:all
```

This will:
- Install npm dependencies for all workspaces
- Build the Rust processor in release mode

### 2. Configure Environment

#### Gateway (MySQL)
Copy `.env.example` to `apps/gateway/.env` and edit it:
```env
DB_HOST=localhost
DB_PORT=3306
DB_USERNAME=root
DB_PASSWORD=your_mysql_password
DB_DATABASE=keystroke_auth
JWT_ACCESS_SECRET=your-super-secret-access-key-min-32-chars
JWT_REFRESH_SECRET=your-super-secret-refresh-key-min-32-chars
PROCESSOR_URL=http://localhost:8081
PORT=3000
FRONTEND_URL=http://localhost:5173
```

#### Processor
Edit `apps/keystroke-processor/.env`:
```env
PROCESSOR_PORT=8081
RUST_LOG=info
```

#### Frontend
Edit `apps/frontend/.env`:
```env
VITE_API_URL=http://localhost:3000/api/v1
```

### 3. Setup Database

Create an empty MySQL database named as in `DB_DATABASE`:

```sql
CREATE DATABASE keystroke_auth CHARACTER SET utf8mb4;
```

Tables are created automatically by TypeORM (`synchronize: true`) when the gateway
starts with `NODE_ENV` other than `production`. In production, use migrations instead.

### 4. Start All Services

```bash
# From root directory - starts all 3 services concurrently
npm start
```

This starts:
- **Rust Processor**: http://localhost:8081
- **NestJS Gateway**: http://localhost:3000
- **React Frontend**: http://localhost:5173

### 5. Access the Application

Open http://localhost:5173 in your browser.

## API Endpoints

### Authentication
- `POST /api/v1/auth/register` - Register new user
- `POST /api/v1/auth/login` - Login
- `POST /api/v1/auth/refresh` - Refresh access token
- `GET /api/v1/auth/me` - Get current user

### Keystroke Enrollment
- `POST /api/v1/keystroke/enrollment/start` - Start enrollment session
- `GET /api/v1/keystroke/enrollment/session` - Get current session
- `POST /api/v1/keystroke/enrollment/submit` - Submit keystroke sequence
- `POST /api/v1/keystroke/enrollment/cancel` - Cancel enrollment
- `GET /api/v1/keystroke/enrollment/steps` - Get enrollment steps config
- `GET /api/v1/keystroke/enrollment/challenge/:step` - Get challenge text

### Verification
- `POST /api/v1/keystroke/verify` - Verify keystroke sequence
- `GET /api/v1/keystroke/profile` - Get user profile
- `POST /api/v1/keystroke/profile/delete` - Delete profile

### Continuous Authentication
- `POST /api/v1/continuous-auth/start` - Start continuous auth session
- `GET /api/v1/continuous-auth/session/:id` - Get session
- `GET /api/v1/continuous-auth/active` - Get active session
- `POST /api/v1/continuous-auth/session/:id/stop` - Stop session
- `POST /api/v1/continuous-auth/session/:id/keystroke` - Process keystrokes
- `GET /api/v1/continuous-auth/session/:id/status` - Get session status

### WebSocket Events (namespace: `/keystroke`)
Client → Server:
- `auth:start` - Start auth session
- `auth:keystroke` - Send keystroke event
- `auth:end` - End sequence
- `continuous:start` - Start continuous auth
- `continuous:stop` - Stop continuous auth
- `continuous:keystroke` - Send keystrokes for continuous auth

Server → Client:
- `auth:result` - Auth result
- `continuous:status` - Session status update
- `continuous:verification` - Verification result
- `continuous:alert` - Risk alerts

## Processor API

The Rust processor exposes these endpoints on port 8081:

- `GET /health` - Health check
- `POST /api/v1/analyze` - Analyze keystroke sequence
- `POST /api/v1/enroll` - Enroll user with sequences
- `POST /api/v1/verify` - Verify sequence against profile
- `POST /api/v1/profile/update` - Update profile with new samples

Each POST body includes a request `id`, the operation `type`, and the operation fields at the top level in snake case.

| Type | Operation fields |
| --- | --- |
| `analyze` | `sequence` |
| `enroll` | `user_id`, `sequences` |
| `verify` | `user_id`, `sequence`, `profile`, `threshold` |
| `update_profile` | `user_id`, `new_sequences`, `current_profile` |

## Project Structure

```
keystroke-dynamics-auth/
├── package.json                 # Root workspace config
├── apps/
│   ├── gateway/                 # NestJS API Gateway
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts
│   │   │   ├── entities/        # TypeORM entities
│   │   │   ├── modules/
│   │   │   │   ├── auth/        # JWT auth
│   │   │   │   ├── keystroke/   # Enrollment & verification
│   │   │   │   ├── user/        # User management
│   │   │   │   ├── processor/   # Rust processor client
│   │   │   │   └── continuous-auth/ # Continuous auth + WebSocket
│   │   └── .env
│   ├── keystroke-processor/     # Rust analysis engine
│   │   ├── src/
│   │   │   ├── main.rs          # HTTP server
│   │   │   ├── types.rs         # Shared types
│   │   │   ├── analyzer.rs      # Timing extraction
│   │   │   ├── profile.rs       # Profile management
│   │   │   ├── verification.rs  # Verification logic
│   │   │   ├── statistics.rs    # Statistical utilities
│   │   │   └── bin/evaluate.rs  # Offline accuracy evaluation (CMU benchmark)
│   │   ├── Cargo.toml
│   │   └── .env
│   └── frontend/                # React SPA
│       ├── src/
│       │   ├── main.tsx
│       │   ├── App.tsx
│       │   ├── components/
│       │   │   ├── ui/          # Shadcn/ui components
│       │   │   └── Layout.tsx
│       │   ├── pages/
│       │   │   ├── DashboardPage.tsx
│       │   │   ├── EnrollmentPage.tsx
│       │   │   ├── VerificationPage.tsx
│       │   │   ├── ProfilePage.tsx
│       │   │   └── ContinuousAuthPage.tsx
│       │   ├── hooks/
│       │   │   ├── useKeystrokeRecorder.ts
│       │   │   └── useContinuousAuth.ts
│       │   ├── context/AuthContext.tsx
│       │   ├── lib/api.ts
│       │   └── index.css
│       ├── index.html
│       ├── vite.config.ts
│       ├── tailwind.config.js
│       └── .env
└── packages/
    └── shared/                  # Shared TypeScript types
        ├── src/index.ts
        └── package.json
```

## Keystroke Features Extracted

For each key press, the system extracts:

1. **Hold Time** - Key press duration (keydown to keyup)
2. **Flight Time** - Time between keyup and next keydown
3. **Press-Press Time** - Time between consecutive keydowns
4. **Release-Release Time** - Time between consecutive keyups

For digraphs (key pairs), statistics are computed for flight, press-press, and release-release times.

## Verification Algorithm

1. Extract timings from keystroke sequence
2. Compare against user profile using Gaussian similarity:
   - `score = exp(-0.5 * ((value - mean) / stdDev)²)`
3. Weighted combination: Hold (35%) + Flight (25%) + Press-Press (20%) + Release-Release (20%)
4. Apply anomaly penalties
5. Decision thresholds:
   - Accept: ≥ 0.75 (adaptive based on profile quality)
   - Challenge: ≥ 0.60
   - Reject: < 0.60

## Anomaly Detection

- **Timing Deviation**: Per-key hold time outliers (z-score > 3)
- **Speed Change**: Typing speed deviation from profile (>2x or <0.5x)
- **Pattern Mismatch**: Low rhythm consistency vs profile
- **Replay Suspected**: Suspiciously perfect consistency (>0.98)
- **Insufficient Data**: Profile has too few samples

## Accuracy Evaluation

The processor ships an offline evaluator that runs the **production** profile builder and
verifier on the public CMU Keystroke Dynamics Benchmark (51 subjects x 400 repetitions):

```bash
cd apps/keystroke-processor
cargo run --release --bin evaluate -- path/to/DSL-StrongPasswordData.csv [--train 10,50,200]
```

Dataset: https://www.cs.cmu.edu/~keystroke/ (not committed to this repository).
Results, protocol and limitations are in [docs/EVALUATION.md](docs/EVALUATION.md).

Summary (per-subject EER, mean over 51 subjects; lower is better):

| Enrollment samples | This system | Scaled Manhattan baseline |
| ---: | ---: | ---: |
| 10 | 29.5% | 23.0% |
| 50 | 17.8% | 15.5% |
| 200 | 8.9% | 9.6% |

**Known issue:** the fixed accept threshold of 0.75 is not calibrated to the score
distribution. With 10 enrollment samples almost every genuine attempt scores below it.
See the evaluation document before relying on the default thresholds.

## Development

### Run Individual Services

```bash
# Gateway only
npm run start:gateway

# Frontend only
npm run start:frontend

# Processor only
npm run start:processor
```

### Database Commands

Schema is defined by the TypeORM entities in `apps/gateway/src/entities/` and is
synchronized automatically on startup when `NODE_ENV` is not `production`.

### Rust Processor

```bash
cd apps/keystroke-processor
cargo run              # Dev mode
cargo build --release  # Release build
cargo test             # Run tests
```

## Production Deployment

1. Build all services:
   ```bash
   npm run build
   ```

2. Set production environment variables
3. Run database migrations
4. Start services with process manager (PM2, systemd, etc.)

## License

MIT License - Diploma Project

## Acknowledgments

- Built with NestJS, TypeORM, React, Rust, Tailwind CSS, Shadcn/ui
- Accuracy evaluated on the CMU Keystroke Dynamics Benchmark (Killourhy & Maxion, 2009)
- Statistical analysis using statrs crate
- WebSocket communication with Socket.io
