import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getConnections,
  loadConnectionsForAuthenticatedUser,
  persistConnectionsForAuthenticatedUser,
  setActiveUserId,
} from "@/lib/skillbridge-store";

const supabaseFrom = vi.fn();

vi.mock("@/lib/supabase/supabase", () => ({
  supabase: {
    from: supabaseFrom,
  },
}));

describe("authenticated connection persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActiveUserId(null);
  });

  afterEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  it("loads persisted connections for the authenticated user", async () => {
    setActiveUserId("user-1");
    supabaseFrom.mockImplementation((table: string) => {
      if (table !== "user_connections") {
        throw new Error(`Unexpected table: ${table}`);
      }

      return {
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: [
                {
                  provider: "github",
                  connected: true,
                  handle: "octocat",
                  last_synced_at: "2026-01-01T00:00:00.000Z",
                  sync_state: "ok",
                  quality: "official-api",
                  note: "Connected via API",
                  metadata: { label: "GitHub" },
                },
              ],
              error: null,
            }),
          }),
        }),
      };
    });

    const result = await loadConnectionsForAuthenticatedUser("user-1");

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "github",
          connected: true,
          handle: "octocat",
          quality: "official-api",
          syncState: "ok",
        }),
      ]),
    );
    expect(getConnections()).toEqual([
      expect.objectContaining({ id: "github", connected: true, handle: "octocat" }),
    ]);
    expect(supabaseFrom).toHaveBeenCalledWith("user_connections");
  });

  it("persists a connect action for the authenticated user", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    supabaseFrom.mockReturnValue({ upsert });

    await persistConnectionsForAuthenticatedUser("user-1", [
      {
        id: "github",
        label: "GitHub",
        connected: true,
        handle: "octocat",
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        quality: "official-api",
        syncState: "ok",
      },
    ]);

    expect(supabaseFrom).toHaveBeenCalledWith("user_connections");
    expect(upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          user_id: "user-1",
          provider: "github",
          connected: true,
          handle: "octocat",
          sync_state: "ok",
          quality: "official-api",
          note: null,
        }),
      ],
      { onConflict: "user_id,provider" },
    );
  });

  it("persists a disconnect action for the authenticated user", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    supabaseFrom.mockReturnValue({ upsert });

    await persistConnectionsForAuthenticatedUser("user-1", [
      {
        id: "github",
        label: "GitHub",
        connected: false,
        quality: "official-api",
      },
    ]);

    expect(upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          user_id: "user-1",
          provider: "github",
          connected: false,
          handle: null,
          sync_state: null,
        }),
      ],
      { onConflict: "user_id,provider" },
    );
  });

  it("does not expose one user's connections to another user", async () => {
    setActiveUserId("user-a");
    const select = vi.fn();
    select.mockImplementation(() => ({
      eq: () => ({
        order: async () => ({
          data: [
            {
              provider: "github",
              connected: true,
              handle: "alice",
              last_synced_at: "2026-01-01T00:00:00.000Z",
              sync_state: "ok",
              quality: "official-api",
              note: null,
              metadata: { label: "GitHub" },
            },
          ],
          error: null,
        }),
      }),
    }));

    supabaseFrom.mockImplementation((table: string) => {
      if (table !== "user_connections") {
        throw new Error(`Unexpected table: ${table}`);
      }
      return { select };
    });

    const aConnections = await loadConnectionsForAuthenticatedUser("user-a");
    expect(aConnections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "github", connected: true, handle: "alice" }),
      ]),
    );

    setActiveUserId("user-b");
    select.mockImplementationOnce(() => ({
      eq: () => ({
        order: async () => ({ data: [], error: null }),
      }),
    }));

    const bConnections = await loadConnectionsForAuthenticatedUser("user-b");
    expect(bConnections).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "github", connected: false })]),
    );
    expect(bConnections.every((connection) => !connection.connected)).toBe(true);
    expect(getConnections()).toEqual([]);
  });

  it("surfaces a load error instead of silently returning local fallback data", async () => {
    supabaseFrom.mockImplementation((table: string) => {
      if (table !== "user_connections") throw new Error(`Unexpected table: ${table}`);
      return {
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: null,
              error: { message: "permission denied for table user_connections" },
            }),
          }),
        }),
      };
    });

    await expect(loadConnectionsForAuthenticatedUser("user-1")).rejects.toThrow(
      "permission denied for table user_connections",
    );
  });

  it("surfaces an upsert error instead of silently swallowing it", async () => {
    const upsert = vi.fn().mockResolvedValue({
      error: { message: "duplicate key violates unique constraint" },
    });
    supabaseFrom.mockReturnValue({ upsert });

    await expect(
      persistConnectionsForAuthenticatedUser("user-1", [
        {
          id: "github",
          label: "GitHub",
          connected: true,
          handle: "octocat",
          quality: "official-api",
        },
      ]),
    ).rejects.toThrow("duplicate key violates unique constraint");
  });

  it("does not create verification evidence when a connection is stored", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    supabaseFrom.mockReturnValue({ upsert });

    await persistConnectionsForAuthenticatedUser("user-1", [
      {
        id: "github",
        label: "GitHub",
        connected: true,
        handle: "octocat",
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        quality: "official-api",
        syncState: "ok",
      },
    ]);

    expect(supabaseFrom).toHaveBeenCalledTimes(1);
    expect(supabaseFrom).toHaveBeenCalledWith("user_connections");
    expect(supabaseFrom).not.toHaveBeenCalledWith("verification_records");
    expect(supabaseFrom).not.toHaveBeenCalledWith("skill_progress");
  });
});
