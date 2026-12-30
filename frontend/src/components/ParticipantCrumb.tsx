/** The way back to the participant, naming them, so a reviewer can see whose data is on screen. */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Icon } from "./Icon";

export function ParticipantCrumb({ participantId }: { participantId: string }) {
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getParticipant(participantId)
      .then((participant) => {
        if (!cancelled) setCode(participant.code);
      })
      // The link still works without the code, and the page reports its own load failures.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [participantId]);

  return (
    <p className="crumb">
      <Link to={`/participants/${participantId}`}>
        <Icon name="back" size={16} /> Participant{code && ` ${code}`}
      </Link>
    </p>
  );
}
