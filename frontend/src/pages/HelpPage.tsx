/** Help, reachable from the same place on every page (WCAG 3.2.6), signed in or not. */

import { Link } from "react-router-dom";
import { Glossary } from "../components/Glossary";
import { PageHeader } from "../components/PageHeader";
import { PracticeButton } from "../components/PracticeButton";
import { HowItWorks } from "../components/RecentRecordings";
import { useAuth } from "../lib/auth";
import { CHANNELS } from "../lib/montage";
import { usePageTitle } from "../lib/pageTitle";

export function HelpPage() {
  usePageTitle("Help");
  const { user } = useAuth();
  return (
    <div className="page">
      <PageHeader title="Help">
        <p className="page-header__sub">How to get from a recording to its results.</p>
      </PageHeader>

      <section className="card">
        <h2 className="card__title">The steps</h2>
        <HowItWorks />
      </section>

      <section className="card">
        <h2 className="card__title">Practise first</h2>
        <p>
          The example is a real recording of a healthy volunteer, from the public SIAT-LLMD dataset.
          It opens under a participant called PRACTICE, apart from your own, so nothing you try there
          can affect them.
        </p>
        {user ? <PracticeButton /> : <Link to="/login">Sign in to practise</Link>}
      </section>

      <section className="card">
        <h2 className="card__title">What a file needs</h2>
        <ul>
          <li>CSV, or CSV compressed as .gz, with the column names in the first row.</li>
          <li>
            1500 to 4000 samples a second. MyoLens works at 1920 and converts other rates. A time
            column lets it check the rate.
          </li>
          <li>
            One column for each of the nine muscles. If your equipment uses other names or another
            order, MyoLens asks which is which and remembers it in this browser.
          </li>
          <li>No gaps or empty cells. MyoLens does not fill in missing signal.</li>
          <li>A session: one continuous recording of up to ten minutes.</li>
          <li>
            A calibration, if you make one: the same columns plus one that names the movement in each row: WAK for level
            walking, UPS for stair ascent, DNS for stair descent or STDUP for sit to stand.
          </li>
        </ul>
        <p>
          A file that already has these columns, in this order, in millivolts and at 1920 samples a
          second needs no questions:
        </p>
        <ol className="columns">
          {CHANNELS.map((channel) => (
            <li key={channel}>
              <code>{channel}</code>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <h2 className="card__title">Many recordings, and your own statistics</h2>
        <p>
          You can choose several files of one participant at once. MyoLens labels them in turn, and
          each waits for your review.
        </p>
        <p>
          Approved recordings can be downloaded as CSV tables, from a recording, a participant or the
          participants page. <strong>Results</strong> has one row for each movement in each
          recording. <strong>Movement times</strong> has one row for each bout, with what the model
          said and what you decided.
        </p>
      </section>

      <section className="card">
        <h2 className="card__title">What the words mean</h2>
        <Glossary />
      </section>

      <section className="card">
        <h2 className="card__title">Before you rely on a result</h2>
        <p>
          MyoLens labels every moment as one of four movements. It has no label for standing still or
          for anything else, so exclude those parts while reviewing. It also cannot tell when two
          electrodes are swapped.
        </p>
        <p>
          <Link to="/model-card">The model card</Link> says how accurate it is, and where it fails.
        </p>
      </section>
    </div>
  );
}
