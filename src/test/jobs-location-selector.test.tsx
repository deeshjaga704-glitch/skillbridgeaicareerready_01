import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchLocationJobs: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => (
    <a href={to}>{children}</a>
  ),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    inputValidator: () => ({
      handler: (handler: unknown) => handler,
    }),
  }),
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
}));

vi.mock("@/lib/jobs-location", () => ({
  detectBrowserLocation: () => "India",
}));

vi.mock("@/lib/jobs.server.functions", () => ({
  fetchLocationJobs: mocks.fetchLocationJobs,
}));

import { Route } from "@/routes/jobs";

function renderJobsPage() {
  const JobsPage = Route.options.component;
  if (!JobsPage) throw new Error("Jobs route component was not registered.");
  return render(<JobsPage />);
}

function mockJobSearch() {
  mocks.fetchLocationJobs.mockImplementation(
    async ({ data }: { data: { location: string; role: string } }) => {
      const location = data.location === "Chennai" ? "OMR / Sholinganallur, Chennai" : "India";
      return {
        jobs: [
          {
            id: `catalog-${data.location}`,
            title: "Jr. AI / ML Engineer",
            company: "Multiple employers",
            location,
            salaryRange: "₹10,000 – ₹25,000 / month",
            postedAt: "Catalog match",
            applyUrl: "https://www.linkedin.com/jobs/search/?keywords=ML",
            description: "",
            requiredSkills: ["Python"],
            source: "Verified role catalog · LinkedIn Jobs",
            experienceLevel: "entry",
            opportunityType: "internship",
            recommendedTier: "foundation",
            durationMonths: 3,
            ppoAvailable: true,
          },
        ],
        requestedLocation: data.location,
        matchedLocation: data.location,
        broadened: false,
        sources: [{ name: "Verified role catalog", available: true }],
      };
    },
  );
}

describe("jobs location selector", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "jobs-student" },
      student: { name: "Ada Student", targetRole: "ML Engineer" },
    });
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([]);
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([]);
    mockJobSearch();
  });

  afterEach(() => cleanup());

  it("immediately fetches and renders Chennai listings without the fallback notice", async () => {
    renderJobsPage();

    await screen.findByText(/Multiple employers · India/);
    await waitFor(() => expect(mocks.fetchLocationJobs).toHaveBeenCalledTimes(1));
    const callsBeforeSelection = mocks.fetchLocationJobs.mock.calls.length;
    const locationSelect = screen.getByRole("combobox", { name: "Location" });

    fireEvent.change(locationSelect, { target: { value: "Chennai" } });

    expect(mocks.fetchLocationJobs).toHaveBeenCalledTimes(callsBeforeSelection + 1);
    expect(mocks.fetchLocationJobs).toHaveBeenLastCalledWith({
      data: { location: "Chennai", role: "ML Engineer" },
    });
    expect(
      await screen.findByText(/Multiple employers · OMR \/ Sholinganallur, Chennai/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No exact matches for Chennai/)).not.toBeInTheDocument();
  });

  it("reveals the inline text field for custom cities", async () => {
    renderJobsPage();

    const locationSelect = await screen.findByRole("combobox", { name: "Location" });
    fireEvent.change(locationSelect, { target: { value: "__custom_city__" } });

    expect(screen.getByRole("textbox", { name: "Custom city" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Enter a city, e.g. Madurai")).toBeInTheDocument();
  });
});
