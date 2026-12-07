"""Pack per-object measurements as an AnnData table, plus a label image per image, for vizarr.

The tables plugin (@biongff/anndata-zarr) colours a label image from an AnnData table by row
position: row i colours label value i + 1. This tool writes the two halves so they line up:

- the table has one row per object id, ordered 1..N (row i is id i + 1); ids with no data are
  kept as empty rows so the order never shifts;
- each image's label image fills every object's disc with its id.

Objects are discs: a positions table gives each id its centre (x, y) and radius (r), and the
image it belongs to. Values come from a second table keyed by the same id, either wide (one row
per object) or long (one row per object and, say, channel; see --pivot).

    python pack.py --positions positions.parquet --values values.csv \\
        --features intensity_mean,area --categories cell_type --json-columns model_outputs \\
        --pivot channel --pivot-names 0=DAPI,1=GFP --clip 1 99 \\
        --images 7 4 --image-shape 4600 5320 --out out/
"""

import argparse
import json
import zipfile
from pathlib import Path

import anndata as ad
import numpy as np
import pandas as pd
import zarr
from numcodecs import Blosc

AXES = {
    "tczyx": [
        {"name": "t", "type": "time"},
        {"name": "c", "type": "channel"},
        {"name": "z", "type": "space"},
        {"name": "y", "type": "space"},
        {"name": "x", "type": "space"},
    ],
    "zyx": [{"name": "z", "type": "space"}, {"name": "y", "type": "space"}, {"name": "x", "type": "space"}],
    "yx": [{"name": "y", "type": "space"}, {"name": "x", "type": "space"}],
}


def read_table(path: Path) -> pd.DataFrame:
    """Read a CSV, a parquet file, or the first CSV inside a zip (metadata CSVs are skipped)."""
    if path.suffix == ".parquet":
        return pd.read_parquet(path)
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as archive:
            names = [n for n in archive.namelist() if n.endswith(".csv") and not n.endswith("_metadata.csv")]
            if not names:
                raise SystemExit(f"No data CSV in {path}")
            return pd.read_csv(archive.open(names[0]))
    return pd.read_csv(path)


def apply_filters(frame: pd.DataFrame, rules: list[str]) -> pd.DataFrame:
    """Keep rows matching every COLUMN=VALUE rule whose column the table has."""
    for rule in rules:
        column, wanted = rule.split("=", 1)
        if column in frame.columns:
            frame = frame[frame[column].astype(str) == wanted]
    return frame


def as_label(value) -> str:
    """A category name for a value, with missing values named "(none)"."""
    return "(none)" if pd.isna(value) else str(value)


def parse_mapping(text: str | None) -> dict[str, str]:
    """Parse "a=b,c=d" into a dict."""
    if not text:
        return {}
    return dict(item.split("=", 1) for item in text.split(","))


def flatten_json(column: pd.Series, ids: pd.Series) -> pd.DataFrame:
    """Flatten a column of JSON objects into dotted columns, keeping the first value per id."""
    rows = {}

    def walk(prefix: str, value, out: dict) -> None:
        if isinstance(value, dict):
            for key, inner in value.items():
                walk(f"{prefix}.{key}" if prefix else key, inner, out)
        else:
            out[prefix] = value

    for object_id, raw in zip(ids, column):
        if object_id in rows or pd.isna(raw):
            continue
        flat: dict = {}
        walk("", json.loads(raw), flat)
        rows[object_id] = flat
    return pd.DataFrame.from_dict(rows, orient="index")


def build_table(args: argparse.Namespace, positions: pd.DataFrame, values: pd.DataFrame) -> ad.AnnData:
    """Build the AnnData table: obs (colour-by columns) and X (features), one row per id."""
    max_id = int(max(positions[args.id].max(), values[args.id].max()))
    index = pd.RangeIndex(1, max_id + 1, name=args.id)
    if max_id > 10 * positions[args.id].nunique():
        print(f"Warning: ids reach {max_id} for {positions[args.id].nunique()} objects; the table is mostly empty rows")

    obs = positions.drop_duplicates(args.id).set_index(args.id)[[args.image, *args.position_columns]].reindex(index)
    obs[args.image] = pd.Categorical(obs[args.image].map(lambda v: "" if pd.isna(v) else f"{args.image} {v}"))
    for column in args.position_columns:
        obs[column] = obs[column].astype("float32")

    for column in args.categories:
        first = values.drop_duplicates(args.id).set_index(args.id)[column].reindex(index)
        obs[column] = pd.Categorical(first.map(as_label))

    for column in args.json_columns:
        flat = flatten_json(values[column], values[args.id]).reindex(index)
        for name in flat.columns:
            if flat[name].isna().all():
                continue
            numeric = pd.to_numeric(flat[name], errors="coerce")
            if numeric.notna().sum() == flat[name].notna().sum():
                obs[name] = numeric.astype("float32")
            else:
                obs[name] = pd.Categorical(flat[name].map(as_label))

    renames = parse_mapping(args.feature_names)
    pivot_names = parse_mapping(args.pivot_names)
    if args.pivot:
        wide = values.groupby([args.id, args.pivot])[args.features].mean().unstack(args.pivot)
        wide.columns = [
            f"{pivot_names.get(str(level), str(level))} {renames.get(feature, feature)}" for feature, level in wide.columns
        ]
    else:
        wide = values.groupby(args.id)[args.features].mean()
        wide.columns = [renames.get(feature, feature) for feature in wide.columns]
    wide = wide.reindex(index)
    if args.clip:
        low, high = np.nanpercentile(wide.to_numpy(dtype="float64"), args.clip, axis=0)
        wide = wide.clip(lower=low, upper=high, axis=1)

    obs.index = obs.index.astype(str)
    var = pd.DataFrame(index=pd.Index(wide.columns, name="feature"))
    return ad.AnnData(X=wide.to_numpy(dtype="float32"), obs=obs, var=var)


