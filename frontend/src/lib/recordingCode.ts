/** A file name as a recording code, in the alphabet the server accepts. `null` if nothing is left. */
export function recordingCode(fileName: string): string | null {
  const code = fileName
    .replace(/(\.csv)?(\.gz)?$/i, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  return code || null;
}
