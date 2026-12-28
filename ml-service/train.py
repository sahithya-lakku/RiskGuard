"""Train the fake-profile classifier.

Dataset: Kaggle "Fake Instagram Profile Dataset" (rajumavinmar/fake-instagram-profile-dataset)
         -> data/instagram_fake_profile_dataset.csv  (5,000 rows, balanced, 11 features + label)
Holdout: data/holdout_test.csv  (120 real profiles, none of them in the training file)

Run:  python train.py            -> writes model.joblib and metrics.json
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score,
                             precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split

BASE_DIR = Path(__file__).resolve().parent
DATA_FILE = BASE_DIR / 'data' / 'instagram_fake_profile_dataset.csv'
HOLDOUT_FILE = BASE_DIR / 'data' / 'holdout_test.csv'
DATASET_NAME = 'Fake Instagram Profile Dataset (Kaggle: rajumavinmar/fake-instagram-profile-dataset)'

# The 11 input features, in the exact column names of the dataset.
F = ['profile pic', 'nums/length username', 'fullname words', 'nums/length fullname',
     'name==username', 'description length', 'external URL', 'private',
     '#posts', '#followers', '#follows']
LABEL = 'fake'


def _load(path):
    df = pd.read_csv(path)
    missing = set(F + [LABEL]) - set(df.columns)
    if missing:
        raise ValueError(f'{path.name} is missing columns: {sorted(missing)}')
    return df[F + [LABEL]].dropna()


def _scores(model, X, y):
    pred = model.predict(X)
    proba = model.predict_proba(X)[:, list(model.classes_).index(1)]
    tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    return {
        'rows': int(len(y)),
        'accuracy': round(accuracy_score(y, pred), 4),
        'precision': round(precision_score(y, pred, zero_division=0), 4),
        'recall': round(recall_score(y, pred, zero_division=0), 4),
        'f1': round(f1_score(y, pred, zero_division=0), 4),
        'roc_auc': round(roc_auc_score(y, proba), 4),
        'confusion_matrix': {'tn': int(tn), 'fp': int(fp), 'fn': int(fn), 'tp': int(tp)},
    }


def build_model():
    return RandomForestClassifier(n_estimators=300, min_samples_leaf=2, class_weight='balanced',
                                  random_state=42, n_jobs=-1)


def _debias_profile_picture(df):
    """Counterfactually duplicate rows with profile_pic flipped.

    The source dataset has far fewer real profiles without pictures. Duplicating
    each row with the picture flag flipped teaches the model that this feature
    should not decide the label on its own.
    """
    counterfactual = df.copy()
    counterfactual['profile pic'] = 1 - counterfactual['profile pic']
    debiased = pd.concat([df, counterfactual], ignore_index=True)
    return debiased.drop_duplicates()


def train(output_path=BASE_DIR / 'model.joblib'):
    df = _load(DATA_FILE)
    raw_rows = len(df)
    df = df.drop_duplicates()
    profile_distribution = {
        str(pic): {str(label): int(count)
                   for label, count in subset['fake'].value_counts().sort_index().items()}
        for pic, subset in df.groupby('profile pic')
    }
    deduplicated_rows = len(df)
    df = _debias_profile_picture(df)
    X, y = df[F], df[LABEL].astype(int)
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)

    cv = cross_val_score(build_model(), X_train, y_train, scoring='f1',
                         cv=StratifiedKFold(n_splits=5, shuffle=True, random_state=42))

    model = build_model().fit(X_train, y_train)
    metrics = {
        'dataset': DATASET_NAME,
        'trained_at': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'algorithm': 'RandomForestClassifier(n_estimators=300, min_samples_leaf=2, class_weight=balanced)',
        'features': F,
        'rows_raw': raw_rows,
        'rows_after_dedup': deduplicated_rows,
        'rows_after_profile_debias': int(len(df)),
        'profile_picture_distribution': profile_distribution,
        'class_balance': {str(k): int(v) for k, v in y.value_counts().sort_index().items()},
        'cv_f1_mean': round(float(cv.mean()), 4),
        'cv_f1_std': round(float(cv.std()), 4),
        'test_split': _scores(model, X_test, y_test),
    }
    if HOLDOUT_FILE.exists():
        holdout = _load(HOLDOUT_FILE)
        metrics['external_holdout'] = _scores(model, holdout[F], holdout[LABEL].astype(int))

    # Final model is refit on all rows so the service uses every labelled example.
    final = build_model().fit(X, y)
    metrics['feature_importance'] = sorted(
        [{'feature': f, 'importance': round(float(i), 4)} for f, i in zip(F, final.feature_importances_)],
        key=lambda r: -r['importance'])

    joblib.dump({'model': final, 'features': F, 'metrics': metrics}, output_path)
    (BASE_DIR / 'metrics.json').write_text(json.dumps(metrics, indent=2))

    t, h = metrics['test_split'], metrics.get('external_holdout')
    print(f"Dataset rows: {raw_rows} ({deduplicated_rows} after de-duplication, {len(df)} after profile de-biasing)")
    print(f"5-fold CV F1: {metrics['cv_f1_mean']:.3f} +/- {metrics['cv_f1_std']:.3f}")
    print(f"Test split  : acc={t['accuracy']:.3f} precision={t['precision']:.3f} recall={t['recall']:.3f} f1={t['f1']:.3f} auc={t['roc_auc']:.3f}")
    if h:
        print(f"Holdout     : acc={h['accuracy']:.3f} precision={h['precision']:.3f} recall={h['recall']:.3f} f1={h['f1']:.3f} auc={h['roc_auc']:.3f}")
    print(f'Saved {output_path}')
    return metrics


if __name__ == '__main__':
    train()
