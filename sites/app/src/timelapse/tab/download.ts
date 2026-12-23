/** Saves the file behind an object url under a name, as if the user had clicked a link to it. */
export function downloadFile(url: string, fileName: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
}
