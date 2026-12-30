/** Help, reachable from the same place on every page (WCAG 3.2.6), signed in or not. */

import { Link } from "react-router-dom";
import { CardTitle } from "../components/CardTitle";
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
      <PageHeader title="Help" icon="info">
        <p className="page-header__sub">How to get from a recording to its results.</p>
      </PageHeader>

      <section className="card">
        <CardTitle icon="wave">The steps</CardTitle>
        <HowItWorks />
      </section>

      <section className="card">
        <CardTitle icon="layers">Practise first</CardTitle>
        <p>
          The example is a real recording of a healthy volunteer, from the public SIAT-LLMD dataset.
          It opens under a participant called PRACTICE, apart from your own, so nothing you try there
          can affect them.
        </p>
        {user ? <PracticeButton /> : <Link to="/login">Sign in to practise</Link>}
      </section>

      <section className="card">
        <CardTitle icon="file">What a file needs</CardTitle>
        <ul>
          <li>CSV, or CSV compressed as .gz, with the column names in the first row.</li>
          <li>1920 samples a second. A Time column in seconds lets MyoLens check this.</li>
          <li>No gaps or empty cells. MyoLens does not fill in missing signal.</li>
          <li>A session: one continuous recording of up to ten minutes.</li>
          <li>
            A calibration: the same columns plus one called <code>label</code>, holding WAK for level
            walking, UPS for stair ascent, DNS for stair descent or STDUP for sit to stand.
          </li>
        </ul>
        <p>The nine muscle columns, in this order:</p>
        <ol className="columns">
          {CHANNELS.map((channel) => (
            <li key={channel}>
              <code>{channel}</code>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <CardTitle icon="chart">What the words mean</CardTitle>
        <Glossary />
      </section>

      <section className="card">
        <CardTitle icon="alert">Before you rely on a result</CardTitle>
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
