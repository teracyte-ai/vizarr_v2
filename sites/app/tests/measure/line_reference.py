"""Expected values for sites/app/tests/measure/line-means.test.ts, computed with numpy.

The test's fake image holds c * 1,000,000 + x * 1,000 + y at column x, row y of
channel c. This builds the same image as an array and applies the spec's line rule
(n = round(length) and at least 1; n + 1 samples evenly spaced from end to end; each
reads the pixel that contains it, the last column and row standing in for the far
edge), written apart from the TypeScript so that the two can disagree.

    python sites/app/tests/measure/line_reference.py

Python rounds halves to even and JavaScript rounds them up, so no line here is a
whole number and a half pixels long.
"""

import math

import numpy as np

WIDTH, HEIGHT, CHANNELS = 600, 400, 2

yy, xx = np.mgrid[0:HEIGHT, 0:WIDTH]
image = np.stack([c * 1_000_000 + xx * 1_000 + yy for c in range(CHANNELS)]).astype(
    np.float64
)

LINES = [
    ("inside one tile", (10.5, 20.5), (50.5, 20.5)),
    ("across tile edges", (250.2, 240.7), (270.9, 280.1)),
    ("to the far corner", (100.0, 390.0), (600.0, 400.0)),
    ("shorter than a pixel", (5.3, 5.3), (5.6, 5.4)),
]

for name, a, b in LINES:
    n = max(1, round(math.dist(a, b)))
    k = np.arange(n + 1)
    # The same order of operations as the TypeScript, so floor() sees the same numbers.
    xs = np.minimum(np.floor(a[0] + (b[0] - a[0]) * k / n), WIDTH - 1).astype(int)
    ys = np.minimum(np.floor(a[1] + (b[1] - a[1]) * k / n), HEIGHT - 1).astype(int)
    means = image[:, ys, xs].mean(axis=1)
    print(f"{name}: {n + 1} samples, means {[round(float(m), 6) for m in means]}")
