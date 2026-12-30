import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { practiceParticipant } from "../lib/practice";

export function PracticeButton() {
  const navigate = useNavigate();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function start() {
    setState("busy");
    try {
      navigate(`/participants/${(await practiceParticipant()).id}`);
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <button
        type="button"
        className="button button--secondary"
        disabled={state === "busy"}
        onClick={() => void start()}
      >
        {state === "busy" ? "Opening…" : "Practise with an example"}
      </button>
      {state === "failed" && <p role="alert">Could not open the example. Please try again.</p>}
    </>
  );
}
