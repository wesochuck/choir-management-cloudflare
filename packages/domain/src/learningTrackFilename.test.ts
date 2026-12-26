import { describe, expect, it } from "vitest";

import { learningTrackFileName, type LearningTrackFileNameRoster } from "./learningTrackFilename";

const rosterConfiguration: LearningTrackFileNameRoster = {
  sections: [
    { code: "S", name: "Sopranos" },
    { code: "TB", name: "Tenors & Basses" },
  ],
  voiceParts: [
    { fullName: "Soprano 1", label: "S1" },
    { fullName: "Bass 2", label: "B2" },
  ],
};

const trackLabels: Readonly<Record<string, string>> = {
  B2: "Bass 2",
  S: "Sopranos",
  S1: "Soprano 1",
  TB: "Tenors & Basses",
  tutti: "Choir Mix",
};

describe("learningTrackFileName", () => {
  it("formats title and part name as a lowercase hyphenated mp3 filename", () => {
    expect(learningTrackFileName("Amazing Grace", "S1", rosterConfiguration)).toBe(
      "amazing-grace-soprano-1.mp3",
    );
    expect(learningTrackFileName("Messiah / Part 1", "tutti", rosterConfiguration)).toBe(
      "messiah-part-1-full-mix.mp3",
    );
    expect(learningTrackFileName("O'er the Fields (Café)", "S", rosterConfiguration)).toBe(
      "oer-the-fields-cafe-sopranos.mp3",
    );
  });

  it("produces identical filenames for roster configuration and practice-player trackLabels", () => {
    expect(learningTrackFileName("Messiah / Part 1", "tutti", trackLabels)).toBe(
      learningTrackFileName("Messiah / Part 1", "tutti", rosterConfiguration),
    );
    expect(learningTrackFileName("Amazing Grace", "S1", trackLabels)).toBe(
      learningTrackFileName("Amazing Grace", "S1", rosterConfiguration),
    );
    expect(learningTrackFileName("Amazing Grace", "TB", trackLabels)).toBe(
      learningTrackFileName("Amazing Grace", "TB", rosterConfiguration),
    );
  });

  it("handles missing context, default choral abbreviations, and custom keys", () => {
    expect(learningTrackFileName("Hallelujah Chorus", "T2")).toBe("hallelujah-chorus-tenor-2.mp3");
    expect(learningTrackFileName("Hallelujah Chorus", "descant", null)).toBe(
      "hallelujah-chorus-descant.mp3",
    );
    expect(learningTrackFileName("Hallelujah Chorus", "B2", undefined)).toBe(
      "hallelujah-chorus-bass-2.mp3",
    );
  });

  it("handles empty title or empty part key safely", () => {
    expect(learningTrackFileName("", "", rosterConfiguration)).toBe("learning-track.mp3");
    expect(learningTrackFileName("   ", "S1", rosterConfiguration)).toBe("soprano-1.mp3");
    expect(learningTrackFileName("Amazing Grace", "", rosterConfiguration)).toBe(
      "amazing-grace.mp3",
    );
  });

  it("bounds long titles to 255 characters while preserving the part name suffix", () => {
    const fileName = learningTrackFileName("x".repeat(500), "S1", rosterConfiguration);
    expect(fileName).toHaveLength(255);
    expect(fileName.endsWith("-soprano-1.mp3")).toBe(true);
  });

  it("ignores Object.prototype keys safely without crashing", () => {
    for (const key of ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"]) {
      expect(learningTrackFileName("Amazing Grace", key)).toBe(
        `amazing-grace-${key.toLowerCase().replace(/[^a-z0-9]+/g, "")}.mp3`,
      );
      expect(learningTrackFileName("Amazing Grace", key, trackLabels)).toBe(
        `amazing-grace-${key.toLowerCase().replace(/[^a-z0-9]+/g, "")}.mp3`,
      );
      expect(learningTrackFileName("Amazing Grace", key, rosterConfiguration)).toBe(
        `amazing-grace-${key.toLowerCase().replace(/[^a-z0-9]+/g, "")}.mp3`,
      );
    }
    expect(learningTrackFileName("Amazing Grace", "toString_1")).toBe(
      "amazing-grace-tostring-1.mp3",
    );
  });
});
