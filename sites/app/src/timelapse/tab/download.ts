/** How much of a file goes into a `Blob` as one piece. Browsers refuse a piece of about 2 GB. */
const PIECE_BYTES = 2 ** 28;

/** The finished file, for the player and the download. */
export function videoBlob(bytes: Uint8Array, pieceBytes: number = PIECE_BYTES): Blob {
  const pieces = Array.from({ length: Math.ceil(bytes.length / pieceBytes) }, (_, index) =>
    bytes.subarray(index * pieceBytes, (index + 1) * pieceBytes),
  );

  return new Blob(pieces, { type: "video/mp4" });
}

/** Saves the file behind an object url under a name, as if the user had clicked a link to it. */
export function downloadFile(url: string, fileName: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
}
