import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PLACEMENT, PlacementGuide } from "./PlacementGuide";

describe("PlacementGuide", () => {
  it("covers the montage's nine channels, in the order of backend/app/domain/montage.py", () => {
    expect(PLACEMENT.map((row) => row.channel)).toEqual([
      "tensor fascia lata",
      "rectus femoris",
      "vastus medialis",
      "semimembranosus",
      "upper tibialis anterior",
      "lower tibialis anterior",
      "lateral gastrocnemius",
      "medial gastrocnemius",
      "soleus",
    ]);
  });

  it("warns that swapped electrodes are not detected", () => {
    render(<PlacementGuide />);
    expect(screen.getByText(/cannot tell when two electrodes are swapped/)).toBeInTheDocument();
  });
});
