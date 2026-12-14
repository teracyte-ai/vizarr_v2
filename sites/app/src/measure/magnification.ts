import type { PixelSize } from "./pixels";

/** One pixel of the camera, in micrometers. */
const CAMERA_PIXEL = 2.74;

/** The name given to the plate that holds an assay's fields of view. */
const PLATE_NAME = "FOV Grid";

/** The magnification of an assay, by its plate's rows and columns. Each has its own grid. */
const MAGNIFICATIONS = new Map<string, number>([
  ["6x5", 4],
  ["14x11", 10],
  ["28x22", 20],
]);

/** The part of a Zarr group's attributes that describes a plate. */
export interface PlateAttrs {
  plate?: { name?: string; rows?: unknown[]; columns?: unknown[] };
}

/** What one image pixel covers on the sample: the camera's pixel, divided by the magnification. */
export function pixelSizeAt(magnification: number): PixelSize {
  const size = CAMERA_PIXEL / magnification;

  return { x: size, y: size, unit: "µm", magnification };
}

/** The magnification a plate was imaged at, or null when it is not one of existing grids. */
export function magnificationOf({ plate }: PlateAttrs): number | null {
  if (plate?.name !== PLATE_NAME) {
    return null;
  }

  return MAGNIFICATIONS.get(`${plate.rows?.length}x${plate.columns?.length}`) ?? null;
}

/**
 * Where to read the attributes of the plate an image belongs to, or null when the image is
 * not inside a Zarr. An image made of cropped wells has a grid that says nothing about
 * magnification, so it uses the plate its wells were cropped from.
 */
export function plateAttrsUrl(sourceUrl: string): string | null {
  const match = sourceUrl.match(/^([^?]*\/)([^/?]+)\.zarr(?=[/?]|$)[^?]*(\?.*)?$/);
  if (!match) {
    return null;
  }
  const [, folder, name, query = ""] = match;
  const plate = name === "wells_viewer" ? folder.split("/").at(-3) : name;

  return `${folder}${plate}.zarr/.zattrs${query}`;
}
