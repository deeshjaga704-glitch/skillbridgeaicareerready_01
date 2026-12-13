export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      student_profiles: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          education_level: string | null;
          current_job_role: string | null;
          bio: string | null;
          claimed_skills: Json;
          public_passport_slug: string | null;
          avatar_url: string | null;
          visible_to_employers: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          education_level?: string | null;
          current_job_role?: string | null;
          bio?: string | null;
          claimed_skills?: Json;
          public_passport_slug?: string | null;
          avatar_url?: string | null;
          visible_to_employers?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          education_level?: string | null;
          current_job_role?: string | null;
          bio?: string | null;
          claimed_skills?: Json;
          public_passport_slug?: string | null;
          avatar_url?: string | null;
          visible_to_employers?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      career_goals: {
        Row: {
          id: string;
          student_id: string;
          target_role: string;
          status: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          target_role: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          target_role?: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      skill_progress: {
        Row: {
          id: string;
          student_id: string;
          skill_name: string;
          category: string | null;
          proficiency: number | null;
          target_proficiency: number | null;
          evidence_count: number;
          last_practiced_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          skill_name: string;
          category?: string | null;
          proficiency?: number | null;
          target_proficiency?: number | null;
          evidence_count?: number;
          last_practiced_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          skill_name?: string;
          category?: string | null;
          proficiency?: number | null;
          target_proficiency?: number | null;
          evidence_count?: number;
          last_practiced_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      roadmaps: {
        Row: {
          id: string;
          student_id: string;
          career_goal_id: string | null;
          title: string;
          description: string | null;
          status: string;
          progress_percentage: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          career_goal_id?: string | null;
          title: string;
          description?: string | null;
          status?: string;
          progress_percentage?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          career_goal_id?: string | null;
          title?: string;
          description?: string | null;
          status?: string;
          progress_percentage?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      roadmap_steps: {
        Row: {
          id: string;
          roadmap_id: string;
          title: string;
          description: string | null;
          skill_category: string | null;
          step_order: number;
          status: string;
          progress_percentage: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          roadmap_id: string;
          title: string;
          description?: string | null;
          skill_category?: string | null;
          step_order: number;
          status?: string;
          progress_percentage?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          roadmap_id?: string;
          title?: string;
          description?: string | null;
          skill_category?: string | null;
          step_order?: number;
          status?: string;
          progress_percentage?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_applications: {
        Row: {
          id: string;
          user_id: string;
          job_id: string;
          status: string;
          draft_text: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          job_id: string;
          status?: string;
          draft_text?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          job_id?: string;
          status?: string;
          draft_text?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      learning_tasks: {
        Row: {
          id: string;
          student_id: string;
          roadmap_step_id: string | null;
          title: string;
          description: string | null;
          category: string | null;
          difficulty: string | null;
          estimated_minutes: number | null;
          due_date: string | null;
          status: string;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          roadmap_step_id?: string | null;
          title: string;
          description?: string | null;
          category?: string | null;
          difficulty?: string | null;
          estimated_minutes?: number | null;
          due_date?: string | null;
          status?: string;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          roadmap_step_id?: string | null;
          title?: string;
          description?: string | null;
          category?: string | null;
          difficulty?: string | null;
          estimated_minutes?: number | null;
          due_date?: string | null;
          status?: string;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mentor_conversations: {
        Row: {
          id: string;
          student_id: string;
          status: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mentor_messages: {
        Row: {
          id: string;
          conversation_id: string;
          role: string;
          content: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          conversation_id: string;
          role: string;
          content: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          conversation_id?: string;
          role?: string;
          content?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mentor_memory: {
        Row: {
          id: string;
          student_id: string;
          content: string;
          category: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          content: string;
          category?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          content?: string;
          category?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      verification_records: {
        Row: {
          id: string;
          student_id: string;
          skill_name: string;
          token: string;
          method: string;
          outcome: string;
          evidence_summary: string;
          evidence_url: string | null;
          reason: string;
          timestamp: string;
          signals: Json;
          analysis: Json | null;
          mentor_signoff_token: string | null;
          mentor_name: string | null;
          mentor_email: string | null;
          mentor_confirmed: boolean;
          mentor_confirmed_at: string | null;
          mentor_attribution: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          skill_name: string;
          token: string;
          method: string;
          outcome: string;
          evidence_summary: string;
          evidence_url?: string | null;
          reason: string;
          timestamp: string;
          signals?: Json;
          analysis?: Json | null;
          mentor_signoff_token?: string | null;
          mentor_name?: string | null;
          mentor_email?: string | null;
          mentor_confirmed?: boolean;
          mentor_confirmed_at?: string | null;
          mentor_attribution?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          skill_name?: string;
          token?: string;
          method?: string;
          outcome?: string;
          evidence_summary?: string;
          evidence_url?: string | null;
          reason?: string;
          timestamp?: string;
          signals?: Json;
          analysis?: Json | null;
          mentor_signoff_token?: string | null;
          mentor_name?: string | null;
          mentor_email?: string | null;
          mentor_confirmed?: boolean;
          mentor_confirmed_at?: string | null;
          mentor_attribution?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      user_connections: {
        Row: {
          id: string;
          user_id: string;
          provider: string;
          connected: boolean;
          handle: string | null;
          profile_url: string | null;
          last_synced_at: string | null;
          sync_state: string | null;
          quality: string;
          note: string | null;
          metadata: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider: string;
          connected?: boolean;
          handle?: string | null;
          profile_url?: string | null;
          last_synced_at?: string | null;
          sync_state?: string | null;
          quality?: string;
          note?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: string;
          connected?: boolean;
          handle?: string | null;
          profile_url?: string | null;
          last_synced_at?: string | null;
          sync_state?: string | null;
          quality?: string;
          note?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      ensure_public_passport_slug: {
        Args: { slug_candidate: string };
        Returns: string;
      };
      get_public_proof_passport: {
        Args: { passport_slug_input: string };
        Returns: Json;
      };
      get_public_mentor_signoff: {
        Args: { signoff_token_input: string };
        Returns: Json;
      };
      confirm_public_mentor_signoff: {
        Args: { signoff_token_input: string };
        Returns: Json;
      };
      list_skillbridge_students: {
        Args: Record<string, never>;
        Returns: Json;
      };
      request_student_intro: {
        Args: {
          student_id_input: string;
          employer_name_input: string;
          employer_email_input: string;
          message_input: string;
        };
        Returns: Json;
      };
      list_my_employer_requests: {
        Args: Record<string, never>;
        Returns: Json;
      };
      mark_employer_requests_seen: {
        Args: Record<string, never>;
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
