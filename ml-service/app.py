import os
import logging
import math
from pathlib import Path
from flask import Flask, request, jsonify
from flask_cors import CORS
import pandas as pd
import joblib
from dotenv import load_dotenv

load_dotenv()

LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()
logging.basicConfig(level=getattr(logging, LOG_LEVEL, logging.INFO), format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("ml-service")
BASE_DIR = Path(__file__).resolve().parent

# The 11 model inputs (JSON-safe API keys) in model order.
FEATURES = [
    'profile_pic',
    'nums_length_username',
    'fullname_words',
    'nums_length_fullname',
    'name_eq_username',
    'description_length',
    'external_url',
    'private',
    'posts',
    'followers',
    'follows',
]

# API key -> dataset column name the model was trained on.
COLUMN_MAP = {
    'profile_pic': 'profile pic',
    'nums_length_username': 'nums/length username',
    'fullname_words': 'fullname words',
    'nums_length_fullname': 'nums/length fullname',
    'name_eq_username': 'name==username',
    'description_length': 'description length',
    'external_url': 'external URL',
    'private': 'private',
    'posts': '#posts',
    'followers': '#followers',
    'follows': '#follows',
}

BINARY = {'profile_pic', 'name_eq_username', 'external_url', 'private'}
RATIO = {'nums_length_username', 'nums_length_fullname'}
INTEGER = {'fullname_words', 'description_length', 'posts', 'followers', 'follows'}
MAX_BATCH = 1000


def risk_level(score):
    return 'Low' if score <= 30 else 'Medium' if score <= 60 else 'High' if score <= 80 else 'Critical'


def validate_row(payload):
    """Return (row, None) or (None, error message)."""
    if not isinstance(payload, dict):
        return None, "Each profile must be a JSON object"
    missing = [f for f in FEATURES if f not in payload]
    if missing:
        return None, f"Missing fields: {', '.join(missing)}"
    row = {}
    for f in FEATURES:
        try:
            v = float(payload[f])
        except (TypeError, ValueError):
            return None, f"{f} must be a number"
        if not math.isfinite(v):
            return None, f"{f} must be a finite number"
        if f in BINARY and v not in (0, 1):
            return None, f"{f} must be 0 or 1"
        if f in RATIO and not (0 <= v <= 1):
            return None, f"{f} must be between 0 and 1"
        if f in INTEGER and (v < 0 or not v.is_integer()):
            return None, f"{f} must be a non-negative integer"
        if f in ('posts', 'followers', 'follows') and v > 1_000_000_000:
            return None, f"{f} exceeds the supported maximum"
        row[f] = v
    return row, None


def explain(p):
    """Deterministic, human-readable evidence for the score."""
    out = []

    def add(factor, detail, severity):
        out.append({'factor': factor, 'detail': detail, 'severity': severity})

    followers, follows, posts = int(p['followers']), int(p['follows']), int(p['posts'])
    if not p['profile_pic']:
        add('No profile picture', 'The account has no profile picture set. This signal is de-emphasized because genuine accounts may also lack pictures.', 'low')
    if p['nums_length_username'] > 0.3:
        add('Username has many digits', f"{p['nums_length_username']*100:.0f}% of the username is numeric.", 'medium')
    if p['nums_length_fullname'] > 0.3:
        add('Full name has many digits', f"{p['nums_length_fullname']*100:.0f}% of the full name is numeric.", 'medium')
    if p['fullname_words'] == 0:
        add('No display name', 'The profile has no full name.', 'low')
    if p['name_eq_username']:
        add('Name matches username', 'The full name is identical to the username, a common bot pattern.', 'medium')
    if p['description_length'] == 0:
        add('Empty bio', 'The account has no bio/description text.', 'medium')
    if p['external_url']:
        add('External link in bio', 'The account links to an external URL (possible spam/phishing funnel).', 'low')
    if follows >= 100 and follows > 5 * max(followers, 1):
        add('Follows far more than it is followed',
            f"{followers:,} followers vs {follows:,} following (mass-follow pattern).", 'high')
    if followers < 30:
        add('Very small audience', f"Only {followers:,} followers.", 'low')
    if posts == 0:
        add('No posts', 'The account has never posted.', 'high')
    elif posts < 5:
        add('Very few posts', f"Only {posts} posts.", 'low')
    return out or [{'factor': 'No strong warning signal', 'detail': 'No rule-based warnings were triggered.', 'severity': 'none'}]


def create_app():
    app = Flask(__name__)

    cors_origins = os.getenv("CORS_ORIGINS", "").strip()
    if cors_origins:
        CORS(app, origins=[o.strip() for o in cors_origins.split(",")])

    app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024  # 2 MB (batch requests)

    configured_model_path = Path(os.getenv("MODEL_PATH", "model.joblib"))
    model_path = configured_model_path if configured_model_path.is_absolute() else BASE_DIR / configured_model_path

    def load_bundle():
        bundle = joblib.load(model_path)
        if bundle.get('features') and bundle['features'] != [COLUMN_MAP[f] for f in FEATURES]:
            raise RuntimeError("Model feature schema does not match the API schema")
        if 'metrics' not in bundle:
            raise RuntimeError("Model bundle predates the current training pipeline")
        return bundle

    try:
        bundle = load_bundle()
    except Exception as e:  # missing, stale, or built with an incompatible library version
        logger.info("(Re)training model at %s (%s)", model_path, e)
        import train
        train.train(model_path)
        bundle = load_bundle()

    model = bundle['model']
    metrics = bundle.get('metrics', {})
    fake_idx = list(model.classes_).index(1)
    logger.info("Model loaded from %s", model_path)

    def score_rows(rows):
        X = pd.DataFrame([{COLUMN_MAP[k]: r[k] for k in FEATURES} for r in rows],
                         columns=[COLUMN_MAP[f] for f in FEATURES])
        probs = model.predict_proba(X)[:, fake_idx]
        no_picture = X['profile pic'].eq(0)
        if no_picture.any():
            neutral = X.loc[no_picture].copy()
            neutral['profile pic'] = 1
            neutral_probs = model.predict_proba(neutral)[:, fake_idx]
            # Average the missing-picture and picture-present counterfactuals.
            # This prevents that one binary field from overpowering every
            # other genuine profile signal.
            probs[no_picture.to_numpy()] = (
                probs[no_picture.to_numpy()] + neutral_probs
            ) / 2
        results = []
        for r, p in zip(rows, probs):
            score = round(float(p) * 100, 1)
            results.append({
                'prediction': 'Fake/Suspicious' if score >= 50 else 'Likely Genuine',
                'risk_score': score,
                'risk_level': risk_level(score),
                'explanation': explain(r),
            })
        return results

    @app.get('/health')
    def health():
        return jsonify(ok=True, service="ml-service", model_loaded=True)

    @app.get('/')
    def root():
        return jsonify(service="ml-service", health="/health", predict="/predict",
                       batch="/predict/batch", model_info="/model-info")

    @app.get('/model-info')
    def model_info():
        return jsonify({**metrics, 'features': FEATURES, 'dataset_columns': metrics.get('features', [])})

    @app.post('/predict')
    def predict():
        row, err = validate_row(request.get_json(silent=True))
        if err:
            return jsonify(error=err), 400
        try:
            return jsonify(score_rows([row])[0])
        except Exception as e:
            logger.exception("Prediction failed")
            return jsonify(error="Prediction failed", details=str(e)), 500

    @app.post('/predict/batch')
    def predict_batch():
        payload = request.get_json(silent=True)
        profiles = payload.get('profiles') if isinstance(payload, dict) else None
        if not isinstance(profiles, list) or not profiles:
            return jsonify(error="Body must be {profiles: [...]} with at least one profile"), 400
        if len(profiles) > MAX_BATCH:
            return jsonify(error=f"At most {MAX_BATCH} profiles per batch"), 400
        rows = []
        for i, p in enumerate(profiles):
            row, err = validate_row(p)
            if err:
                return jsonify(error=f"Profile {i + 1}: {err}"), 400
            rows.append(row)
        try:
            return jsonify(results=score_rows(rows))
        except Exception as e:
            logger.exception("Batch prediction failed")
            return jsonify(error="Prediction failed", details=str(e)), 500

    @app.errorhandler(413)
    def too_large(e): return jsonify(error="Payload too large"), 413

    @app.errorhandler(400)
    def bad_request(e): return jsonify(error="Invalid request"), 400

    @app.errorhandler(500)
    def internal(e):
        logger.exception("Internal error")
        return jsonify(error="Internal server error"), 500

    return app


app = create_app()

if __name__ == '__main__':
    # Dev only - prod uses gunicorn (Linux) or waitress (Windows)
    port = int(os.getenv("PORT", "5001"))
    debug = os.getenv("FLASK_ENV") != "production"
    app.run(host='0.0.0.0', port=port, debug=debug, use_reloader=False)
