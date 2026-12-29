# RiskGuard - Comparative Machine Learning for Fake Social Media Profile Detection

**RiskGuard** is a machine-learning-based project for detecting potentially fake social media profiles through profile-level behavioural and identity-related features. The project focuses on comparative evaluation of machine learning algorithms, feature engineering, model selection and explainable risk assessment, supported by a web-based analysis and automated reporting prototype.

The primary objective is to investigate how different machine learning algorithms perform in distinguishing genuine and fake profiles, evaluate the effect of feature engineering, and identify a suitable model using standard classification metrics.

## 1. Research Objectives

- Evaluate multiple machine learning algorithms for fake social media profile detection.
- Compare model performance using accuracy, precision, recall, F1-score and ROC-AUC.
- Study the impact of feature engineering on classification performance.
- Select a suitable model based on experimental results.
- Develop an explainable risk assessment approach using profile characteristics.
- Build a practical prototype for profile analysis, batch scanning and administrative review.

## 2. Machine Learning Approach

The research evaluates six supervised machine learning algorithms:

1. Logistic Regression
2. Decision Tree
3. Random Forest
4. Support Vector Machine (SVM)
5. K-Nearest Neighbours (KNN)
6. Gradient Boosting

The algorithms are evaluated under different experimental configurations, including experiments with and without feature engineering.

**Evaluation metrics:**

- **Accuracy:** Overall proportion of correctly classified profiles.
- **Precision:** Proportion of predicted fake profiles that are actually fake.
- **Recall:** Proportion of actual fake profiles correctly identified.
- **F1-score:** Balance between precision and recall.
- **ROC-AUC:** Ability to distinguish between genuine and fake profiles across classification thresholds.

### Comparative model evaluation

The following results are from the Dataset 1 experiments reported in the research paper.

| Algorithm | Feature Engineering | Accuracy | F1-score |
|---|---|---:|---:|
| Logistic Regression | No | 95.60% | 95.59% |
| Logistic Regression | Yes | 96.90% | 96.87% |
| Decision Tree | No | 97.50% | 97.50% |
| Decision Tree | Yes | 98.30% | 98.30% |
| Random Forest | No | **99.10%** | **99.10%** |
| Random Forest | Yes | 98.90% | 98.89% |
| SVM | No | 96.20% | 96.18% |
| SVM | Yes | 97.60% | 97.58% |
| KNN | No | 96.80% | 96.77% |
| KNN | Yes | 98.30% | 98.28% |
| Gradient Boosting | No | 97.90% | 97.89% |
| Gradient Boosting | Yes | 98.30% | 98.29% |

### Model selection

After comparing the evaluated algorithms and their classification metrics, **Random Forest was selected** for the implemented machine-learning training pipeline.

The training configuration includes:

- Estimator: Random Forest Classifier
- Number of trees: 300
- `min_samples_leaf`: 2
- Class weighting: Balanced

The training implementation is available in `ml-service/train.py`.

## 3. Dataset and Model Evaluation

