/** A column heading that sorts its table. Pressing it again turns the order round. */

import type { ReactNode } from "react";
import { Icon } from "./Icon";

export type Sort<Column extends string> = { by: Column; down: boolean };

export function SortHeader<Column extends string>({
  column,
  sort,
  onSort,
  className,
  children,
}: {
  column: Column;
  sort: Sort<Column>;
  onSort: (sort: Sort<Column>) => void;
  className?: string;
  children: ReactNode;
}) {
  const active = sort.by === column;
  return (
    <th
      className={className}
      aria-sort={active ? (sort.down ? "descending" : "ascending") : undefined}
    >
      <button
        type="button"
        className="sort"
        onClick={() => onSort({ by: column, down: active ? !sort.down : true })}
      >
        {children}
        <span className={sort.down ? "sort__mark sort__mark--down" : "sort__mark"}>
          <Icon name="chevron" size={12} />
        </span>
      </button>
    </th>
  );
}
