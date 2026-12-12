import { roleReadiness } from "@/lib/skillbridge-evidence";
import type { Skill } from "@/lib/skillbridge-store";
import { supabase } from "./supabase";

export type EmployerStudentSkill = {
  name: string;
  method: string;
  timestamp: string | null;
  score: number;
};

export type EmployerStudent = {
  id: string;
  slug: string | null;
  name: string;
  targetRole: string;
  educationLevel: string;
  avatarUrl: string | null;
  verifiedSkills: EmployerStudentSkill[];
  verifiedCount: number;
  evidenceCount: number;
  averageScore: number;
  lastVerifiedAt: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function parseSkill(value: unknown): EmployerStudentSkill | null {
  const record = asRecord(value);
  const name = asString(record?.name);
  if (!record || !name) return null;
  return {
    name,
    method: asString(record.method) || "in-platform-project",
    timestamp: asString(record.timestamp) || null,
    score: asNumber(record.score),
  };
}

function parseStudent(value: unknown): EmployerStudent | null {
  const record = asRecord(value);
  const id = asString(record?.id);
  const name = asString(record?.name);
  if (!record || !id || !name) return null;
  const skills = Array.isArray(record.verifiedSkills)
    ? record.verifiedSkills
        .map(parseSkill)
        .filter((skill): skill is EmployerStudentSkill => skill !== null)
    : [];
  return {
    id,
    slug: asString(record.slug) || null,
    name,
    targetRole: asString(record.targetRole),
    educationLevel: asString(record.educationLevel),
    avatarUrl: asString(record.avatarUrl) || null,
    verifiedSkills: skills,
    verifiedCount: skills.length,
    evidenceCount: asNumber(record.evidenceCount),
    averageScore: asNumber(record.averageScore),
    lastVerifiedAt: asString(record.lastVerifiedAt) || null,
  };
}

/** Readiness for the student's target role, from their verified skills only. */
export function readinessFor(student: EmployerStudent): number {
  const skills: Skill[] = student.verifiedSkills.map((skill) => ({
    id: `${student.id}:${skill.name}`,
    name: skill.name,
    status: "verified",
    source: "project",
    lastVerifiedAt: skill.timestamp ?? undefined,
  }));
  return roleReadiness(skills, student.targetRole || undefined).pct;
}

/** Enrolled students with their verified proof, as shown to employers. */
export async function listEmployerStudents(): Promise<EmployerStudent[]> {
  const { data, error } = await supabase.rpc("list_skillbridge_students");
  if (error) throw error;
  if (!Array.isArray(data)) return [];
  return data
    .map(parseStudent)
    .filter((student): student is EmployerStudent => student !== null)
    .sort((a, b) => b.verifiedCount - a.verifiedCount || a.name.localeCompare(b.name));
}
