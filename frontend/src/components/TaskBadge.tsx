/**
 * A movement's name beside a square of its colour, the same colour as on the timeline.
 *
 * The colour is always accompanied by the task name. Colour is the fast path, not the only path:
 * a reader scans the timeline by colour and confirms by reading, and a reader who cannot
 * distinguish two hues still gets the answer.
 */
import { TASK_COLOUR_VAR, TASK_LABEL, type Task } from "../lib/tasks";

export function TaskBadge({ task, abbreviated = false }: { task: Task; abbreviated?: boolean }) {
  return (
    <span className="task-badge" title={TASK_LABEL[task]}>
      <span className="task-badge__colour" style={{ backgroundColor: TASK_COLOUR_VAR[task] }} />
      {abbreviated ? task : TASK_LABEL[task]}
    </span>
  );
}
