/** What to tell MyoLens before it labels a recording: one file or many. */

import { TASKS, TASK_LABEL, type Task } from "../lib/tasks";

export function MovementChoice({
  performed,
  onPerformed,
  useChecked,
  onUseChecked,
  disabled,
  many = false,
}: {
  performed: Task[];
  onPerformed: (tasks: Task[]) => void;
  useChecked: boolean;
  onUseChecked: (use: boolean) => void;
  disabled: boolean;
  /** The choice covers several recordings. */
  many?: boolean;
}) {
  return (
    <>
      <fieldset disabled={disabled}>
        <legend>Movements performed in {many ? "these recordings" : "this recording"}</legend>
        {TASKS.map((task) => (
          <label key={task} className="row">
            <input
              type="checkbox"
              checked={performed.includes(task)}
              onChange={(event) =>
                onPerformed(
                  TASKS.filter((t) => (t === task ? event.target.checked : performed.includes(t))),
                )
              }
            />
            {TASK_LABEL[task]}
          </label>
        ))}
        <p className="muted">
          {many
            ? "Untick a movement only if it happened in none of these files."
            : "Untick any movement that did not happen, so nothing is labelled as it. Leave a movement ticked if you are not sure."}
        </p>
      </fieldset>
      <label className="row">
        <input
          type="checkbox"
          checked={useChecked}
          onChange={(event) => onUseChecked(event.target.checked)}
          disabled={disabled}
        />
        Learn from this participant&rsquo;s checked recordings, once there are five
      </label>
    </>
  );
}
