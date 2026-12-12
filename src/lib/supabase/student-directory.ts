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

export type EmployerRequest = {
  id: string;
  employerName: string;
  employerEmail: string;
  message: string;
  createdAt: string;
  seenAt: string | null;
};

/** Ask one visible student for an intro. The student reads it in their profile panel. */
export async function requestStudentIntro(input: {
  studentId: string;
  employerName: string;
  employerEmail: string;
  message: string;
}): Promise<void> {
  const { error } = await supabase.rpc("request_student_intro", {
    student_id_input: input.studentId,
    employer_name_input: input.employerName,
    employer_email_input: input.employerEmail,
    message_input: input.message,
  });
  if (error) throw new Error(error.message || "The intro request could not be sent.");
}

/** Intro requests that employers sent to the signed-in student. */
export async function listMyEmployerRequests(): Promise<EmployerRequest[]> {
  const { data, error } = await supabase.rpc("list_my_employer_requests");
  if (error) throw error;
  if (!Array.isArray(data)) return [];
  return data.flatMap((value) => {
    const record = asRecord(value);
    const id = asString(record?.id);
    if (!record || !id) return [];
    return [
      {
        id,
        employerName: asString(record.employerName),
        employerEmail: asString(record.employerEmail),
        message: asString(record.message),
        createdAt: asString(record.createdAt),
        seenAt: asString(record.seenAt) || null,
      },
    ];
  });
}

/** Marks every request of the signed-in student as read. */
export async function markEmployerRequestsSeen(): Promise<void> {
  const { error } = await supabase.rpc("mark_employer_requests_seen");
  if (error) throw error;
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
