/** The top of every page: where it sits, what it is, one line about it, and what can be done. */

import type { ReactNode } from "react";

export function PageHeader({
  title,
  crumb,
  children,
  actions,
  steps,
}: {
  title: ReactNode;
  crumb?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  steps?: ReactNode;
}) {
  return (
    <div className="page-header">
      {crumb}
      <div className="page-header__row">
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
