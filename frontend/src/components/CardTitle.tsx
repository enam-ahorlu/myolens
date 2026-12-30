import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export function CardTitle({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <h2 className="card__title card__title--icon">
      <span className="tile-icon">
        <Icon name={icon} />
      </span>
      {children}
    </h2>
  );
}