**Training dataset:** [Fake Instagram Profile Dataset - Kaggle](https://www.kaggle.com/datasets/rajumavinmar/fake-instagram-profile-dataset)

The project uses the Kaggle dataset for model training. The original dataset contains 5,000 raw profile records. The dataset itself is not included in this repository; obtain it from the original source and follow its applicable licence.

A separate labelled external holdout dataset containing 120 profiles is used for additional evaluation. This file is not included in the repository.

### Evaluation results

The following results are from the current Random Forest training pipeline and its evaluation outputs.

| Evaluation | Accuracy | Precision | Recall | F1-score | ROC-AUC |
|---|---:|---:|---:|---:|---:|
| 5-fold cross-validation | - | - | - | 99.21% ± 0.15% | - |
| Test split (1,974 rows) | 99.14% | 99.09% | 99.19% | 99.14% | 0.9998 |
| External holdout (120 rows) | 95.00% | 92.19% | 98.33% | 95.16% | 0.9861 |

The cross-validation result represents the mean F1-score across five folds, with the standard deviation shown alongside it.

**Note:** These results belong to the current training pipeline. They are presented separately from the comparative Dataset 1 results in the research-paper experiments.

## 4. Profile Feature Engineering

The system uses 11 input features describing profile characteristics.

| # | Feature | Description |
|---|---|---|
| 1 | `profile_pic` | Whether a profile picture is present |
| 2 | `nums_length_username` | Ratio of digits to username length |
| 3 | `fullname_words` | Number of words in the full name |
| 4 | `nums_length_fullname` | Ratio of digits to full-name length |
| 5 | `name_eq_username` | Whether the full name matches the username |
| 6 | `description_length` | Character count of the profile bio |
| 7 | `external_url` | Whether an external link is present |
| 8 | `private` | Whether the account is private |
| 9 | `posts` | Number of posts |
| 10 | `followers` | Number of followers |
| 11 | `follows` | Number of accounts followed |

Derived features are calculated by `backend/features.js`. This keeps feature preparation consistent across the profile form, CSV batch upload and API requests.

## 5. Explainable Risk Assessment

RiskGuard also provides a profile-level risk assessment using profile characteristics and their associated signals.

Risk categories:

- Low: 0-30
- Medium: 31-60
- High: 61-80
- Critical: Above 80

A score of **75 or above** automatically creates a report with `Pending` status for administrative review.

The prototype's risk score and reporting workflow should be distinguished from the offline comparative classifier experiments: the prototype's current scoring workflow is rule-based and should not be interpreted as a direct prediction from every classifier evaluated in the research.

## 6. Application Architecture and Features

The project includes a web-based prototype that demonstrates how profile analysis and risk assessment can be used in a practical workflow.

**Technology stack:**

- Python, Flask and scikit-learn - Machine-learning service and model evaluation.
- Node.js and Express - Backend API and authentication.
- HTML, CSS and JavaScript - User and admin interfaces.
- JSON - Prototype data storage.

### Analyst application

- User registration and login.
- Analyse an individual social media profile.
- View the 11 profile features and risk assessment.
- Upload CSV files for batch analysis, supporting up to 500 profiles per file.
- View previously analysed profiles.
- Submit manual reports.

### Admin dashboard

- **Overview:** Total reports, flagged profiles, risk distribution and platform breakdown.
- **Risk queue:** View analysed profiles, sorted by risk score, with filters.
- **Reports:** Review submitted and automatically generated reports.
- **User management:** Create users, update roles and remove users.
- **Model information:** View dataset details, evaluation metrics and feature importance.

Report statuses include `Pending`, `Under Review`, `Verified Fake`, `Dismissed` and `Action Taken`.

### Multi-platform support

The prototype supports profile entries tagged as Instagram, Facebook, X (Twitter), TikTok, LinkedIn, YouTube, Threads, Snapchat and Other.

**Dataset limitation:** The training dataset is Instagram-based. Applying the same profile signals to other platforms does not establish that the model has been independently validated on those platforms. Non-Instagram results should therefore be treated as indicative.

## 7. Screenshots and Application Preview

RiskGuard provides separate interfaces for analysts and administrators. The screenshots below show the main pages and workflows available in the prototype.

### User Application

**1. User Login**

![User Login](screenshots/User/user_login_.png)

**2. User Dashboard**

![User Dashboard](screenshots/User/user_dashboard.png)

**3. Genuine Profile Analysis**

![Genuine Profile Analysis](screenshots/User/genuine_profile_analyse.png)

**4. Fake Profile Analysis**

![Fake Profile Analysis](screenshots/User/fake_profile_analyse.png)

**5. Batch Scan Profiles**

![Batch Scan Profiles](screenshots/User/batch_scan_profiles.png)

**6. Profile Reporting**

![Profile Reporting](screenshots/User/profile_reporting.png)

**7. Reports History**

![Reports History](screenshots/User/reports_history.png)

### Admin Application

**1. Admin Login**

![Admin Login](screenshots/Admin/admin_login.png)

**2. Admin Dashboard**

![Admin Dashboard](screenshots/Admin/admin_dashboard.png)

**3. Risk Calculation - Profile View**

![Risk Calculation 1](screenshots/Admin/risk_calculation1.png)

**4. Risk Calculation - Detailed View**

![Risk Calculation 2](screenshots/Admin/risk_calculation2.png)

**5. Report Review - View 1**

![Report Review 1](screenshots/Admin/report1.png)

**6. Report Review - View 2**

![Report Review 2](screenshots/Admin/reports2.png)

**7. User Login Management**

![User Login Management](screenshots/Admin/user_logins.png)

**8. Model Information**

![Model Information](screenshots/Admin/model.png)

## 8. Batch Testing

The project includes synthetic sample profiles for testing the prototype across different platform categories.

The sample data contains 240 generated profiles, with 30 profiles per platform across eight platforms. It includes examples representing genuine and fake profile archetypes.

With both services running, the batch test can be executed using:

```powershell
cd backend
npm run test:batch
```

To run the test against a separate holdout file:

```powershell
npm run test:batch -- --file ../ml-service/data/holdout_test.csv
```

Latest prototype batch-test results:

| Test set | Profiles | Accuracy | Precision | Recall |
|---|---:|---:|---:|---:|
| Multi-platform synthetic sample | 240 | 96.7% | 99.1% | 94.2% |
| Real Instagram holdout | 120 | 91.7% | 93.1% | 90.0% |

These batch-test results are reported separately from the offline Random Forest evaluation above.

In the application, open **Batch Scan > Load Sample** to load the sample profiles.

## 9. Project Structure

```text
RiskGuard/
├── backend/
│   ├── features.js
│   ├── server.js
│   ├── package.json
│   └── scripts/
├── frontend/
│   ├── admin.html
│   ├── admin.js
│   ├── app.js
│   ├── common.js
│   ├── index.html
│   ├── style.css
│   └── samples/
├── ml-service/
│   ├── app.py
│   ├── train.py
│   ├── model.joblib
│   ├── metrics.json
│   ├── requirements.txt
│   └── scripts/
├── screenshots/
│   ├── Admin/
│   └── User/
├── start-windows.ps1
└── README.md
```

## 10. Running the Project

### Quick start on Windows

From the project root:

```powershell
powershell -ExecutionPolicy Bypass -File .\start-windows.ps1
```

On the first run, the script creates the Python virtual environment and installs the required Node.js dependencies.

The services run on:

- ML service: `http://localhost:5001`
- Application: `http://localhost:3000`
- Admin portal: `http://localhost:3000/admin`

Development demo credentials:

| Role | Username | Password |
|---|---|---|
| Analyst | `analyst` | `demo123` |
| Admin | `admin` | `admin123` |

Demo accounts are created only when `NODE_ENV` is not set to `production`. These credentials are for local development only.

### Manual setup

**1. Start the ML service**

```powershell
cd ml-service
python -m venv .venv
```

Activate the virtual environment:

```powershell
# Windows
.venv\Scripts\activate

# Linux / macOS
source .venv/bin/activate
```

Install dependencies and start the service:

```bash
pip install -r requirements.txt
python train.py
python app.py
```

**2. Start the backend and frontend**

Open another terminal:

```powershell
cd backend
npm install
```

Create the environment file if required:

```powershell
# Windows
Copy-Item .env.example .env

# Linux / macOS
cp .env.example .env
```

Start the application:

```bash
npm start
```

For development with automatic reload:

```bash
npm run dev
```

For production:

```bash
npm run prod
```

A valid `JWT_SECRET` is required for production.

## 11. API Endpoints

### Backend API

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/login` | Analyst sign-in |
| POST | `/api/auth/admin/login` | Admin sign-in |
| POST | `/api/auth/register` | Analyst registration |
| POST | `/api/analyze` | Analyse one profile |
| POST | `/api/analyze/batch` | Analyse multiple profiles |
| GET | `/api/profiles` | Retrieve profile history |
| GET | `/api/reports` | Retrieve reports |
| GET | `/api/stats` | Retrieve workspace statistics |
| POST | `/api/reports` | Submit a manual report |
| GET | `/api/model-info` | Retrieve model and dataset information |
| GET | `/api/admin/overview` | Admin dashboard statistics |
| GET | `/api/admin/profiles` | Retrieve and filter profiles |
| DELETE | `/api/admin/profiles/:id` | Delete a profile analysis |
| GET / PATCH | `/api/admin/reports[/:id]` | Review and update reports |
| GET / POST / PATCH / DELETE | `/api/admin/users[/:id]` | Manage users |

### ML service API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Service health check |
| GET | `/model-info` | Model and evaluation information |
| POST | `/predict` | Single prediction endpoint |
| POST | `/predict/batch` | Batch prediction endpoint |

## 12. Limitations and Future Improvements

- The training dataset is based on Instagram profiles; independent datasets are needed for stronger cross-platform validation.
- The prototype uses JSON-based storage and is intended for a single backend process.
- A production deployment would benefit from a database, stronger operational security and scalable infrastructure.
- Further work can explore additional datasets, feature selection, model explainability techniques and broader model validation.
- Future versions can investigate integrating the research classifier more directly into the application scoring workflow.

## 13. Author

**Sahithya Lakku**  
B.Tech Computer Science and Engineering  
VIT-AP University

- GitHub: https://github.com/sahithya-lakku/
- LinkedIn: https://www.linkedin.com/in/sahithya-lakku-023802248/
- Portfolio: https://sahithya-lakku.nexdrives.cloud/

---

*RiskGuard is an academic machine-learning and software development project focused on fake social media profile detection, comparative model evaluation and explainable risk assessment.*
