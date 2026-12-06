# anndata-pack

Pack per-object measurements (cells, wells, any disc-shaped objects) as an AnnData table plus a
label image per image, so vizarr's tables plugin (`@biongff/anndata-zarr`) can colour every
object by any column.

## Why the two outputs must line up

The plugin colours a label image by **row position**: table row `i` colours label value `i + 1`.
It does not look at the table's index. So `pack.py` writes:

- a table with one row per object id, ordered `1..N`, where ids without data are kept as empty
  rows so the order never shifts;
- for each image, a label image where every object's disc is filled with its id.

Ids should therefore be positive integers that are unique across the images sharing a table,
and not far larger than the number of objects (the table has `max(id)` rows; the tool warns
when most of them would be empty).

## Inputs

- **Positions** (`--positions`): one row per object with the id (`--id`, default
  `global_index`), the image it is in (`--image`, default `fov_index`), and `x`, `y`, `r` in the
  image's full-resolution pixels.
- **Values** (`--values`): measurements keyed by the same id (`--values-id` if the column is
  named differently). Wide (one row per object) or long, with `--pivot` naming the column to
  spread features over, such as a channel. CSV, parquet, or a zip holding a CSV.

`--filter COLUMN=VALUE` (repeatable) keeps matching rows in whichever table has that column,
e.g. one timepoint and one z plane.

## Outputs (`--out`)

- `<name>.anndata.zarr`:
  - `X`: the `--features`, one per pivot value (`"<pivot name> <feature name>"`), optionally
    clipped to percentiles with `--clip 1 99` so a few extreme objects do not flatten the
    colour scale. The plugin lists these under **features** and colours them on a scale.
  - `obs`: the image key and `--position-columns` (numeric), `--categories` (categorical), and
    every leaf of the `--json-columns` objects, flattened to dotted names (numeric when every
    value is a number, otherwise categorical). The plugin lists these under **observations**;
    categorical columns get one colour per category and a legend.
- `<image><key>_<id>.zarr` for each of `--images`: an OME-NGFF 0.4 label image of
  `--image-shape HEIGHT WIDTH`, `--levels` pyramid levels, uint32. Its non-spatial axes have size
  1, which vizarr shows at every timepoint and z of the image; `--axes` must be a subset of the
  image's axes (default `tczyx`).

Keep feature names short: the plugin's feature list gives each name one line.

## Example

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt

.venv/bin/python pack.py \
    --positions positions.parquet --values measurements.csv --values-id object_id \
    --filter timepoint=8 --filter z_index=0 \
    --features intensity_mean,area --feature-names intensity_mean="intensity mean" \
    --pivot channel --pivot-names 0=DAPI,1=GFP --clip 1 99 \
    --json-columns model_outputs \
    --images 0 1 --image-shape 2048 2048 --name cells --out out

.venv/bin/python serve.py --dir out --port 8765            # add --azure ACCOUNT/CONTAINER to proxy private images
```

Then open vizarr with the image, its label image and the table, one of each per `source`:

```
http://localhost:5173/?source=<image url>&label=http://localhost:8765/data/fov_index0_global_index.zarr&anndata=http://localhost:8765/data/cells.anndata.zarr
```

With `serve.py --azure ACCOUNT/CONTAINER`, an image in that container is
`http://localhost:8765/blob/<path inside the container>`. The proxy reads it with a short-lived,
read-only user-delegation SAS made from your `az login`; the SAS never reaches the browser.

## Limits

- One table colours one label image per source, one column at a time. To compare two
  colourings, list the same image twice, each with its own `label` and `anndata`; the copies
  stack, so hide or fade one.
- Colour scales are fixed in the plugin (Viridis for numbers, Accent for categories).
- Objects are drawn as discs. Other shapes need a label image from elsewhere, with the same
  id-as-label-value rule.
