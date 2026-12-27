import { describe, expect, it } from "vitest";
import { collectRecognitionTranscript } from "@/components/useGenieVoice";

describe("collectRecognitionTranscript", () => {
  it("keeps live interim words and finalized phrases in order without duplicates", () => {
    const results = [
      { 0: { transcript: "  show me  " }, isFinal: true, length: 1 },
      { 0: { transcript: "veg biryani" }, isFinal: true, length: 1 },
      { 0: { transcript: "  under 300 " }, isFinal: false, length: 1 },
    ];

    expect(collectRecognitionTranscript(results)).toEqual({
      finalText: "show me veg biryani",
      interimText: "under 300",
      combined: "show me veg biryani under 300",
    });
  });

  it("ignores empty result chunks cleanly", () => {
    const results = [
      { 0: { transcript: "   " }, isFinal: false, length: 1 },
      { 0: { transcript: "masala dosa" }, isFinal: false, length: 1 },
    ];

    expect(collectRecognitionTranscript(results)).toEqual({
      finalText: "",
      interimText: "masala dosa",
      combined: "masala dosa",
    });
  });
});
