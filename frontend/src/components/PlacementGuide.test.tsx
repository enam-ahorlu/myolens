import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PLACEMENT } from "../lib/montage";
import { PlacementGuide } from "./PlacementGuide";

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

  it("draws all nine on either leg", () => {
    render(<PlacementGuide open />);
    const spots = () =>
      [...document.querySelectorAll(".leg__spot")].map((s) => s.getAttribute("transform"));
    const left = spots();
    expect(left).toHaveLength(9);
    fireEvent.click(screen.getByRole("button", { name: "Right leg" }));
    expect(spots()).toHaveLength(9);
    expect(spots()).not.toEqual(left);
  });
});
