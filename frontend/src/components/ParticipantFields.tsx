/** The fields of a participant's record, the same for registering and for editing. */

import type { AffectedSide, AgeBand, Participant, ParticipantInput, Sex } from "../lib/api";
import { AGE_BANDS, SEXES, SIDES, formatBand } from "../lib/participants";

/** A record being filled in. Nothing is chosen for the clinician, so a choice can still be empty. */
export interface ParticipantDraft {
  code: string;
  age_band: AgeBand | "";
  sex: Sex | "";
  affected_side: AffectedSide | "";
  notes: string;
}

export const EMPTY_DRAFT: ParticipantDraft = {
  code: "",
  age_band: "",
  sex: "",
  affected_side: "",
  notes: "",
};

export function draftOf({ code, age_band, sex, affected_side, notes }: Participant): ParticipantDraft {
  return { code, age_band, sex, affected_side, notes };
}

/** The draft as the API takes it, or `null` while a choice is still open. */
export function completed({ age_band, sex, affected_side, ...rest }: ParticipantDraft): ParticipantInput | null {
  return age_band && sex && affected_side ? { ...rest, age_band, sex, affected_side } : null;
}

function Choice<Value extends string>({
  id,
  label,
  value,
  options,
  word = (option) => option,
  onChange,
}: {
  id: string;
  label: string;
  value: Value | "";
  options: Value[];
  word?: (option: Value) => string;
  onChange: (value: Value) => void;
}) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <select id={id} required value={value} onChange={(e) => onChange(e.target.value as Value)}>
        <option value="" disabled>
          Choose…
        </option>
        {options.map((option) => (
          <option key={option} value={option}>
            {word(option)}
          </option>
        ))}
      </select>
    </>
  );
}

export function ParticipantFields({
  draft,
  onChange,
}: {
  draft: ParticipantDraft;
  onChange: (draft: ParticipantDraft) => void;
}) {
  const set = (change: Partial<ParticipantDraft>) => onChange({ ...draft, ...change });
  return (
    <>
      <label htmlFor="code">Code</label>
      <input
        id="code"
        required
        placeholder="e.g. P-014, never a name"
        value={draft.code}
        onChange={(e) => set({ code: e.target.value })}
      />
      <Choice
        id="age-band"
        label="Age band"
        value={draft.age_band}
        options={AGE_BANDS}
        word={formatBand}
        onChange={(age_band) => set({ age_band })}
      />
      <Choice id="sex" label="Sex" value={draft.sex} options={SEXES} onChange={(sex) => set({ sex })} />
      <Choice
        id="side"
        label="Affected side"
        value={draft.affected_side}
        options={SIDES}
        onChange={(affected_side) => set({ affected_side })}
      />
      <label htmlFor="notes">Notes (optional)</label>
      <textarea id="notes" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
    </>
  );
}
