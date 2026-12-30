/**
 * Choosing a recording. The browser's own file input, stretched invisibly over the whole box, so
 * clicking anywhere, dropping a file and the keyboard all work without any code of ours.
 */

import { UPLOAD_ACCEPT } from "../lib/api";
import { Icon } from "./Icon";

function size(bytes: number): string {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

export function FilePicker({
  id,
  label,
  file,
  onChoose,
  disabled,
}: {
  id: string;
  label: string;
  file: File | null;
  onChoose: (file: File | null) => void;
  disabled: boolean;
}) {
  return (
    <div className={file ? "file-picker file-picker--chosen" : "file-picker"}>
      <span className="tile-icon tile-icon--large">
        <Icon name={file ? "file" : "upload"} size={24} />
      </span>
      <div className="file-picker__text">
        <label htmlFor={id}>{label}</label>
        <span className="file-picker__name">
          {file ? `${file.name} (${size(file.size)})` : "Drop a file here, or choose one"}
        </span>
        <span className="file-picker__hint">
          {file ? "Choose again to replace it" : "CSV, or CSV compressed as .gz"}
        </span>
      </div>
      <input
        // Emptied once a file is uploaded, so the same one can be chosen again.
        key={file ? "chosen" : "empty"}
        id={id}
        type="file"
        accept={UPLOAD_ACCEPT}
        onChange={(event) => onChoose(event.target.files?.[0] ?? null)}
        disabled={disabled}
      />
    </div>
  );
}
