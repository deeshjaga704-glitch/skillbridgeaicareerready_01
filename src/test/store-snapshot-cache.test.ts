import { beforeEach, describe, expect, it } from "vitest";
import {
  clearStudent,
  completeDailyProofSprint,
  getDailyProofSprintState,
  getRecords,
  getSkills,
  getStudent,
  addClaimedSkills,
  saveRecords,
  saveSkills,
  saveStudent,
  setActiveUserId,
  type VerificationRecord,
} from "@/lib/skillbridge-store";

describe("store snapshot cache", () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  it("reuses parsed snapshots until a store mutator updates them", () => {
    setActiveUserId("snapshot-student");

    const student = {
      name: "Riya",
      yearOfStudy: "3rd year",
      targetRole: "Frontend Engineer",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    saveStudent(student);
    expect(getStudent()).toBe(student);
    expect(getStudent()).toBe(student);

    const skills = [{ id: "react", name: "React", status: "claimed", source: "manual" }] as const;
    const savedSkills = [...skills];
    saveSkills(savedSkills);
    expect(getSkills()).toBe(savedSkills);
    expect(getSkills()).toBe(getSkills());

    const savedRecords: VerificationRecord[] = [];
    saveRecords(savedRecords);
    expect(getRecords()).toBe(savedRecords);
    expect(getRecords()).toBe(getRecords());

    const completed = completeDailyProofSprint("2026-12-01");
    expect(getDailyProofSprintState("2026-12-01")).toBe(completed);

    clearStudent();
    expect(getStudent()).toBeNull();
    expect(getSkills()).toEqual([]);
    expect(getDailyProofSprintState("2026-12-01").dailyStreakCount).toBe(0);
  });

  it("invalidates cached snapshots for storage events", () => {
    setActiveUserId("snapshot-student");
    const student = {
      name: "Riya",
      yearOfStudy: "3rd year",
      targetRole: "Frontend Engineer",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    saveStudent(student);
    const firstSnapshot = getStudent();
    const storageKey = "skillbridge:user:snapshot-student:skillbridge:student:v1";
    const raw = localStorage.getItem(storageKey);

    window.dispatchEvent(new StorageEvent("storage", { key: storageKey, newValue: raw }));

    const refreshedSnapshot = getStudent();
    expect(refreshedSnapshot).toEqual(student);
    expect(refreshedSnapshot).not.toBe(firstSnapshot);
  });

  it("adds resume claims case-insensitively without downgrading stronger skill states", () => {
    setActiveUserId("claimed-skill-student");
    saveSkills([
      { id: "react", name: "React", status: "verified", source: "project" },
      { id: "python", name: "Python", status: "in-review", source: "manual" },
    ]);

    const skills = addClaimedSkills([
      { name: " react ", category: "technical" },
      { name: "PYTHON", category: "technical" },
      { name: "TypeScript", category: "technical" },
      { name: "typescript", category: "technical" },
    ]);

    expect(skills).toHaveLength(3);
    expect(skills.find((skill) => skill.name === "React")?.status).toBe("verified");
    expect(skills.find((skill) => skill.name === "Python")?.status).toBe("in-review");
    expect(skills.find((skill) => skill.name === "TypeScript")).toMatchObject({
      status: "claimed",
      source: "resume",
    });
    expect(getSkills()).toEqual(skills);
  });
});
