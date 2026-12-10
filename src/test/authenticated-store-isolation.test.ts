import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getConnections, getRecords, getSkills, setActiveUserId } from "@/lib/skillbridge-store";

describe("authenticated store isolation", () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  afterEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  it("does not fall back to global demo skills, records, or connections for an authenticated user", () => {
    localStorage.setItem(
      "skillbridge:skills:v1",
      JSON.stringify([{ id: "demo", name: "Python", status: "verified" }]),
    );
    localStorage.setItem(
      "skillbridge:records:v1",
      JSON.stringify([{ id: "demo-record", skillName: "Python", outcome: "verified" }]),
    );
    localStorage.setItem(
      "skillbridge:connections:v2",
      JSON.stringify([{ id: "github", connected: true }]),
    );
    setActiveUserId("user-1");

    expect(getSkills()).toEqual([]);
    expect(getRecords()).toEqual([]);
    expect(getConnections()).toEqual([]);
  });
});
