// Generated: npx supabase gen types typescript --remote > src/lib/database.types.ts
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      agents: {
        Row: {
          client_id: string
          created_at: string
          name: string
          nickname: string | null
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          name: string
          nickname?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string
          name?: string
          nickname?: string | null
        }
        Relationships: []
      }
      board_agents: {
        Row: {
          board_id: string
          client_id: string
          created_at: string
          granted_by: string
        }
        ComputedFields: never
        Insert: {
          board_id: string
          client_id: string
          created_at?: string
          granted_by?: string
        }
        Update: {
          board_id?: string
          client_id?: string
          created_at?: string
          granted_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "board_agents_board_id_fkey"
            columns: ["board_id"]
            isOneToOne: false
            referencedRelation: "boards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "board_agents_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
        ]
      }
      board_members: {
        Row: {
          board_id: string
          created_at: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          board_id: string
          created_at?: string
          role?: string
          user_id: string
        }
        Update: {
          board_id?: string
          created_at?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "board_members_board_id_fkey"
            columns: ["board_id"]
            isOneToOne: false
            referencedRelation: "boards"
            referencedColumns: ["id"]
          },
        ]
      }
      boards: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      task_agents: {
        Row: {
          board_id: string
          client_id: string
          created_at: string
          granted_by: string | null
          task_id: string
        }
        ComputedFields: never
        Insert: {
          board_id: string
          client_id: string
          created_at?: string
          granted_by?: string | null
          task_id: string
        }
        Update: {
          board_id?: string
          client_id?: string
          created_at?: string
          granted_by?: string | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_agents_board_id_fkey"
            columns: ["board_id"]
            isOneToOne: false
            referencedRelation: "boards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_agents_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "task_agents_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_attachments: {
        Row: {
          comment_id: string | null
          content_type: string
          created_at: string
          filename: string
          id: string
          object_path: string
          size_bytes: number
          task_id: string
        }
        ComputedFields: never
        Insert: {
          comment_id?: string | null
          content_type: string
          created_at?: string
          filename: string
          id: string
          object_path: string
          size_bytes: number
          task_id: string
        }
        Update: {
          comment_id?: string | null
          content_type?: string
          created_at?: string
          filename?: string
          id?: string
          object_path?: string
          size_bytes?: number
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_attachments_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "task_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_attachments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_comments: {
        Row: {
          author_agent_id: string | null
          author_user_id: string | null
          board_id: string
          body: string
          created_at: string
          id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          author_agent_id?: string | null
          author_user_id?: string | null
          board_id: string
          body: string
          created_at?: string
          id?: string
          task_id: string
        }
        Update: {
          author_agent_id?: string | null
          author_user_id?: string | null
          board_id?: string
          body?: string
          created_at?: string
          id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_comments_author_agent_id_fkey"
            columns: ["author_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "task_comments_board_id_fkey"
            columns: ["board_id"]
            isOneToOne: false
            referencedRelation: "boards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_agent_id: string | null
          assignee_user_id: string | null
          board_id: string
          branch: string | null
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          deleted_at: string | null
          deleted_by_user_id: string | null
          description: string
          id: string
          implemented_by_agent_id: string | null
          implemented_by_user_id: string | null
          position: number
          reviewing: boolean
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
          updated_by_agent_id: string | null
          updated_by_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          assignee_agent_id?: string | null
          assignee_user_id?: string | null
          board_id: string
          branch?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          deleted_at?: string | null
          deleted_by_user_id?: string | null
          description?: string
          id?: string
          implemented_by_agent_id?: string | null
          implemented_by_user_id?: string | null
          position?: number
          reviewing?: boolean
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at?: string
          updated_by_agent_id?: string | null
          updated_by_user_id?: string | null
        }
        Update: {
          assignee_agent_id?: string | null
          assignee_user_id?: string | null
          board_id?: string
          branch?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          deleted_at?: string | null
          deleted_by_user_id?: string | null
          description?: string
          id?: string
          implemented_by_agent_id?: string | null
          implemented_by_user_id?: string | null
          position?: number
          reviewing?: boolean
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
          updated_by_agent_id?: string | null
          updated_by_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_agent_id_fkey"
            columns: ["assignee_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "tasks_board_id_fkey"
            columns: ["board_id"]
            isOneToOne: false
            referencedRelation: "boards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "tasks_implemented_by_agent_id_fkey"
            columns: ["implemented_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "tasks_updated_by_agent_id_fkey"
            columns: ["updated_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["client_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_board_member: {
        Args: { p_board_id: string; p_email: string }
        Returns: undefined
      }
      attach_files: {
        Args: { p_comment_id?: string; p_files: Json; p_task_id: string }
        Returns: {
          comment_id: string | null
          content_type: string
          created_at: string
          filename: string
          id: string
          object_path: string
          size_bytes: number
          task_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "task_attachments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      board_member_list: {
        Args: { p_board_id: string }
        Returns: {
          email: string
          role: string
          user_id: string
        }[]
      }
      claim_next_task: { Args: { p_board_id?: string }; Returns: Json }
      comment_with_files: {
        Args: { p_body: string; p_files: Json; p_task_id: string }
        Returns: {
          author_agent_id: string | null
          author_user_id: string | null
          board_id: string
          body: string
          created_at: string
          id: string
          task_id: string
        }
        SetofOptions: {
          from: "*"
          to: "task_comments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_task_with_files: {
        Args: {
          p_board_id: string
          p_description: string
          p_files: Json
          p_id: string
          p_position: number
          p_status: Database["public"]["Enums"]["task_status"]
          p_title: string
        }
        Returns: {
          assignee_agent_id: string | null
          assignee_user_id: string | null
          board_id: string
          branch: string | null
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          deleted_at: string | null
          deleted_by_user_id: string | null
          description: string
          id: string
          implemented_by_agent_id: string | null
          implemented_by_user_id: string | null
          position: number
          reviewing: boolean
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
          updated_by_agent_id: string | null
          updated_by_user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "tasks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      register_agent: {
        Args: Record<PropertyKey, never>
        Returns: {
          client_id: string
          created_at: string
          name: string
          nickname: string | null
        }
        SetofOptions: {
          from: "*"
          to: "agents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rename_agent: {
        Args: { p_client_id: string; p_nickname: string }
        Returns: {
          client_id: string
          created_at: string
          name: string
          nickname: string | null
        }
        SetofOptions: {
          from: "*"
          to: "agents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      task_status:
        | "draft"
        | "todo"
        | "in_progress"
        | "auto_review"
        | "manual_review"
        | "reviewed"
        | "done"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      task_status: [
        "draft",
        "todo",
        "in_progress",
        "auto_review",
        "manual_review",
        "reviewed",
        "done",
      ],
    },
  },
} as const
