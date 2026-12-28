# RiskGuard — Social Media Fake Profile Detection

Explainable risk scoring for fake social-media profiles, with automated reporting and an admin review dashboard.

**Stack:** Python / Flask + scikit-learn (ML service) | Node.js / Express (API, authentication, static frontend) | HTML / CSS / JavaScript (frontend) | JSON file store

## Dataset and model

- **Training dataset:** [Fake Instagram Profile Dataset](https://www.kaggle.com/datasets/rajumavinmar/fake-instagram-profile-dataset) (Kaggle). The original dataset contains 5,000 raw profiles and is used for model training. The dataset file is not included in this repository; download it from the original source and follow its applicable license.
- **External holdout:** A separate 120-row labelled evaluation dataset used to assess model performance. This file is not included in this repository.
- **Model:** Random Forest (300 trees, `min_samples_leaf=2`, class-balanced), trained by `ml-service/train.py`. It writes `model.joblib` and `metrics.json`.

| Evaluation | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---|---|---|---|---|
| 5-fold CV (train split) | — | — | — | 99.21% ± 0.15% | — |
| 20% test split (1,974 rows) | 99.14% | 99.09% | 99.19% | 99.14% | 0.9998 |
| External holdout dataset (120 rows) | 95.00% | 92.19% | 98.33% | 95.16% | 0.9861 |

### The 11 input features

| # | Feature | How it is obtained |
|---|---|---|
| 1 | `profile_pic` | Entered: picture present (1) or not (0) |
| 2 | `nums_length_username` | Derived: digits Ã· length of the username |
| 3 | `fullname_words` | Derived: number of words in the full name |
| 4 | `nums_length_fullname` | Derived: digits Ã· length of the full name |
| 5 | `name_eq_username` | Derived: full name equals the username |
| 6 | `description_length` | Derived: character count of the bio |
| 7 | `external_url` | Entered: link in the bio |
| 8 | `private` | Entered: private account |
| 9 | `posts` | Entered |
| 10 | `followers` | Entered |
| 11 | `follows` | Entered: accounts followed |

The backend computes the derived features (`backend/features.js`), so the UI form, CSV batch upload and API all produce identical model inputs.

### Risk levels

Low: 0-30 | Medium: 31-60 | High: 61-80 | Critical: Above 80

A score of **75 or more** automatically creates a report with Pending status.

## Features

- **Analyst app** (`/`): sign in, analyse a single profile with a live preview of the 11 features, run a **batch scan** from CSV (up to 500 rows per file, any platform), view history, and file manual reports.
- **Admin portal** (`/admin`): a separate login that accepts administrators only. It includes:
  - **Overview:** KPIs, risk distribution, report status and per-platform breakdown.
  - **Risk queue:** every profile, **highest risk score first**, with filters for level, platform and search. Click a row to see its evidence and its 11 features.
  - **Reports:** open reports first, then by risk score. Admins change the status here.
  - **Users:** create users, change roles, remove users.
  - **Model:** the dataset, metrics and feature importance.
- **Multi-platform:** each profile is tagged Instagram, Facebook, X (Twitter), TikTok, LinkedIn, YouTube, Threads, Snapchat or Other.

> The model was trained on Instagram data only. It scores other platforms with the same 11 signals, which every platform exposes (picture, name, bio, link, privacy, posts, followers, following). Treat scores for non-Instagram profiles as indicative.

## Quick start on Windows

```powershell
powershell -ExecutionPolicy Bypass -File .\start-windows.ps1
```

On first run, the script creates `ml-service\.venv` and runs `npm install`. It then opens the ML service on port 5001 and the app on port 3000.

- App: http://localhost:3000. Demo analyst: `analyst / demo123`.
- Admin portal: http://localhost:3000/admin. Demo admin: `admin / admin123`.

Demo accounts are created only when `NODE_ENV` is not `production`.

## Manual setup (Windows, Linux or macOS)

### 1. ML service (port 5001)

```bash
cd ml-service
python -m venv .venv
# Windows: .venv\Scripts\activate      Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
python train.py                         # optional: app.py retrains automatically if model.joblib is missing or stale
python app.py                           # development server
# production on Windows:      waitress-serve --port=5001 wsgi:app
# production on Linux/macOS:  gunicorn -c gunicorn.conf.py wsgi:app
```

### 2. Backend and frontend (port 3000)

```bash
cd backend
npm install
cp .env.example .env    # optional; defaults to development
npm start               # or: npm run dev   (auto-reload)
# production (any OS): npm run prod   (requires JWT_SECRET)
```

## Testing with many profiles across platforms

`ml-service/data/sample_multi_platform_profiles.csv` holds 240 synthetic profiles: 30 per platform across 8 platforms, half genuine and half fake. They follow common genuine archetypes (personal, creator, business, new, private) and fake archetypes (spam bot, follow farm, impersonator, scam, dormant, promo bot). To regenerate the file, run `python scripts/generate_sample_profiles.py --per-platform 50`.

With both services running:

```bash
cd backend
npm run test:batch                                                   # 240 multi-platform profiles
npm run test:batch -- --file ../ml-service/data/holdout_test.csv     # 120 real Instagram profiles
```

Latest results:

| Set | Profiles | Accuracy | Precision | Recall |
|---|---|---|---|---|
| Multi-platform sample (8 platforms) | 240 | 96.7% | 99.1% | 94.2% |
| Real holdout (Instagram) | 120 | 91.7% | 93.1% | 90.0% |

Accuracy per platform on the sample ranges from 90% (Snapchat) to 100% (Facebook, X, YouTube). In the UI, open **Batch Scan > Load Sample** to run the same test.

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | - | Sign in to the analyst app |
| POST | `/api/auth/admin/login` | - | Admin portal sign-in (admins only) |
| POST | `/api/auth/register` | - | Create an analyst account |
| POST | `/api/analyze` | any user | Score one raw profile |
| POST | `/api/analyze/batch` | any user | Score up to 500 profiles `{profiles:[...]}` |
| GET | `/api/profiles`, `/api/reports`, `/api/stats` | any user | Workspace data |
| POST | `/api/reports` | any user | Manual report |
| GET | `/api/model-info` | any user | Dataset and evaluation metrics |
| GET | `/api/admin/overview` | admin | KPIs and breakdowns |
| GET | `/api/admin/profiles?level=&platform=&q=&sort=risk` | admin | Risk-sorted profiles, paginated |
| DELETE | `/api/admin/profiles/:id` | admin | Delete an analysis |
| GET / PATCH | `/api/admin/reports[/:id]` | admin | Review queue and status updates |
| GET / POST / PATCH / DELETE | `/api/admin/users[/:id]` | admin | User management |

The ML service exposes `POST /predict`, `POST /predict/batch`, `GET /model-info` and `GET /health`.

## Notes

- `backend/data.json` uses atomic writes but supports a single backend process only. Use a real database for a multi-instance deployment.
- Profiles saved by the first prototype used a different schema. On startup they are moved to `legacy_profiles` in `data.json`, not deleted.
- `ml-service/.venv` and `backend/node_modules` are not shipped. Run `start-windows.ps1`, or follow the manual setup, to create them on each machine.
