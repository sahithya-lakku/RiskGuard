"""Generate a reproducible multi-platform test set of raw social-media profiles.

These are *synthetic* profiles built from well-known genuine and fake account
archetypes, used to exercise the system on many profiles across platforms.
They are NOT used for training (the model is trained only on the Kaggle dataset).

Output: data/sample_multi_platform_profiles.csv
Columns: platform, username, full_name, bio, profile_pic, external_url, private,
         posts, followers, follows, expected   (expected = genuine | fake)

Run:  python scripts/generate_sample_profiles.py [--per-platform 30]
"""
import argparse
import csv
import random
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'data' / 'sample_multi_platform_profiles.csv'

PLATFORMS = ['Instagram', 'Facebook', 'X (Twitter)', 'TikTok', 'LinkedIn', 'YouTube', 'Threads', 'Snapchat']
FIRST = ['aarav', 'priya', 'rahul', 'sneha', 'arjun', 'meera', 'kiran', 'divya', 'rohan', 'ananya', 'vikram',
         'lakshmi', 'john', 'emma', 'liam', 'olivia', 'noah', 'sophia', 'mateo', 'aisha', 'yuki', 'chen', 'fatima', 'lucas']
LAST = ['sharma', 'reddy', 'naidu', 'iyer', 'patel', 'kumar', 'rao', 'singh', 'smith', 'garcia', 'khan', 'tanaka',
        'nguyen', 'silva', 'muller', 'brown', 'das', 'menon']
TOPICS = ['photography', 'travel', 'food', 'fitness', 'music', 'tech', 'design', 'books', 'cricket', 'art', 'coding', 'yoga']
GENUINE_BIOS = ['{t} lover | {city}', 'Software engineer. Opinions are my own.', 'Sharing my {t} journey one post at a time',
                '{city} based {t} creator', 'Student @ {uni} | {t}', 'Dad, runner, {t} enthusiast',
                'Small business owner - handmade {t} goods', 'Exploring the world through {t}']
SCAM_BIOS = ['DM for promo', 'Earn $5000/week from home!! link below', 'Crypto signals 100% profit', 'Follow for follow',
             'Free giveaway click the link', 'Investment manager - guaranteed returns', '']
CITIES = ['Hyderabad', 'Bengaluru', 'Chennai', 'Mumbai', 'London', 'Austin', 'Berlin', 'Tokyo', 'Toronto']
UNIS = ['IIT', 'NIT', 'VIT', 'BITS', 'MIT', 'UCL']


def r_int(rng, lo, hi):
    return int(rng.uniform(lo, hi))


def genuine(rng, platform):
    f, l, t = rng.choice(FIRST), rng.choice(LAST), rng.choice(TOPICS)
    kind = rng.choice(['personal', 'personal', 'creator', 'business', 'new_real', 'private'])
    sep = rng.choice(['_', '.', ''])
    username = f'{f}{sep}{l}' if rng.random() < 0.6 else f'{f}{sep}{t}'
    if rng.random() < 0.25:
        username += str(rng.randint(1, 99))
    full_name = f'{f.title()} {l.title()}'
    bio = rng.choice(GENUINE_BIOS).format(t=t, city=rng.choice(CITIES), uni=rng.choice(UNIS))
    p = dict(profile_pic=1, external_url=0, private=0)
    if kind == 'personal':
        p.update(posts=r_int(rng, 30, 600), followers=r_int(rng, 150, 2500), follows=r_int(rng, 100, 1200))
    elif kind == 'creator':
        p.update(posts=r_int(rng, 200, 2500), followers=r_int(rng, 5000, 900000), follows=r_int(rng, 50, 900),
                 external_url=int(rng.random() < 0.7))
    elif kind == 'business':
        full_name = f'{t.title()} Studio {rng.choice(CITIES)}'
        p.update(posts=r_int(rng, 80, 1500), followers=r_int(rng, 800, 60000), follows=r_int(rng, 20, 600), external_url=1)
    elif kind == 'new_real':
        p.update(posts=r_int(rng, 5, 25), followers=r_int(rng, 40, 300), follows=r_int(rng, 60, 400))
        if rng.random() < 0.4:
            bio = ''
    else:  # private personal
        p.update(posts=r_int(rng, 20, 400), followers=r_int(rng, 100, 1500), follows=r_int(rng, 100, 1000), private=1)
    if platform == 'LinkedIn':
        p['private'] = 0
    return dict(username=username, full_name=full_name, bio=bio, **p)


