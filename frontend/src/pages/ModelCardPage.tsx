/**
 * The model card (H1): version, SHA-256, training protocol, both accuracy regimes labelled,
 * held-out validation, montage, failure modes, intended use -- read from the backend's
 * `GET /v1/models/current`, which reads it in turn from the artefact directory's manifest so
 * this page can never drift from what is actually deployed.
 *
 * Deliberately outside `RequireAuth` (see `App.tsx`) and fetched with `auth: false`: it carries
 * no participant data, and the whole point of H1 is that provenance can be checked without
 * first signing in.
 */

import { useEffect, useState } from "react";
import { ApiError, api, type ModelCard } from "../lib/api";
import { CardTitle } from "../components/CardTitle";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { StatusChip } from "../components/StatusChip";
import { formatDate } from "../lib/format";
import { usePageTitle } from "../lib/pageTitle";
import { taskName } from "../lib/review";

const SECTIONS = [
  { id: "use", name: "Intended use" },
  { id: "accuracy", name: "Accuracy" },
  { id: "failures", name: "Where it fails" },
  { id: "held-out", name: "Held-out check" },
  { id: "training", name: "Model and training" },
  { id: "inputs", name: "Muscles and movements" },
];

export function ModelCardPage() {
  usePageTitle("Model card");
  const [card, setCard] = useState<ModelCard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setCard(await api.getModelCard());
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load the model card.");
      }
    })();
  }, []);

  const main = card?.loso_accuracy.find((regime) => regime.describes_this_system);

  return (
    <div className="page">
      <PageHeader title="Model card" icon="layers">
        <p className="page-header__sub">
          What the model behind MyoLens is, how well it does, and where it fails.
        </p>
      </PageHeader>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {!card && !error && <Loading what="the model card" />}

      {card && (
        <>
          <section className="card">
            <CardTitle icon="layers">In short</CardTitle>
            <p>
              MyoLens reads nine muscle signals from one leg and labels each moment as one of four
              movements: {card.classes.map(taskName).join(", ").toLowerCase()}. It proposes, and a
              person checks.
            </p>
            {main && (
              <p>
                <strong>It scored {main.macro_f1.toFixed(3)}, where 1 is perfect,</strong> across{" "}
                {main.n_subjects} healthy adults, each tested by a model that had never seen them.
                The score is macro-F1, which counts all four movements equally.
              </p>
            )}
            <p>
              It has not been tested on patients, and it is not a medical device. Read where it
              fails before you rely on a result.
            </p>
            <nav aria-label="On this page">
              <ul className="tags">
                {SECTIONS.map(({ id, name }) => (
                  <li key={id}>
                    <a href={`#${id}`}>{name}</a>
                  </li>
                ))}
              </ul>
            </nav>
          </section>

          <section className="card" id="use">
            <CardTitle icon="info">Intended use</CardTitle>
            {card.intended_use.split("\n\n").map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </section>

          <section className="card" id="accuracy">
            <CardTitle icon="chart">Accuracy: leave-one-subject-out, 40 subjects</CardTitle>
            <div className="figures">
              {card.loso_accuracy.map((regime) => (
                <div
                  key={regime.regime}
                  className={regime.describes_this_system ? "figure figure--main" : "figure"}
                >
                  <span className="figure__value">{regime.macro_f1.toFixed(3)}</span>
                  <span className="figure__name">
                    Macro-F1, <strong>{regime.regime}</strong> normalisation
                  </span>
                  <StatusChip
                    tone={regime.describes_this_system ? "verified" : "excluded"}
                    label={regime.describes_this_system ? "Describes this system" : "Not this system"}
                  />
                  <span className="muted">{regime.label}</span>
                </div>
              ))}
            </div>
            <p className="muted">
              These are the figures to quote. FR-09 requires an accuracy figure to carry the
              regime that produced it, because they differ and only one of them describes what
              this service runs.
            </p>
          </section>

          <section className="card" id="failures">
            <CardTitle icon="alert">Known failure modes</CardTitle>
            <ul aria-label="Failure modes">
              {card.failure_modes.map((mode, i) => (
                <li key={i}>{mode}</li>
              ))}
            </ul>
          </section>

          <section className="card" id="held-out">
            <CardTitle icon="chart">Held-out check: 3 subjects, indicative only</CardTitle>
            <table>
              <thead>
                <tr>
                  <th>Configuration</th>
                  <th className="num">Macro-F1</th>
                  <th className="num">Balanced accuracy</th>
                  <th className="num">Windows evaluated</th>
                </tr>
              </thead>
              <tbody>
                {card.accuracy_regimes.map((regime) => (
                  <tr key={regime.predictor}>
                    <td>{regime.label}</td>
                    <td className="num">{regime.macro_f1.toFixed(3)}</td>
                    <td className="num">{regime.balanced_acc.toFixed(3)}</td>
                    <td className="num">{regime.n_windows}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">
              An independent check that the deployed artefacts behave, on three subjects withheld
              from their training set. It runs <em>higher</em> than the leave-one-subject-out
              figure above, which is what three subjects can do. It is indicative, and not a
              substitute for the n = 40 result.
            </p>
          </section>

          <div className="trio" id="training">
            <section className="card">
              <CardTitle icon="layers">Active model</CardTitle>
              <p className="muted">
                {card.active_predictor} &middot; {card.active_version}
              </p>
              <p className="muted break-anywhere">
                SHA-256: {card.active_sha256}
              </p>
            </section>
            <section className="card">
              <CardTitle icon="people">Held-out validation</CardTitle>
              <p className="muted">
                {card.held_out_validation.training_subjects_n} training subjects, held out subjects{" "}
                {card.held_out_validation.holdout_subjects.join(", ")} &middot;{" "}
                {card.held_out_validation.n_windows} windows &middot; seed{" "}
                {card.held_out_validation.seed}
              </p>
            </section>
            <section className="card">
              <CardTitle icon="dial">Training protocol</CardTitle>
              <p className="muted">
                Prepared {formatDate(card.training_protocol.created_utc)} &middot;{" "}
                {card.training_protocol.window_ms} ms window, {card.training_protocol.step_ms} ms
                step &middot; band-pass {card.training_protocol.bandpass_hz.join("-")} Hz, order{" "}
                {card.training_protocol.bandpass_order} &middot; {card.training_protocol.envelope_ms}{" "}
                ms envelope
              </p>
              <p className="muted">Normalisation: {card.training_protocol.normalisation_mode}</p>
            </section>
          </div>

          <section className="card" id="inputs">
            <CardTitle icon="electrode">Montage &amp; classes</CardTitle>
            <p className="muted">Contract version {card.montage_contract_version}</p>
            <ul aria-label="Montage channels" className="tags">
              {card.montage_channels.map((channel) => (
                <li key={channel}>{channel}</li>
              ))}
            </ul>
            <p className="muted">Classes: {card.classes.join(", ")}</p>
          </section>
        </>
      )}
    </div>
  );
}
