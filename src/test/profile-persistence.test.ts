import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthenticatedSession: vi.fn(),
  from: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAuthenticatedSession: mocks.getAuthenticatedSession,
}));

vi.mock("@/lib/supabase/supabase", () => ({
  supabase: {
    from: mocks.from,
    auth: { updateUser: mocks.updateUser },
  },
}));

import {
  ensureOAuthStudentProfile,
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  saveAuthenticatedClaimedSkills,
  saveAuthenticatedStudentProfile,
} from "@/lib/supabase/profile";
import { getSkills, getStudent, saveStudent, setActiveUserId } from "@/lib/skillbridge-store";

const authenticatedUser = {
  id: "user-1",
  email: "student@example.com",
  created_at: "2026-01-01T00:00:00.000Z",
  app_metadata: {},
  aud: "authenticated",
  user_metadata: { existing_preference: "kept" },
};

describe("authenticated profile persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActiveUserId("user-1");
    mocks.getAuthenticatedSession.mockResolvedValue(authenticatedUser);
    mocks.updateUser.mockResolvedValue({ error: null });
  });

  it("keeps a base64 avatar in the local snapshot and out of auth metadata", async () => {
    const profileUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const profileMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: "student-1" },
      error: null,
    });
    const profileSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
    });
    const goalUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const goalLimit = vi.fn().mockResolvedValue({
      data: [{ id: "goal-1" }],
      error: null,
    });
    const goalStatusEq = vi.fn().mockReturnValue({ limit: goalLimit });
    const goalStudentEq = vi.fn().mockReturnValue({ eq: goalStatusEq });
    const goalSelect = vi.fn().mockReturnValue({ eq: goalStudentEq });
    mocks.from.mockImplementation((table: string) =>
      table === "student_profiles"
        ? { select: profileSelect, update: profileUpdate }
        : { select: goalSelect, update: goalUpdate },
    );

    await saveAuthenticatedStudentProfile({
      name: "Jordan Rivera",
      yearOfStudy: "Senior",
      targetRole: "Platform Engineer",
      bio: "Building dependable software",
      avatarUrl: "data:image/jpeg;base64,aGVsbG8=",
      createdAt: authenticatedUser.created_at,
    });

    expect(profileUpdate).toHaveBeenCalledWith({
      name: "Jordan Rivera",
      education_level: "Senior",
      bio: "Building dependable software",
      avatar_url: "data:image/jpeg;base64,aGVsbG8=",
      visible_to_employers: true,
    });
    expect(goalUpdate).toHaveBeenCalledWith({ target_role: "Platform Engineer" });
    expect(mocks.updateUser).toHaveBeenCalledWith({
      data: expect.objectContaining({
        existing_preference: "kept",
        name: "Jordan Rivera",
        target_role: "Platform Engineer",
        bio: "Building dependable software",
        avatar_url: null,
        avatarUrl: null,
      }),
    });
    expect(getStudent()?.avatarUrl).toBe("data:image/jpeg;base64,aGVsbG8=");
    expect(JSON.stringify(mocks.updateUser.mock.calls)).not.toContain("data:image/");
  });

  it("hydrates profile details and the saved photo from the authenticated account", async () => {
    const avatarUrl = `data:image/jpeg;base64,${"a".repeat(600)}`;
    const profileMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: "student-1",
        name: "Jordan Rivera",
        education_level: "Senior",
        current_job_role: "Engineer",
        bio: "Backend developer",
      },
      error: null,
    });
    const profileSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
    });
    const goalMaybeSingle = vi.fn().mockResolvedValue({
      data: { target_role: "Platform Engineer" },
      error: null,
    });
    const goalLimit = vi.fn().mockReturnValue({ maybeSingle: goalMaybeSingle });
    const goalStatusEq = vi.fn().mockReturnValue({ limit: goalLimit });
    const goalStudentEq = vi.fn().mockReturnValue({ eq: goalStatusEq });
    const goalSelect = vi.fn().mockReturnValue({ eq: goalStudentEq });
    mocks.getAuthenticatedSession.mockResolvedValue({
      ...authenticatedUser,
      user_metadata: { avatar_url: avatarUrl },
    });
    saveStudent({
      name: "Jordan Rivera",
      yearOfStudy: "Senior",
      targetRole: "Platform Engineer",
      avatarUrl,
      createdAt: authenticatedUser.created_at,
    });
    mocks.from.mockImplementation((table: string) =>
      table === "student_profiles" ? { select: profileSelect } : { select: goalSelect },
    );

    const result = await getAuthenticatedProfile();

    expect(result.student).toMatchObject({
      name: "Jordan Rivera",
      yearOfStudy: "Senior",
      targetRole: "Platform Engineer",
      bio: "Backend developer",
      avatarUrl,
    });
    expect(getStudent()?.avatarUrl).toBe(avatarUrl);
    expect(mocks.updateUser).not.toHaveBeenCalled();

    mocks.getAuthenticatedSession.mockResolvedValue({
      ...authenticatedUser,
      user_metadata: {},
    });
    const refreshedResult = await getAuthenticatedProfile();
    expect(refreshedResult.student?.avatarUrl).toBe(avatarUrl);
  });

  it("initializes a minimal profile for a new OAuth user with no profile row", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocks.from.mockReturnValue({ select, insert });

    await expect(ensureOAuthStudentProfile(authenticatedUser)).resolves.toBe(true);

    expect(insert).toHaveBeenCalledWith({
      user_id: "user-1",
      name: "student",
    });
  });

  it("hydrates a new authenticated account without requiring an existing profile row", async () => {
    const profileMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const profileSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
    });
    mocks.from.mockReturnValue({ select: profileSelect });

    const result = await getAuthenticatedProfile();

    expect(result.student).toMatchObject({
      name: "student@example.com",
      email: "student@example.com",
      targetRole: "",
      bio: "",
    });
  });

  it("hydrates persisted claims without duplicating or downgrading progressed skills", async () => {
    const profileMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: "student-1",
        claimed_skills: [
          { name: "React", category: "technical", source: "resume" },
          { name: "Python", category: "technical", source: "resume" },
        ],
      },
      error: null,
    });
    const profileSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
    });
    const progressEq = vi.fn().mockResolvedValue({
      data: [
        {
          skill_name: "react",
          category: "technical",
          proficiency: 80,
          target_proficiency: 90,
          evidence_count: 2,
          last_practiced_at: null,
        },
      ],
      error: null,
    });
    const progressSelect = vi.fn().mockReturnValue({ eq: progressEq });
    const verificationOrder = vi.fn().mockResolvedValue({
      data: [
        {
          skill_name: "react",
          outcome: "verified",
          timestamp: "2026-01-02T00:00:00.000Z",
        },
      ],
      error: null,
    });
    const verificationEq = vi.fn().mockReturnValue({ order: verificationOrder });
    const verificationSelect = vi.fn().mockReturnValue({ eq: verificationEq });
    mocks.from.mockImplementation((table: string) => {
      if (table === "student_profiles") return { select: profileSelect };
      if (table === "skill_progress") return { select: progressSelect };
      return { select: verificationSelect };
    });

    const skills = await getAuthenticatedSkillProgress();

    expect(skills).toHaveLength(2);
    expect(skills.find((skill) => skill.name.toLowerCase() === "react")).toMatchObject({
      status: "verified",
      source: "project",
    });
    expect(skills.find((skill) => skill.name === "Python")).toMatchObject({
      status: "claimed",
      source: "resume",
    });
  });

  it("writes deduplicated claimed skills to the local cache and profile row", async () => {
    const profileMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: "student-1", claimed_skills: [] },
      error: null,
    });
    const profileSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
    });
    const profileUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const progressSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    const verificationSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        order: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "student_profiles") {
        return { select: profileSelect, update: profileUpdate };
      }
      if (table === "skill_progress") return { select: progressSelect };
      return { select: verificationSelect };
    });

    const result = await saveAuthenticatedClaimedSkills([
      { name: "TypeScript", category: "technical" },
      { name: "typescript", category: "technical" },
    ]);

    expect(result.addedCount).toBe(1);
    expect(getSkills()).toMatchObject([
      { name: "TypeScript", status: "claimed", source: "resume" },
    ]);
    expect(profileUpdate).toHaveBeenCalledWith({
      claimed_skills: [{ name: "TypeScript", category: "technical", source: "resume" }],
    });
  });
});
