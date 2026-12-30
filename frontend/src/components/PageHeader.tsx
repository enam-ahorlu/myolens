/** The top of every page: where it sits, what it is, one line about it, and what can be done. */

import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Ridges } from "./Ridges";

export function PageHeader({
  title,
  icon,
  crumb,
  children,
  actions,
  steps,
}: {
  title: ReactNode;
  icon?: IconName;
  crumb?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  steps?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div className="page-header__scene" aria-hidden="true">
        <Ridges />
      </div>
      {crumb}
      <div className="page-header__row">
        {icon && (
          <span className="tile-icon tile-icon--large">
            <Icon name={icon} size={24} />
          </span>
        )}
        <div className="page-header__text">
          <h1 className="page__title">{title}</h1>
          {children}
        </div>
        {actions && <div className="row page-header__actions">{actions}</div>}
      </div>
      {steps}
    </div>
  );
}