def render_level(objects: pd.DataFrame, id_column: str, height: int, width: int, factor: int) -> np.ndarray:
    """Draw each object's disc, filled with its id, at one pyramid level."""
    plane = np.zeros((height, width), dtype=np.uint32)
    for object_id, x, y, r in objects[[id_column, "x", "y", "r"]].itertuples(index=False):
        cx, cy, radius = x / factor, y / factor, max(1.0, r / factor)
        x0, x1 = max(0, int(cx - radius)), min(width, int(cx + radius) + 1)
        y0, y1 = max(0, int(cy - radius)), min(height, int(cy + radius) + 1)
        if x0 >= x1 or y0 >= y1:
            continue
        yy, xx = np.ogrid[y0:y1, x0:x1]
        plane[y0:y1, x0:x1][(xx - cx) ** 2 + (yy - cy) ** 2 <= radius**2] = object_id
    return plane


def write_label(path: Path, objects: pd.DataFrame, args: argparse.Namespace) -> None:
    """Write an OME-NGFF 0.4 label image whose non-spatial axes all have size 1.

    vizarr shows a size-1 axis at plane 0 whatever the image's own selection, so the one plane
    is drawn at every timepoint and z of the image it is paired with.
    """
    height, width = args.image_shape
    axes = AXES[args.axes]
    leading = (1,) * (len(axes) - 2)
    root = zarr.open_group(str(path), mode="w")
    compressor = Blosc(cname="zstd", clevel=3, shuffle=Blosc.SHUFFLE)
    datasets = []
    for level in range(args.levels):
        factor = 2**level
        level_h, level_w = height // factor, width // factor
        array = root.create_dataset(
            str(level), shape=(*leading, level_h, level_w), chunks=(*leading, args.chunk, args.chunk),
            dtype="<u4", compressor=compressor, fill_value=0, dimension_separator="/",
        )
        array[(0,) * len(leading)] = render_level(objects, args.id, level_h, level_w, factor)
        scale = [1.0] * len(leading) + [float(factor), float(factor)]
        datasets.append({"path": str(level), "coordinateTransformations": [{"type": "scale", "scale": scale}]})
    root.attrs["multiscales"] = [{"version": "0.4", "name": path.stem, "axes": axes, "datasets": datasets}]
    root.attrs["image-label"] = {"version": "0.4"}


def main() -> None:
    """Build the table and the requested images' label images."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--positions", required=True, type=Path, help="table with id, image, x, y, r")
    parser.add_argument("--values", required=True, type=Path, help="table of values keyed by id (csv, parquet, zip)")
    parser.add_argument("--id", default="global_index", help="object id column in both tables (label value)")
    parser.add_argument("--values-id", help="id column in the values table, if named differently")
    parser.add_argument("--image", default="fov_index", help="column saying which image an object is in")
    parser.add_argument("--position-columns", default="x,y", help="positions columns to keep as numeric obs")
    parser.add_argument("--features", default="", help="numeric value columns for X, comma separated")
    parser.add_argument("--feature-names", help="short display names, e.g. well_intensity_mean=intensity mean")
    parser.add_argument("--categories", default="", help="value columns to keep as categorical obs")
    parser.add_argument("--json-columns", default="", help="value columns holding JSON objects to flatten")
    parser.add_argument("--pivot", help="long-format column (e.g. channel) to spread features over")
    parser.add_argument("--pivot-names", help="display names for pivot values, e.g. 0=DAPI,1=GFP")
    parser.add_argument("--filter", action="append", default=[], help="keep rows where COLUMN=VALUE (both tables)")
    parser.add_argument("--clip", type=float, nargs=2, metavar=("LOW", "HIGH"), help="clip features to percentiles")
    parser.add_argument("--images", nargs="*", default=[], help="image keys to write label images for")
    parser.add_argument("--image-shape", type=int, nargs=2, metavar=("HEIGHT", "WIDTH"))
    parser.add_argument("--axes", choices=sorted(AXES), default="tczyx", help="label axes, matching the image's")
    parser.add_argument("--levels", type=int, default=5)
    parser.add_argument("--chunk", type=int, default=2048)
    parser.add_argument("--name", default="table", help="output table name (<name>.anndata.zarr)")
    parser.add_argument("--out", type=Path, default=Path("out"))
    args = parser.parse_args()

    args.features = [c for c in args.features.split(",") if c]
    args.categories = [c for c in args.categories.split(",") if c]
    args.json_columns = [c for c in args.json_columns.split(",") if c]
    args.position_columns = [c for c in args.position_columns.split(",") if c]
    if args.images and not args.image_shape:
        parser.error("--image-shape is required with --images")

    positions = read_table(args.positions)
    values = read_table(args.values)
    if args.values_id:
        values = values.rename(columns={args.values_id: args.id})
    positions = apply_filters(positions, args.filter)
    values = apply_filters(values, args.filter)
    args.out.mkdir(parents=True, exist_ok=True)

    table = build_table(args, positions, values)
    table_path = args.out / f"{args.name}.anndata.zarr"
    table.write_zarr(table_path)
    print(f"Table: {table.n_obs} rows ({args.id} 1..{table.n_obs}), {table.n_vars} features "
          f"{list(table.var_names)}, obs {list(table.obs.columns)} -> {table_path}")

    for image in args.images:
        objects = positions[positions[args.image].astype(str) == str(image)].drop_duplicates(args.id)
        label_path = args.out / f"{args.image}{image}_{args.id}.zarr"
        write_label(label_path, objects, args)
        print(f"{args.image} {image}: {len(objects)} objects -> {label_path}")


if __name__ == "__main__":
    main()
