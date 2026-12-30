import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { usePageTitle } from "../lib/pageTitle";

export function NotFoundPage() {
  usePageTitle("Page not found");
  return (
    <div className="page">
      <PageHeader title="Page not found" icon="info" />
      <section className="card empty">
        <span className="tile-icon tile-icon--large">
          <Icon name="wave" size={24} />
        </span>
        <p>There is nothing at this address. The link may be old or mistyped.</p>
        <p>
          <Link className="button" to="/">
            Go to participants
          </Link>
        </p>
      </section>
    </div>
  );
}