def fake(rng, platform):
    f, l = rng.choice(FIRST), rng.choice(LAST)
    kind = rng.choice(['spam_bot', 'follow_farm', 'impersonator', 'scam', 'dormant', 'promo_bot'])
    digits = str(rng.randint(1000, 99999999))
    if kind == 'spam_bot':
        username = f'{f[:3]}{digits}'
        return dict(username=username, full_name=rng.choice(['', username, f.title()]), bio='',
                    profile_pic=int(rng.random() < 0.2), external_url=0, private=int(rng.random() < 0.3),
                    posts=r_int(rng, 0, 4), followers=r_int(rng, 0, 40), follows=r_int(rng, 300, 7500))
    if kind == 'follow_farm':
        username = f'{f}_{l}{digits[:4]}'
        return dict(username=username, full_name=f'{f.title()}{digits[:2]}', bio=rng.choice(['Follow for follow', '']),
                    profile_pic=int(rng.random() < 0.5), external_url=0, private=0,
                    posts=r_int(rng, 0, 8), followers=r_int(rng, 10, 150), follows=r_int(rng, 1500, 7500))
    if kind == 'impersonator':
        username = f'{f}{l}official{rng.randint(1, 9)}'
        return dict(username=username, full_name=username, bio=rng.choice(['Official backup account', '']),
                    profile_pic=1, external_url=int(rng.random() < 0.6), private=0,
                    posts=r_int(rng, 0, 6), followers=r_int(rng, 5, 120), follows=r_int(rng, 200, 3000))
    if kind == 'scam':
        username = f'{rng.choice(["crypto", "forex", "invest", "giveaway"])}_{f}{digits[:3]}'
        return dict(username=username, full_name=f'{f.title()} {digits[:3]}', bio=rng.choice(SCAM_BIOS),
                    profile_pic=int(rng.random() < 0.6), external_url=1, private=0,
                    posts=r_int(rng, 1, 15), followers=r_int(rng, 20, 400), follows=r_int(rng, 800, 6000))
    if kind == 'dormant':
        username = f'user{digits}'
        return dict(username=username, full_name='', bio='', profile_pic=0, external_url=0,
                    private=int(rng.random() < 0.5), posts=0, followers=r_int(rng, 0, 15), follows=r_int(rng, 0, 120))
    username = f'{rng.choice(["deals", "promo", "shop"])}{digits[:5]}'
    return dict(username=username, full_name=username, bio=rng.choice(SCAM_BIOS), profile_pic=int(rng.random() < 0.4),
                external_url=1, private=0, posts=r_int(rng, 0, 10), followers=r_int(rng, 0, 80), follows=r_int(rng, 500, 5000))


def generate(per_platform=30, seed=2026):
    rng = random.Random(seed)
    rows, seen = [], set()
    for platform in PLATFORMS:
        for i in range(per_platform):
            label = 'genuine' if i % 2 == 0 else 'fake'
            for _ in range(20):  # avoid duplicate usernames
                p = genuine(rng, platform) if label == 'genuine' else fake(rng, platform)
                if (platform, p['username']) not in seen:
                    break
            seen.add((platform, p['username']))
            rows.append({'platform': platform, **p, 'expected': label})
    return rows


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--per-platform', type=int, default=30)
    args = ap.parse_args()
    rows = generate(args.per_platform)
    OUT.parent.mkdir(exist_ok=True)
    with OUT.open('w', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f'Wrote {len(rows)} profiles across {len(PLATFORMS)} platforms -> {OUT}')
