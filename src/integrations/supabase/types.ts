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
    PostgrestVersion: "12.2.12 (cd3cf9e)"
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
      activities_crmecoup: {
        Row: {
          created_at: string
          id: string
          org_id: string
          payload_json: Json | null
          type: string
        }
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          payload_json?: Json | null
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          payload_json?: Json | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      activity_types_crmecoup: {
        Row: {
          color: string
          created_at: string
          icon: string
          id: string
          name: string
          org_id: string
        }
        Insert: {
          color?: string
          created_at?: string
          icon?: string
          id?: string
          name: string
          org_id: string
        }
        Update: {
          color?: string
          created_at?: string
          icon?: string
          id?: string
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_types_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "activity_types_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_types_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "activity_types_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      admin_audit_log_crmecoup: {
        Row: {
          action: string
          actor_user_id: string | null
          admin_user_id: string
          after_jsonb: Json | null
          before_jsonb: Json | null
          created_at: string | null
          id: string
          ip: unknown
          ip_address: unknown
          metadata: Json | null
          new_value: Json | null
          old_value: Json | null
          reason: string | null
          resource_id: string | null
          resource_type: string
          target_org_id: string | null
          user_agent: string | null
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          admin_user_id: string
          after_jsonb?: Json | null
          before_jsonb?: Json | null
          created_at?: string | null
          id?: string
          ip?: unknown
          ip_address?: unknown
          metadata?: Json | null
          new_value?: Json | null
          old_value?: Json | null
          reason?: string | null
          resource_id?: string | null
          resource_type: string
          target_org_id?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          admin_user_id?: string
          after_jsonb?: Json | null
          before_jsonb?: Json | null
          created_at?: string | null
          id?: string
          ip?: unknown
          ip_address?: unknown
          metadata?: Json | null
          new_value?: Json | null
          old_value?: Json | null
          reason?: string | null
          resource_id?: string | null
          resource_type?: string
          target_org_id?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      ai_agent_inheritance_crmecoup: {
        Row: {
          created_at: string | null
          id: string
          inheritance_order: number | null
          org_id: string
          primary_agent_name: string
          secondary_agent_name: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          inheritance_order?: number | null
          org_id: string
          primary_agent_name: string
          secondary_agent_name: string
        }
        Update: {
          created_at?: string | null
          id?: string
          inheritance_order?: number | null
          org_id?: string
          primary_agent_name?: string
          secondary_agent_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_agent_inheritance_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_agent_inheritance_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agent_inheritance_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_agent_inheritance_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_agent_nodes_crmecoup: {
        Row: {
          agent_name: string
          agent_type: string
          automation_id: string
          created_at: string | null
          enabled_tools: string[] | null
          id: string
          node_id: string
          org_id: string
          updated_at: string | null
        }
        Insert: {
          agent_name: string
          agent_type: string
          automation_id: string
          created_at?: string | null
          enabled_tools?: string[] | null
          id?: string
          node_id: string
          org_id: string
          updated_at?: string | null
        }
        Update: {
          agent_name?: string
          agent_type?: string
          automation_id?: string
          created_at?: string | null
          enabled_tools?: string[] | null
          id?: string
          node_id?: string
          org_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_agent_nodes_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agent_nodes_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_agent_nodes_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agent_nodes_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_agent_nodes_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_agents_crmecoup: {
        Row: {
          advanced_mode: boolean | null
          agent_constraints: string[] | null
          agent_name: string
          agent_persona: string | null
          agent_role: string | null
          agent_skills: string[] | null
          agent_type: string
          auto_summarize: boolean | null
          created_at: string | null
          description: string | null
          display_name: string
          enabled_tools: string[] | null
          id: string
          inherits_from: string[] | null
          is_template: boolean | null
          max_tokens: number | null
          model: string
          org_id: string
          summarize_after_messages: number | null
          system_prompt: string
          temperature: number | null
          template_category: string | null
          updated_at: string | null
        }
        Insert: {
          advanced_mode?: boolean | null
          agent_constraints?: string[] | null
          agent_name: string
          agent_persona?: string | null
          agent_role?: string | null
          agent_skills?: string[] | null
          agent_type: string
          auto_summarize?: boolean | null
          created_at?: string | null
          description?: string | null
          display_name: string
          enabled_tools?: string[] | null
          id?: string
          inherits_from?: string[] | null
          is_template?: boolean | null
          max_tokens?: number | null
          model?: string
          org_id: string
          summarize_after_messages?: number | null
          system_prompt: string
          temperature?: number | null
          template_category?: string | null
          updated_at?: string | null
        }
        Update: {
          advanced_mode?: boolean | null
          agent_constraints?: string[] | null
          agent_name?: string
          agent_persona?: string | null
          agent_role?: string | null
          agent_skills?: string[] | null
          agent_type?: string
          auto_summarize?: boolean | null
          created_at?: string | null
          description?: string | null
          display_name?: string
          enabled_tools?: string[] | null
          id?: string
          inherits_from?: string[] | null
          is_template?: boolean | null
          max_tokens?: number | null
          model?: string
          org_id?: string
          summarize_after_messages?: number | null
          system_prompt?: string
          temperature?: number | null
          template_category?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_agents_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_agents_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agents_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_agents_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_configurations_crmecoup: {
        Row: {
          api_key_encrypted: string
          available_tools: string[] | null
          created_at: string | null
          default_max_tokens: number | null
          default_temperature: number | null
          embedding_model: string | null
          enabled_tools: Json | null
          id: string
          is_active: boolean | null
          is_key_encrypted: boolean
          max_function_calls_per_execution: number | null
          model_name: string
          org_id: string
          provider: string
          tool_config: Json | null
          updated_at: string | null
        }
        Insert: {
          api_key_encrypted: string
          available_tools?: string[] | null
          created_at?: string | null
          default_max_tokens?: number | null
          default_temperature?: number | null
          embedding_model?: string | null
          enabled_tools?: Json | null
          id?: string
          is_active?: boolean | null
          is_key_encrypted?: boolean
          max_function_calls_per_execution?: number | null
          model_name: string
          org_id: string
          provider: string
          tool_config?: Json | null
          updated_at?: string | null
        }
        Update: {
          api_key_encrypted?: string
          available_tools?: string[] | null
          created_at?: string | null
          default_max_tokens?: number | null
          default_temperature?: number | null
          embedding_model?: string | null
          enabled_tools?: Json | null
          id?: string
          is_active?: boolean | null
          is_key_encrypted?: boolean
          max_function_calls_per_execution?: number | null
          model_name?: string
          org_id?: string
          provider?: string
          tool_config?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_configurations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_configurations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_configurations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_configurations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_conversation_history_crmecoup: {
        Row: {
          contact_id: string | null
          conversation_id: string | null
          cost_usd: number | null
          created_at: string | null
          id: string
          messages_json: Json
          org_id: string
          token_count: number | null
          updated_at: string | null
        }
        Insert: {
          contact_id?: string | null
          conversation_id?: string | null
          cost_usd?: number | null
          created_at?: string | null
          id?: string
          messages_json?: Json
          org_id: string
          token_count?: number | null
          updated_at?: string | null
        }
        Update: {
          contact_id?: string | null
          conversation_id?: string | null
          cost_usd?: number | null
          created_at?: string | null
          id?: string
          messages_json?: Json
          org_id?: string
          token_count?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_conversation_history_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_conversation_history_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_custom_tools_crmecoup: {
        Row: {
          created_at: string | null
          created_by: string | null
          execution_config: Json
          id: string
          is_active: boolean | null
          org_id: string
          parameters_schema: Json
          tool_description: string
          tool_name: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          execution_config: Json
          id?: string
          is_active?: boolean | null
          org_id: string
          parameters_schema: Json
          tool_description: string
          tool_name: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          execution_config?: Json
          id?: string
          is_active?: boolean | null
          org_id?: string
          parameters_schema?: Json
          tool_description?: string
          tool_name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_custom_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_custom_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_custom_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_custom_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_execution_logs_crmecoup: {
        Row: {
          automation_execution_id: string | null
          cost_usd: number | null
          created_at: string | null
          error_message: string | null
          id: string
          latency_ms: number | null
          model: string
          node_id: string | null
          org_id: string
          prompt: string
          provider: string
          response: string | null
          tokens_used: number | null
        }
        Insert: {
          automation_execution_id?: string | null
          cost_usd?: number | null
          created_at?: string | null
          error_message?: string | null
          id?: string
          latency_ms?: number | null
          model: string
          node_id?: string | null
          org_id: string
          prompt: string
          provider: string
          response?: string | null
          tokens_used?: number | null
        }
        Update: {
          automation_execution_id?: string | null
          cost_usd?: number | null
          created_at?: string | null
          error_message?: string | null
          id?: string
          latency_ms?: number | null
          model?: string
          node_id?: string | null
          org_id?: string
          prompt?: string
          provider?: string
          response?: string | null
          tokens_used?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_execution_logs_crmecoup_automation_execution_id_fkey"
            columns: ["automation_execution_id"]
            isOneToOne: false
            referencedRelation: "automation_executions_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_execution_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_execution_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_execution_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_execution_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_function_calls_crmecoup: {
        Row: {
          arguments: Json
          completed_at: string | null
          created_at: string | null
          duration_ms: number | null
          error_details: Json | null
          error_message: string | null
          execution_id: string | null
          function_name: string
          id: string
          node_execution_id: string | null
          org_id: string
          result: Json | null
          started_at: string | null
          status: string
          tool_id: string | null
        }
        Insert: {
          arguments?: Json
          completed_at?: string | null
          created_at?: string | null
          duration_ms?: number | null
          error_details?: Json | null
          error_message?: string | null
          execution_id?: string | null
          function_name: string
          id?: string
          node_execution_id?: string | null
          org_id: string
          result?: Json | null
          started_at?: string | null
          status?: string
          tool_id?: string | null
        }
        Update: {
          arguments?: Json
          completed_at?: string | null
          created_at?: string | null
          duration_ms?: number | null
          error_details?: Json | null
          error_message?: string | null
          execution_id?: string | null
          function_name?: string
          id?: string
          node_execution_id?: string | null
          org_id?: string
          result?: Json | null
          started_at?: string | null
          status?: string
          tool_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_function_calls_crmecoup_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "automation_executions_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_function_calls_crmecoup_node_execution_id_fkey"
            columns: ["node_execution_id"]
            isOneToOne: false
            referencedRelation: "automation_node_executions_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_function_calls_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_function_calls_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_function_calls_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_function_calls_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_function_calls_crmecoup_tool_id_fkey"
            columns: ["tool_id"]
            isOneToOne: false
            referencedRelation: "ai_tools_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_tool_executions_crmecoup: {
        Row: {
          conversation_id: string | null
          created_at: string | null
          created_by: string | null
          error_message: string | null
          execution_status: string
          execution_time_ms: number | null
          id: string
          input_params: Json
          org_id: string
          output_result: Json | null
          tool_name: string
        }
        Insert: {
          conversation_id?: string | null
          created_at?: string | null
          created_by?: string | null
          error_message?: string | null
          execution_status: string
          execution_time_ms?: number | null
          id?: string
          input_params: Json
          org_id: string
          output_result?: Json | null
          tool_name: string
        }
        Update: {
          conversation_id?: string | null
          created_at?: string | null
          created_by?: string | null
          error_message?: string | null
          execution_status?: string
          execution_time_ms?: number | null
          id?: string
          input_params?: Json
          org_id?: string
          output_result?: Json | null
          tool_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org_id"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org_id"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org_id"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org_id"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_tool_org_overrides_crmecoup: {
        Row: {
          created_at: string
          description_override: string | null
          id: string
          is_disabled: boolean
          org_id: string
          parameters_schema_override: Json | null
          reason: string | null
          tool_name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description_override?: string | null
          id?: string
          is_disabled?: boolean
          org_id: string
          parameters_schema_override?: Json | null
          reason?: string | null
          tool_name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description_override?: string | null
          id?: string
          is_disabled?: boolean
          org_id?: string
          parameters_schema_override?: Json | null
          reason?: string | null
          tool_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_tool_org_overrides_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_tool_org_overrides_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tool_org_overrides_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_tool_org_overrides_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      ai_tools_change_log_crmecoup: {
        Row: {
          change_type: string
          changed_at: string
          changed_by: string | null
          id: string
          new_value: Json | null
          old_value: Json | null
          tool_id: string | null
          tool_name: string
        }
        Insert: {
          change_type: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          tool_id?: string | null
          tool_name: string
        }
        Update: {
          change_type?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          tool_id?: string | null
          tool_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_tools_change_log_crmecoup_tool_id_fkey"
            columns: ["tool_id"]
            isOneToOne: false
            referencedRelation: "ai_tools_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_tools_crmecoup: {
        Row: {
          category: string | null
          created_at: string | null
          description: string
          execution_count: number | null
          id: string
          is_active: boolean | null
          is_system_tool: boolean | null
          last_executed_at: string | null
          name: string
          org_id: string | null
          parameters_schema: Json
          updated_at: string | null
        }
        Insert: {
          category?: string | null
          created_at?: string | null
          description: string
          execution_count?: number | null
          id?: string
          is_active?: boolean | null
          is_system_tool?: boolean | null
          last_executed_at?: string | null
          name: string
          org_id?: string | null
          parameters_schema?: Json
          updated_at?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string | null
          description?: string
          execution_count?: number | null
          id?: string
          is_active?: boolean | null
          is_system_tool?: boolean | null
          last_executed_at?: string | null
          name?: string
          org_id?: string | null
          parameters_schema?: Json
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      api_credentials_meta: {
        Row: {
          access_token_encrypted: string
          app_id: string
          app_secret_encrypted: string
          created_at: string | null
          id: string
          is_active: boolean | null
          last_validated_at: string | null
          token_expires_at: string | null
          updated_at: string | null
        }
        Insert: {
          access_token_encrypted: string
          app_id: string
          app_secret_encrypted: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          last_validated_at?: string | null
          token_expires_at?: string | null
          updated_at?: string | null
        }
        Update: {
          access_token_encrypted?: string
          app_id?: string
          app_secret_encrypted?: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          last_validated_at?: string | null
          token_expires_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      api_keys_crmecoup: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          last_used_at: string | null
          name: string
          org_id: string
          scopes: string[]
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          last_used_at?: string | null
          name: string
          org_id: string
          scopes?: string[]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          last_used_at?: string | null
          name?: string
          org_id?: string
          scopes?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "api_keys_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "api_keys_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_keys_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "api_keys_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      app_config_internal: {
        Row: {
          created_at: string | null
          key: string
          value: string
        }
        Insert: {
          created_at?: string | null
          key: string
          value: string
        }
        Update: {
          created_at?: string | null
          key?: string
          value?: string
        }
        Relationships: []
      }
      asaas_subaccount_webhooks_crmecoup: {
        Row: {
          asaas_webhook_id: string | null
          created_at: string
          error_count: number
          events_subscribed: string[]
          id: string
          last_ping_at: string | null
          org_id: string
          status: string
          subaccount_id: string
          updated_at: string
          webhook_auth_token_encrypted: string
        }
        Insert: {
          asaas_webhook_id?: string | null
          created_at?: string
          error_count?: number
          events_subscribed?: string[]
          id?: string
          last_ping_at?: string | null
          org_id: string
          status?: string
          subaccount_id: string
          updated_at?: string
          webhook_auth_token_encrypted: string
        }
        Update: {
          asaas_webhook_id?: string | null
          created_at?: string
          error_count?: number
          events_subscribed?: string[]
          id?: string
          last_ping_at?: string | null
          org_id?: string
          status?: string
          subaccount_id?: string
          updated_at?: string
          webhook_auth_token_encrypted?: string
        }
        Relationships: [
          {
            foreignKeyName: "asaas_subaccount_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "asaas_subaccount_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asaas_subaccount_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "asaas_subaccount_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      asaas_webhook_events_crmecoup: {
        Row: {
          error: string | null
          event: string
          id: string
          org_id: string | null
          payment_id: string
          processed_at: string | null
          processing_status: string
          raw_payload: Json
          received_at: string
          subaccount_id: string | null
        }
        Insert: {
          error?: string | null
          event: string
          id?: string
          org_id?: string | null
          payment_id: string
          processed_at?: string | null
          processing_status?: string
          raw_payload: Json
          received_at?: string
          subaccount_id?: string | null
        }
        Update: {
          error?: string | null
          event?: string
          id?: string
          org_id?: string | null
          payment_id?: string
          processed_at?: string | null
          processing_status?: string
          raw_payload?: Json
          received_at?: string
          subaccount_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asaas_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "asaas_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asaas_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "asaas_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      assignment_log_crmecoup: {
        Row: {
          assigned_at: string
          attendant_id: string | null
          conversation_id: string
          fallback_applied: string | null
          id: string
          org_id: string
          reason: string
          strategy_used: string | null
        }
        Insert: {
          assigned_at?: string
          attendant_id?: string | null
          conversation_id: string
          fallback_applied?: string | null
          id?: string
          org_id: string
          reason: string
          strategy_used?: string | null
        }
        Update: {
          assigned_at?: string
          attendant_id?: string | null
          conversation_id?: string
          fallback_applied?: string | null
          id?: string
          org_id?: string
          reason?: string
          strategy_used?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignment_log_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_log_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "assignment_log_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "assignment_log_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "assignment_log_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_log_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "assignment_log_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      audit_log_crmecoup: {
        Row: {
          action: string
          created_at: string
          diff_json: Json
          id: number
          ip: unknown
          old_data: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id?: string
          record_id?: string
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log_crmecoup_202604: {
        Row: {
          action: string
          created_at: string
          diff_json: Json
          id: number
          ip: unknown
          old_data: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id?: string
          record_id?: string
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log_crmecoup_202605: {
        Row: {
          action: string
          created_at: string
          diff_json: Json
          id: number
          ip: unknown
          old_data: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id?: string
          record_id?: string
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log_crmecoup_202606: {
        Row: {
          action: string
          created_at: string
          diff_json: Json
          id: number
          ip: unknown
          old_data: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id?: string
          record_id?: string
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log_crmecoup_202607: {
        Row: {
          action: string
          created_at: string
          diff_json: Json
          id: number
          ip: unknown
          old_data: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id?: string
          record_id?: string
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log_crmecoup_202608: {
        Row: {
          action: string
          created_at: string
          diff_json: Json
          id: number
          ip: unknown
          old_data: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id: string
          record_id: string
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff_json?: Json
          id?: number
          ip?: unknown
          old_data?: Json | null
          org_id?: string
          record_id?: string
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      automation_contact_runs_crmecoup: {
        Row: {
          automation_id: string
          contact_id: string
          id: string
          last_run_at: string
          org_id: string
          run_count: number
        }
        Insert: {
          automation_id: string
          contact_id: string
          id?: string
          last_run_at?: string
          org_id: string
          run_count?: number
        }
        Update: {
          automation_id?: string
          contact_id?: string
          id?: string
          last_run_at?: string
          org_id?: string
          run_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "automation_contact_runs_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_contact_runs_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_contact_runs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "automation_contact_runs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_contact_runs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "automation_contact_runs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      automation_draft_edges_crmecoup: {
        Row: {
          automation_id: string
          condition_type: string | null
          created_at: string | null
          id: string
          label: string | null
          source_handle: string | null
          source_node_id: string
          target_handle: string | null
          target_node_id: string
        }
        Insert: {
          automation_id: string
          condition_type?: string | null
          created_at?: string | null
          id?: string
          label?: string | null
          source_handle?: string | null
          source_node_id: string
          target_handle?: string | null
          target_node_id: string
        }
        Update: {
          automation_id?: string
          condition_type?: string | null
          created_at?: string | null
          id?: string
          label?: string | null
          source_handle?: string | null
          source_node_id?: string
          target_handle?: string | null
          target_node_id?: string
        }
        Relationships: []
      }
      automation_draft_nodes_crmecoup: {
        Row: {
          automation_id: string
          config: Json
          created_at: string | null
          id: string
          label: string | null
          node_subtype: string
          node_type: string
          position_x: number | null
          position_y: number | null
          updated_at: string | null
        }
        Insert: {
          automation_id: string
          config?: Json
          created_at?: string | null
          id?: string
          label?: string | null
          node_subtype: string
          node_type: string
          position_x?: number | null
          position_y?: number | null
          updated_at?: string | null
        }
        Update: {
          automation_id?: string
          config?: Json
          created_at?: string | null
          id?: string
          label?: string | null
          node_subtype?: string
          node_type?: string
          position_x?: number | null
          position_y?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      automation_edges_crmecoup: {
        Row: {
          automation_id: string
          condition_type: string | null
          created_at: string | null
          id: string
          label: string | null
          source_handle: string | null
          source_node_id: string
          target_handle: string | null
          target_node_id: string
        }
        Insert: {
          automation_id: string
          condition_type?: string | null
          created_at?: string | null
          id?: string
          label?: string | null
          source_handle?: string | null
          source_node_id: string
          target_handle?: string | null
          target_node_id: string
        }
        Update: {
          automation_id?: string
          condition_type?: string | null
          created_at?: string | null
          id?: string
          label?: string | null
          source_handle?: string | null
          source_node_id?: string
          target_handle?: string | null
          target_node_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_edges_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_edges_crmecoup_source_node_id_fkey"
            columns: ["source_node_id"]
            isOneToOne: false
            referencedRelation: "automation_nodes_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_edges_crmecoup_target_node_id_fkey"
            columns: ["target_node_id"]
            isOneToOne: false
            referencedRelation: "automation_nodes_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_executions_crmecoup: {
        Row: {
          automation_id: string
          awaiting_answer_node_id: string | null
          awaiting_contact_id: string | null
          completed_at: string | null
          completed_nodes: number | null
          context_data: Json | null
          context_snapshot: Json | null
          current_node_id: string | null
          error_message: string | null
          execution_log: Json | null
          failed_nodes: number | null
          id: string
          is_simulation: boolean
          last_retry_at: string | null
          org_id: string
          paused_at: string | null
          resume_at: string | null
          retry_count: number
          skipped_nodes: number | null
          started_at: string | null
          status: string | null
          total_nodes: number | null
          trigger_data: Json | null
        }
        Insert: {
          automation_id: string
          awaiting_answer_node_id?: string | null
          awaiting_contact_id?: string | null
          completed_at?: string | null
          completed_nodes?: number | null
          context_data?: Json | null
          context_snapshot?: Json | null
          current_node_id?: string | null
          error_message?: string | null
          execution_log?: Json | null
          failed_nodes?: number | null
          id?: string
          is_simulation?: boolean
          last_retry_at?: string | null
          org_id: string
          paused_at?: string | null
          resume_at?: string | null
          retry_count?: number
          skipped_nodes?: number | null
          started_at?: string | null
          status?: string | null
          total_nodes?: number | null
          trigger_data?: Json | null
        }
        Update: {
          automation_id?: string
          awaiting_answer_node_id?: string | null
          awaiting_contact_id?: string | null
          completed_at?: string | null
          completed_nodes?: number | null
          context_data?: Json | null
          context_snapshot?: Json | null
          current_node_id?: string | null
          error_message?: string | null
          execution_log?: Json | null
          failed_nodes?: number | null
          id?: string
          is_simulation?: boolean
          last_retry_at?: string | null
          org_id?: string
          paused_at?: string | null
          resume_at?: string | null
          retry_count?: number
          skipped_nodes?: number | null
          started_at?: string | null
          status?: string | null
          total_nodes?: number | null
          trigger_data?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_executions_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_awaiting_answer_node_id_fkey"
            columns: ["awaiting_answer_node_id"]
            isOneToOne: false
            referencedRelation: "automation_nodes_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_awaiting_contact_id_fkey"
            columns: ["awaiting_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_current_node_id_fkey"
            columns: ["current_node_id"]
            isOneToOne: false
            referencedRelation: "automation_nodes_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "automation_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      automation_node_executions_crmecoup: {
        Row: {
          completed_at: string | null
          duration_ms: number | null
          error_details: Json | null
          error_message: string | null
          execution_id: string
          id: string
          input_data: Json | null
          node_id: string
          output_data: Json | null
          started_at: string | null
          status: string | null
        }
        Insert: {
          completed_at?: string | null
          duration_ms?: number | null
          error_details?: Json | null
          error_message?: string | null
          execution_id: string
          id?: string
          input_data?: Json | null
          node_id: string
          output_data?: Json | null
          started_at?: string | null
          status?: string | null
        }
        Update: {
          completed_at?: string | null
          duration_ms?: number | null
          error_details?: Json | null
          error_message?: string | null
          execution_id?: string
          id?: string
          input_data?: Json | null
          node_id?: string
          output_data?: Json | null
          started_at?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_node_executions_crmecoup_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "automation_executions_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_node_executions_crmecoup_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "automation_nodes_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_nodes_crmecoup: {
        Row: {
          automation_id: string
          config: Json
          created_at: string | null
          id: string
          label: string | null
          node_subtype: string
          node_type: string
          position_x: number | null
          position_y: number | null
          updated_at: string | null
        }
        Insert: {
          automation_id: string
          config?: Json
          created_at?: string | null
          id?: string
          label?: string | null
          node_subtype: string
          node_type: string
          position_x?: number | null
          position_y?: number | null
          updated_at?: string | null
        }
        Update: {
          automation_id?: string
          config?: Json
          created_at?: string | null
          id?: string
          label?: string | null
          node_subtype?: string
          node_type?: string
          position_x?: number | null
          position_y?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_nodes_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_templates_crmecoup: {
        Row: {
          category: string | null
          created_at: string | null
          created_by: string | null
          description: string | null
          icon: string | null
          id: string
          is_public: boolean | null
          name: string
          template_data: Json
          usage_count: number | null
        }
        Insert: {
          category?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          icon?: string | null
          id?: string
          is_public?: boolean | null
          name: string
          template_data: Json
          usage_count?: number | null
        }
        Update: {
          category?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          icon?: string | null
          id?: string
          is_public?: boolean | null
          name?: string
          template_data?: Json
          usage_count?: number | null
        }
        Relationships: []
      }
      automation_versions_crmecoup: {
        Row: {
          automation_id: string
          graph: Json
          id: string
          org_id: string
          published_at: string
          published_by: string | null
          version: number
        }
        Insert: {
          automation_id: string
          graph: Json
          id?: string
          org_id: string
          published_at?: string
          published_by?: string | null
          version: number
        }
        Update: {
          automation_id?: string
          graph?: Json
          id?: string
          org_id?: string
          published_at?: string
          published_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "automation_versions_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      automations_crmecoup: {
        Row: {
          active_version: number
          canvas_data: Json | null
          cooldown_minutes: number | null
          created_at: string | null
          created_by: string | null
          description: string | null
          execution_count: number | null
          failure_count: number | null
          group_name: string | null
          has_draft: boolean
          id: string
          is_active: boolean | null
          last_run_at: string | null
          name: string
          once_per_contact: boolean
          org_id: string
          success_count: number | null
          trigger_config: Json | null
          trigger_type: string
          updated_at: string | null
        }
        Insert: {
          active_version?: number
          canvas_data?: Json | null
          cooldown_minutes?: number | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          execution_count?: number | null
          failure_count?: number | null
          group_name?: string | null
          has_draft?: boolean
          id?: string
          is_active?: boolean | null
          last_run_at?: string | null
          name: string
          once_per_contact?: boolean
          org_id: string
          success_count?: number | null
          trigger_config?: Json | null
          trigger_type: string
          updated_at?: string | null
        }
        Update: {
          active_version?: number
          canvas_data?: Json | null
          cooldown_minutes?: number | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          execution_count?: number | null
          failure_count?: number | null
          group_name?: string | null
          has_draft?: boolean
          id?: string
          is_active?: boolean | null
          last_run_at?: string | null
          name?: string
          once_per_contact?: boolean
          org_id?: string
          success_count?: number | null
          trigger_config?: Json | null
          trigger_type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "automations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "automations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      boost_leads_crmecoup: {
        Row: {
          attempts: number
          boost_id: string
          contact_id: string
          created_at: string | null
          error_message: string | null
          id: string
          next_retry_at: string | null
          processed_at: string | null
          status: string
        }
        Insert: {
          attempts?: number
          boost_id: string
          contact_id: string
          created_at?: string | null
          error_message?: string | null
          id?: string
          next_retry_at?: string | null
          processed_at?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          boost_id?: string
          contact_id?: string
          created_at?: string | null
          error_message?: string | null
          id?: string
          next_retry_at?: string | null
          processed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "boost_leads_crmecoup_boost_id_fkey"
            columns: ["boost_id"]
            isOneToOne: false
            referencedRelation: "boosts_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      boosts_crmecoup: {
        Row: {
          automation_id: string | null
          boost_type: string
          completed_at: string | null
          config: Json | null
          created_at: string | null
          description: string | null
          failed_leads: number | null
          id: string
          name: string
          org_id: string
          processed_leads: number | null
          started_at: string | null
          status: string
          successful_leads: number | null
          total_leads: number | null
          updated_at: string | null
        }
        Insert: {
          automation_id?: string | null
          boost_type?: string
          completed_at?: string | null
          config?: Json | null
          created_at?: string | null
          description?: string | null
          failed_leads?: number | null
          id?: string
          name: string
          org_id: string
          processed_leads?: number | null
          started_at?: string | null
          status?: string
          successful_leads?: number | null
          total_leads?: number | null
          updated_at?: string | null
        }
        Update: {
          automation_id?: string | null
          boost_type?: string
          completed_at?: string | null
          config?: Json | null
          created_at?: string | null
          description?: string | null
          failed_leads?: number | null
          id?: string
          name?: string
          org_id?: string
          processed_leads?: number | null
          started_at?: string | null
          status?: string
          successful_leads?: number | null
          total_leads?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "boosts_crmecoup_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_filters_crmecoup: {
        Row: {
          campaign_id: string
          created_at: string | null
          filter_config: Json
          filter_type: string
          id: string
        }
        Insert: {
          campaign_id: string
          created_at?: string | null
          filter_config?: Json
          filter_type: string
          id?: string
        }
        Update: {
          campaign_id?: string
          created_at?: string | null
          filter_config?: Json
          filter_type?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_filters_crmecoup_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_stats_crmecoup: {
        Row: {
          campaign_id: string
          created_at: string | null
          date: string
          delivered_count: number | null
          failed_count: number | null
          hour: number | null
          id: string
          read_count: number | null
          replied_count: number | null
          sent_count: number | null
        }
        Insert: {
          campaign_id: string
          created_at?: string | null
          date: string
          delivered_count?: number | null
          failed_count?: number | null
          hour?: number | null
          id?: string
          read_count?: number | null
          replied_count?: number | null
          sent_count?: number | null
        }
        Update: {
          campaign_id?: string
          created_at?: string | null
          date?: string
          delivered_count?: number | null
          failed_count?: number | null
          hour?: number | null
          id?: string
          read_count?: number | null
          replied_count?: number | null
          sent_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_stats_crmecoup_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns_crmecoup: {
        Row: {
          cancelled_at: string | null
          channel_id: string
          completed_at: string | null
          created_at: string | null
          created_by: string
          delay_max_seconds: number | null
          delay_min_seconds: number | null
          delivered_count: number | null
          description: string | null
          failed_count: number | null
          id: string
          is_template: boolean
          media_type: string | null
          media_url: string | null
          message_template: string
          name: string
          org_id: string
          read_count: number | null
          replied_count: number | null
          scheduled_at: string | null
          send_window_json: Json | null
          sent_count: number | null
          started_at: string | null
          started_by_automation_id: string | null
          status: string | null
          total_contacts: number | null
          updated_at: string | null
        }
        Insert: {
          cancelled_at?: string | null
          channel_id: string
          completed_at?: string | null
          created_at?: string | null
          created_by: string
          delay_max_seconds?: number | null
          delay_min_seconds?: number | null
          delivered_count?: number | null
          description?: string | null
          failed_count?: number | null
          id?: string
          is_template?: boolean
          media_type?: string | null
          media_url?: string | null
          message_template: string
          name: string
          org_id: string
          read_count?: number | null
          replied_count?: number | null
          scheduled_at?: string | null
          send_window_json?: Json | null
          sent_count?: number | null
          started_at?: string | null
          started_by_automation_id?: string | null
          status?: string | null
          total_contacts?: number | null
          updated_at?: string | null
        }
        Update: {
          cancelled_at?: string | null
          channel_id?: string
          completed_at?: string | null
          created_at?: string | null
          created_by?: string
          delay_max_seconds?: number | null
          delay_min_seconds?: number | null
          delivered_count?: number | null
          description?: string | null
          failed_count?: number | null
          id?: string
          is_template?: boolean
          media_type?: string | null
          media_url?: string | null
          message_template?: string
          name?: string
          org_id?: string
          read_count?: number | null
          replied_count?: number | null
          scheduled_at?: string | null
          send_window_json?: Json | null
          sent_count?: number | null
          started_at?: string | null
          started_by_automation_id?: string | null
          status?: string | null
          total_contacts?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_crmecoup_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "campaigns_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "campaigns_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "campaigns_crmecoup_started_by_automation_id_fkey"
            columns: ["started_by_automation_id"]
            isOneToOne: false
            referencedRelation: "automations_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      channels_crmecoup: {
        Row: {
          config_json: Json | null
          created_at: string
          id: string
          is_active: boolean
          org_id: string
          provider: string
          type: string
          updated_at: string
        }
        Insert: {
          config_json?: Json | null
          created_at?: string
          id?: string
          is_active?: boolean
          org_id: string
          provider: string
          type: string
          updated_at?: string
        }
        Update: {
          config_json?: Json | null
          created_at?: string
          id?: string
          is_active?: boolean
          org_id?: string
          provider?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channels_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "channels_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channels_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "channels_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      client_payments_crmecoup: {
        Row: {
          asaas_customer_id: string | null
          asaas_payment_id: string | null
          bank_slip_url: string | null
          billing_type: string
          contact_id: string | null
          created_at: string
          created_by_user_id: string | null
          description: string | null
          discount_value_cents: number | null
          due_date: string
          external_reference: string | null
          fine_percent: number | null
          id: string
          interest_percent: number | null
          invoice_url: string | null
          metadata: Json
          net_value_cents: number | null
          org_id: string
          paid_at: string | null
          pix_copy_paste: string | null
          pix_qr_code: string | null
          reseller_org_id: string | null
          status: string
          updated_at: string
          value_cents: number
        }
        Insert: {
          asaas_customer_id?: string | null
          asaas_payment_id?: string | null
          bank_slip_url?: string | null
          billing_type: string
          contact_id?: string | null
          created_at?: string
          created_by_user_id?: string | null
          description?: string | null
          discount_value_cents?: number | null
          due_date: string
          external_reference?: string | null
          fine_percent?: number | null
          id?: string
          interest_percent?: number | null
          invoice_url?: string | null
          metadata?: Json
          net_value_cents?: number | null
          org_id: string
          paid_at?: string | null
          pix_copy_paste?: string | null
          pix_qr_code?: string | null
          reseller_org_id?: string | null
          status?: string
          updated_at?: string
          value_cents: number
        }
        Update: {
          asaas_customer_id?: string | null
          asaas_payment_id?: string | null
          bank_slip_url?: string | null
          billing_type?: string
          contact_id?: string | null
          created_at?: string
          created_by_user_id?: string | null
          description?: string | null
          discount_value_cents?: number | null
          due_date?: string
          external_reference?: string | null
          fine_percent?: number | null
          id?: string
          interest_percent?: number | null
          invoice_url?: string | null
          metadata?: Json
          net_value_cents?: number | null
          org_id?: string
          paid_at?: string | null
          pix_copy_paste?: string | null
          pix_qr_code?: string | null
          reseller_org_id?: string | null
          status?: string
          updated_at?: string
          value_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_payments_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_reseller_org_id_fkey"
            columns: ["reseller_org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_reseller_org_id_fkey"
            columns: ["reseller_org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_reseller_org_id_fkey"
            columns: ["reseller_org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "client_payments_crmecoup_reseller_org_id_fkey"
            columns: ["reseller_org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      clientes: {
        Row: {
          ativo: boolean | null
          ca_google_ads: string | null
          ca_meta_ads: string | null
          data_cadastro: string | null
          id: string
          nome: string
          orcamento_google_ads: number | null
          orcamento_meta_ads: number | null
          segmento: string | null
        }
        Insert: {
          ativo?: boolean | null
          ca_google_ads?: string | null
          ca_meta_ads?: string | null
          data_cadastro?: string | null
          id?: string
          nome: string
          orcamento_google_ads?: number | null
          orcamento_meta_ads?: number | null
          segmento?: string | null
        }
        Update: {
          ativo?: boolean | null
          ca_google_ads?: string | null
          ca_meta_ads?: string | null
          data_cadastro?: string | null
          id?: string
          nome?: string
          orcamento_google_ads?: number | null
          orcamento_meta_ads?: number | null
          segmento?: string | null
        }
        Relationships: []
      }
      clientes_chatwoot_uazapi: {
        Row: {
          api_token_chatwoot: string | null
          created_at: string | null
          id: string
          id_chatwoot: string | null
          id_inbox_chatwoot: string | null
          nome_canal_chatwoot: string | null
          nome_cliente: string | null
          nome_instancia_uazapi: string | null
          telefone_cliente: string | null
          token_uazapi: string | null
          url_chatwoot: string | null
        }
        Insert: {
          api_token_chatwoot?: string | null
          created_at?: string | null
          id?: string
          id_chatwoot?: string | null
          id_inbox_chatwoot?: string | null
          nome_canal_chatwoot?: string | null
          nome_cliente?: string | null
          nome_instancia_uazapi?: string | null
          telefone_cliente?: string | null
          token_uazapi?: string | null
          url_chatwoot?: string | null
        }
        Update: {
          api_token_chatwoot?: string | null
          created_at?: string | null
          id?: string
          id_chatwoot?: string | null
          id_inbox_chatwoot?: string | null
          nome_canal_chatwoot?: string | null
          nome_cliente?: string | null
          nome_instancia_uazapi?: string | null
          telefone_cliente?: string | null
          token_uazapi?: string | null
          url_chatwoot?: string | null
        }
        Relationships: []
      }
      contact_tags_crmecoup: {
        Row: {
          added_at: string
          added_by: string | null
          contact_id: string
          org_id: string
          tag_id: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          contact_id: string
          org_id: string
          tag_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          contact_id?: string
          org_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_tags_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "contact_tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "contact_tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "contact_tags_crmecoup_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts_crmecoup: {
        Row: {
          attributes_json: Json | null
          avatar_cached_at: string | null
          avatar_preview_url: string | null
          avatar_url: string | null
          created_at: string
          email: string | null
          external_id: string | null
          id: string
          instagram_id: string | null
          instagram_username: string | null
          name: string | null
          org_id: string
          phone: string | null
          uaz_data_cached_at: string | null
          uaz_wa_chatid: string | null
          updated_at: string
        }
        Insert: {
          attributes_json?: Json | null
          avatar_cached_at?: string | null
          avatar_preview_url?: string | null
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          external_id?: string | null
          id?: string
          instagram_id?: string | null
          instagram_username?: string | null
          name?: string | null
          org_id: string
          phone?: string | null
          uaz_data_cached_at?: string | null
          uaz_wa_chatid?: string | null
          updated_at?: string
        }
        Update: {
          attributes_json?: Json | null
          avatar_cached_at?: string | null
          avatar_preview_url?: string | null
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          external_id?: string | null
          id?: string
          instagram_id?: string | null
          instagram_username?: string | null
          name?: string | null
          org_id?: string
          phone?: string | null
          uaz_data_cached_at?: string | null
          uaz_wa_chatid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "contacts_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "contacts_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      conversation_reads_crmecoup: {
        Row: {
          conversation_id: string
          last_read_at: string
          org_id: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          last_read_at?: string
          org_id: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          last_read_at?: string
          org_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_reads_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_reads_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "conversation_reads_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
        ]
      }
      conversation_sla_config_crmecoup: {
        Row: {
          business_hours_end: string | null
          business_hours_only: boolean
          business_hours_start: string | null
          business_hours_timezone: string | null
          created_at: string | null
          enabled: boolean
          first_response_breach_minutes: number
          first_response_warning_minutes: number
          id: string
          org_id: string
          resolution_breach_minutes: number
          resolution_warning_minutes: number
          updated_at: string | null
        }
        Insert: {
          business_hours_end?: string | null
          business_hours_only?: boolean
          business_hours_start?: string | null
          business_hours_timezone?: string | null
          created_at?: string | null
          enabled?: boolean
          first_response_breach_minutes?: number
          first_response_warning_minutes?: number
          id?: string
          org_id: string
          resolution_breach_minutes?: number
          resolution_warning_minutes?: number
          updated_at?: string | null
        }
        Update: {
          business_hours_end?: string | null
          business_hours_only?: boolean
          business_hours_start?: string | null
          business_hours_timezone?: string | null
          created_at?: string | null
          enabled?: boolean
          first_response_breach_minutes?: number
          first_response_warning_minutes?: number
          id?: string
          org_id?: string
          resolution_breach_minutes?: number
          resolution_warning_minutes?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversation_sla_config_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversation_sla_config_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_sla_config_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversation_sla_config_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      conversation_tags_crmecoup: {
        Row: {
          conversation_id: string
          org_id: string
          tag_id: string
        }
        Insert: {
          conversation_id: string
          org_id: string
          tag_id: string
        }
        Update: {
          conversation_id?: string
          org_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_tags_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_tags_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "conversation_tags_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "conversation_tags_crmecoup_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_views_crmecoup: {
        Row: {
          created_at: string | null
          filters: Json
          icon: string | null
          id: string
          is_active: boolean
          name: string
          org_id: string
          position: number
          sort_direction: string | null
          sort_field: string | null
          updated_at: string | null
          user_id: string | null
          visibility: string
        }
        Insert: {
          created_at?: string | null
          filters?: Json
          icon?: string | null
          id?: string
          is_active?: boolean
          name: string
          org_id: string
          position?: number
          sort_direction?: string | null
          sort_field?: string | null
          updated_at?: string | null
          user_id?: string | null
          visibility?: string
        }
        Update: {
          created_at?: string | null
          filters?: Json
          icon?: string | null
          id?: string
          is_active?: boolean
          name?: string
          org_id?: string
          position?: number
          sort_direction?: string | null
          sort_field?: string | null
          updated_at?: string | null
          user_id?: string | null
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_views_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversation_views_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_views_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversation_views_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      conversations_crmecoup: {
        Row: {
          assignee_id: string | null
          channel_id: string | null
          contact_id: string
          conversation_key: string | null
          created_at: string
          deleted_at: string | null
          first_attendant_message_at: string | null
          first_reply_at: string | null
          handed_over_at: string | null
          handed_over_by: string | null
          handover_reason: string | null
          id: string
          is_ai_enabled: boolean | null
          is_read: boolean
          last_attendant_message_at: string | null
          last_inbound_message_at: string | null
          last_message_at: string | null
          last_message_from: string | null
          org_id: string
          outside_hours_replied_at: string | null
          platform: string | null
          priority: string
          resolved_at: string | null
          snoozed_until: string | null
          status: string
          temporarily_ai_due_to_no_attendant: boolean
          unread_count: number
          updated_at: string
          waiting_since: string | null
        }
        Insert: {
          assignee_id?: string | null
          channel_id?: string | null
          contact_id: string
          conversation_key?: string | null
          created_at?: string
          deleted_at?: string | null
          first_attendant_message_at?: string | null
          first_reply_at?: string | null
          handed_over_at?: string | null
          handed_over_by?: string | null
          handover_reason?: string | null
          id?: string
          is_ai_enabled?: boolean | null
          is_read?: boolean
          last_attendant_message_at?: string | null
          last_inbound_message_at?: string | null
          last_message_at?: string | null
          last_message_from?: string | null
          org_id: string
          outside_hours_replied_at?: string | null
          platform?: string | null
          priority?: string
          resolved_at?: string | null
          snoozed_until?: string | null
          status?: string
          temporarily_ai_due_to_no_attendant?: boolean
          unread_count?: number
          updated_at?: string
          waiting_since?: string | null
        }
        Update: {
          assignee_id?: string | null
          channel_id?: string | null
          contact_id?: string
          conversation_key?: string | null
          created_at?: string
          deleted_at?: string | null
          first_attendant_message_at?: string | null
          first_reply_at?: string | null
          handed_over_at?: string | null
          handed_over_by?: string | null
          handover_reason?: string | null
          id?: string
          is_ai_enabled?: boolean | null
          is_read?: boolean
          last_attendant_message_at?: string | null
          last_inbound_message_at?: string | null
          last_message_at?: string | null
          last_message_from?: string | null
          org_id?: string
          outside_hours_replied_at?: string | null
          platform?: string | null
          priority?: string
          resolved_at?: string | null
          snoozed_until?: string | null
          status?: string
          temporarily_ai_due_to_no_attendant?: boolean
          unread_count?: number
          updated_at?: string
          waiting_since?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_crmecoup_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      crm_activities_crmecoup: {
        Row: {
          assignee_id: string | null
          completed_at: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          deal_id: string | null
          description: string | null
          due_at: string | null
          id: string
          org_id: string
          status: string
          title: string
          type: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          completed_at?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          org_id: string
          status?: string
          title: string
          type: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          completed_at?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          org_id?: string
          status?: string
          title?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_activities_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activities_crmecoup_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "crm_activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "crm_activities_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      crm_rules_crmecoup: {
        Row: {
          active: boolean
          created_at: string
          id: string
          if_intent: string | null
          if_tag: string | null
          org_id: string
          then_assign_user_id: string | null
          then_stage_id: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          if_intent?: string | null
          if_tag?: string | null
          org_id: string
          then_assign_user_id?: string | null
          then_stage_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          if_intent?: string | null
          if_tag?: string | null
          org_id?: string
          then_assign_user_id?: string | null
          then_stage_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "crm_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "crm_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "crm_rules_crmecoup_then_stage_id_fkey"
            columns: ["then_stage_id"]
            isOneToOne: false
            referencedRelation: "stages_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      csat_responses_crmecoup: {
        Row: {
          comment: string | null
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          id: string
          org_id: string
          score: number
          survey_type: string
        }
        Insert: {
          comment?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          org_id: string
          score: number
          survey_type?: string
        }
        Update: {
          comment?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          org_id?: string
          score?: number
          survey_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "csat_responses_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "csat_responses_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "csat_responses_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "csat_responses_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      custom_ai_tools_crmecoup: {
        Row: {
          category: string | null
          color: string | null
          connections: Json
          created_at: string | null
          description: string | null
          display_name: string
          execution_count: number | null
          icon: string | null
          id: string
          input_schema: Json
          is_active: boolean | null
          is_system_tool: boolean | null
          last_executed_at: string | null
          name: string
          org_id: string
          output_schema: Json | null
          output_template: Json | null
          steps: Json
          updated_at: string | null
        }
        Insert: {
          category?: string | null
          color?: string | null
          connections?: Json
          created_at?: string | null
          description?: string | null
          display_name: string
          execution_count?: number | null
          icon?: string | null
          id?: string
          input_schema?: Json
          is_active?: boolean | null
          is_system_tool?: boolean | null
          last_executed_at?: string | null
          name: string
          org_id: string
          output_schema?: Json | null
          output_template?: Json | null
          steps?: Json
          updated_at?: string | null
        }
        Update: {
          category?: string | null
          color?: string | null
          connections?: Json
          created_at?: string | null
          description?: string | null
          display_name?: string
          execution_count?: number | null
          icon?: string | null
          id?: string
          input_schema?: Json
          is_active?: boolean | null
          is_system_tool?: boolean | null
          last_executed_at?: string | null
          name?: string
          org_id?: string
          output_schema?: Json | null
          output_template?: Json | null
          steps?: Json
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "custom_ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_ai_tools_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      custom_fields_crmecoup: {
        Row: {
          created_at: string
          description: string | null
          entity_type: string
          field_type: string
          group_name: string | null
          id: string
          is_always_visible: boolean
          is_private: boolean
          name: string
          options: Json | null
          org_id: string
          position: number
        }
        Insert: {
          created_at?: string
          description?: string | null
          entity_type?: string
          field_type?: string
          group_name?: string | null
          id?: string
          is_always_visible?: boolean
          is_private?: boolean
          name: string
          options?: Json | null
          org_id: string
          position?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          entity_type?: string
          field_type?: string
          group_name?: string | null
          id?: string
          is_always_visible?: boolean
          is_private?: boolean
          name?: string
          options?: Json | null
          org_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "custom_fields_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_fields_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_fields_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_fields_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      custom_tool_executions_crmecoup: {
        Row: {
          completed_at: string | null
          created_at: string | null
          duration_ms: number | null
          error_details: Json | null
          error_message: string | null
          id: string
          input_data: Json | null
          org_id: string
          output_data: Json | null
          started_at: string | null
          status: string
          steps_executed: Json | null
          tool_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          duration_ms?: number | null
          error_details?: Json | null
          error_message?: string | null
          id?: string
          input_data?: Json | null
          org_id: string
          output_data?: Json | null
          started_at?: string | null
          status?: string
          steps_executed?: Json | null
          tool_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          duration_ms?: number | null
          error_details?: Json | null
          error_message?: string | null
          id?: string
          input_data?: Json | null
          org_id?: string
          output_data?: Json | null
          started_at?: string | null
          status?: string
          steps_executed?: Json | null
          tool_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_tool_executions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "custom_tool_executions_crmecoup_tool_id_fkey"
            columns: ["tool_id"]
            isOneToOne: false
            referencedRelation: "custom_ai_tools_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_attachments_crmecoup: {
        Row: {
          created_at: string
          deal_id: string
          file_name: string
          file_size_bytes: number | null
          id: string
          mime_type: string | null
          org_id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          deal_id: string
          file_name: string
          file_size_bytes?: number | null
          id?: string
          mime_type?: string | null
          org_id: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          deal_id?: string
          file_name?: string
          file_size_bytes?: number | null
          id?: string
          mime_type?: string | null
          org_id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deal_attachments_crmecoup_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_attachments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_attachments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_attachments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_attachments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      deal_products_crmecoup: {
        Row: {
          addition: number | null
          created_at: string
          deal_id: string
          discount: number | null
          freight: number | null
          id: string
          name: string
          org_id: string
          position: number
          product_id: string | null
          quantity: number
          unit_price: number
        }
        Insert: {
          addition?: number | null
          created_at?: string
          deal_id: string
          discount?: number | null
          freight?: number | null
          id?: string
          name: string
          org_id: string
          position?: number
          product_id?: string | null
          quantity?: number
          unit_price?: number
        }
        Update: {
          addition?: number | null
          created_at?: string
          deal_id?: string
          discount?: number | null
          freight?: number | null
          id?: string
          name?: string
          org_id?: string
          position?: number
          product_id?: string | null
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "deal_products_crmecoup_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_products_crmecoup_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_tags_crmecoup: {
        Row: {
          added_at: string
          added_by: string | null
          deal_id: string
          org_id: string
          tag_id: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          deal_id: string
          org_id: string
          tag_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          deal_id?: string
          org_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_tags_crmecoup_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_tags_crmecoup_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_tags_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_tags_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_tags_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deal_tags_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      deals_crmecoup: {
        Row: {
          addition: number | null
          assignee_id: string | null
          attributes_json: Json
          closed_at: string | null
          contact_id: string
          conversation_id: string | null
          created_at: string
          discount: number | null
          freight: number | null
          id: string
          intent: string | null
          loss_reason_id: string | null
          org_id: string
          outcome: string
          pipeline_id: string
          position: number | null
          stage_id: string
          title: string
          updated_at: string
          value: number | null
        }
        Insert: {
          addition?: number | null
          assignee_id?: string | null
          attributes_json?: Json
          closed_at?: string | null
          contact_id: string
          conversation_id?: string | null
          created_at?: string
          discount?: number | null
          freight?: number | null
          id?: string
          intent?: string | null
          loss_reason_id?: string | null
          org_id: string
          outcome?: string
          pipeline_id: string
          position?: number | null
          stage_id: string
          title: string
          updated_at?: string
          value?: number | null
        }
        Update: {
          addition?: number | null
          assignee_id?: string | null
          attributes_json?: Json
          closed_at?: string | null
          contact_id?: string
          conversation_id?: string | null
          created_at?: string
          discount?: number | null
          freight?: number | null
          id?: string
          intent?: string | null
          loss_reason_id?: string | null
          org_id?: string
          outcome?: string
          pipeline_id?: string
          position?: number | null
          stage_id?: string
          title?: string
          updated_at?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "deals_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "deals_crmecoup_loss_reason_id_fkey"
            columns: ["loss_reason_id"]
            isOneToOne: false
            referencedRelation: "loss_reasons_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deals_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deals_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "deals_crmecoup_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_crmecoup_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      departments_crmecoup: {
        Row: {
          created_at: string
          id: string
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "departments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "departments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "departments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "departments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      discount_rules_ecoup: {
        Row: {
          created_at: string | null
          discount_percentage: number
          id: string
          is_active: boolean | null
          max_services: number
          min_services: number
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          discount_percentage: number
          id?: string
          is_active?: boolean | null
          max_services: number
          min_services: number
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          discount_percentage?: number
          id?: string
          is_active?: boolean | null
          max_services?: number
          min_services?: number
          updated_at?: string | null
        }
        Relationships: []
      }
      export_jobs_crmecoup: {
        Row: {
          completed_at: string | null
          created_at: string
          download_path: string | null
          download_url: string | null
          error: string | null
          expires_at: string | null
          file_size_bytes: number | null
          id: string
          manifest_json: Json | null
          org_id: string
          requested_by: string
          started_at: string | null
          status: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          download_path?: string | null
          download_url?: string | null
          error?: string | null
          expires_at?: string | null
          file_size_bytes?: number | null
          id?: string
          manifest_json?: Json | null
          org_id: string
          requested_by: string
          started_at?: string | null
          status?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          download_path?: string | null
          download_url?: string | null
          error?: string | null
          expires_at?: string | null
          file_size_bytes?: number | null
          id?: string
          manifest_json?: Json | null
          org_id?: string
          requested_by?: string
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "export_jobs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "export_jobs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "export_jobs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "export_jobs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      gupshup_templates_crmecoup: {
        Row: {
          category: string
          channel_id: string
          components_json: Json
          created_at: string | null
          gupshup_template_id: string
          id: string
          language: string
          last_synced_at: string | null
          name: string
          org_id: string
          quality_rating: string | null
          status: string
          updated_at: string | null
        }
        Insert: {
          category: string
          channel_id: string
          components_json?: Json
          created_at?: string | null
          gupshup_template_id: string
          id?: string
          language: string
          last_synced_at?: string | null
          name: string
          org_id: string
          quality_rating?: string | null
          status: string
          updated_at?: string | null
        }
        Update: {
          category?: string
          channel_id?: string
          components_json?: Json
          created_at?: string | null
          gupshup_template_id?: string
          id?: string
          language?: string
          last_synced_at?: string | null
          name?: string
          org_id?: string
          quality_rating?: string | null
          status?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gupshup_templates_crmecoup_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gupshup_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "gupshup_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gupshup_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "gupshup_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      gupshup_webhook_events_crmecoup: {
        Row: {
          channel_id: string
          error_message: string | null
          event_type: string
          gupshup_message_id: string | null
          id: string
          org_id: string | null
          payload_json: Json
          processed: boolean | null
          processed_at: string | null
          processing_status: string | null
          received_at: string | null
          retry_count: number | null
        }
        Insert: {
          channel_id: string
          error_message?: string | null
          event_type: string
          gupshup_message_id?: string | null
          id?: string
          org_id?: string | null
          payload_json: Json
          processed?: boolean | null
          processed_at?: string | null
          processing_status?: string | null
          received_at?: string | null
          retry_count?: number | null
        }
        Update: {
          channel_id?: string
          error_message?: string | null
          event_type?: string
          gupshup_message_id?: string | null
          id?: string
          org_id?: string | null
          payload_json?: Json
          processed?: boolean | null
          processed_at?: string | null
          processing_status?: string | null
          received_at?: string | null
          retry_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "gupshup_webhook_events_crmecoup_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gupshup_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "gupshup_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gupshup_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "gupshup_webhook_events_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      handover_logs_crmecoup: {
        Row: {
          action: string
          conversation_id: string
          created_at: string | null
          id: string
          org_id: string
          reason: string | null
          triggered_by: string | null
        }
        Insert: {
          action: string
          conversation_id: string
          created_at?: string | null
          id?: string
          org_id: string
          reason?: string | null
          triggered_by?: string | null
        }
        Update: {
          action?: string
          conversation_id?: string
          created_at?: string | null
          id?: string
          org_id?: string
          reason?: string | null
          triggered_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "handover_logs_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handover_logs_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "handover_logs_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "handover_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "handover_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handover_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "handover_logs_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      interactions_crmecoup: {
        Row: {
          contact_id: string
          created_at: string | null
          created_by: string | null
          deal_id: string | null
          id: string
          interaction_type: string
          metadata: Json | null
          notes: string
          occurred_at: string | null
          org_id: string
          title: string | null
        }
        Insert: {
          contact_id: string
          created_at?: string | null
          created_by?: string | null
          deal_id?: string | null
          id?: string
          interaction_type: string
          metadata?: Json | null
          notes: string
          occurred_at?: string | null
          org_id: string
          title?: string | null
        }
        Update: {
          contact_id?: string
          created_at?: string | null
          created_by?: string | null
          deal_id?: string | null
          id?: string
          interaction_type?: string
          metadata?: Json | null
          notes?: string
          occurred_at?: string | null
          org_id?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_contact"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_deal"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "interactions_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_crmecoup_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "interactions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "interactions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      knowledge_base_crmecoup: {
        Row: {
          chunk_count: number
          chunk_index: number
          content: string
          created_at: string | null
          document_group_id: string | null
          embedding: string | null
          embedding_model: string | null
          id: string
          metadata_json: Json | null
          org_id: string
          source_reference: string | null
          source_type: string
          title: string
          updated_at: string | null
        }
        Insert: {
          chunk_count?: number
          chunk_index?: number
          content: string
          created_at?: string | null
          document_group_id?: string | null
          embedding?: string | null
          embedding_model?: string | null
          id?: string
          metadata_json?: Json | null
          org_id: string
          source_reference?: string | null
          source_type: string
          title: string
          updated_at?: string | null
        }
        Update: {
          chunk_count?: number
          chunk_index?: number
          content?: string
          created_at?: string | null
          document_group_id?: string | null
          embedding?: string | null
          embedding_model?: string | null
          id?: string
          metadata_json?: Json | null
          org_id?: string
          source_reference?: string | null
          source_type?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_base_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "knowledge_base_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_base_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "knowledge_base_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      lists_crmecoup: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lists_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "lists_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lists_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "lists_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      loss_reasons_crmecoup: {
        Row: {
          created_at: string
          id: string
          is_required: boolean
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_required?: boolean
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_required?: boolean
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loss_reasons_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "loss_reasons_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loss_reasons_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "loss_reasons_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      macros_crmecoup: {
        Row: {
          actions: Json
          created_at: string | null
          description: string | null
          id: string
          is_active: boolean
          name: string
          org_id: string
          updated_at: string | null
          user_id: string | null
          visibility: string
        }
        Insert: {
          actions?: Json
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          org_id: string
          updated_at?: string | null
          user_id?: string | null
          visibility?: string
        }
        Update: {
          actions?: Json
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          org_id?: string
          updated_at?: string | null
          user_id?: string | null
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "macros_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "macros_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "macros_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "macros_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      memberships_crmecoup: {
        Row: {
          attendant_channels: string[]
          created_at: string
          custom_role_id: string | null
          expires_at: number | null
          id: string
          is_attendant: boolean
          is_available: boolean
          last_assigned_at: string | null
          max_concurrent_chats: number
          org_id: string
          role: string
          user_id: string
        }
        Insert: {
          attendant_channels?: string[]
          created_at?: string
          custom_role_id?: string | null
          expires_at?: number | null
          id?: string
          is_attendant?: boolean
          is_available?: boolean
          last_assigned_at?: string | null
          max_concurrent_chats?: number
          org_id: string
          role?: string
          user_id: string
        }
        Update: {
          attendant_channels?: string[]
          created_at?: string
          custom_role_id?: string | null
          expires_at?: number | null
          id?: string
          is_attendant?: boolean
          is_available?: boolean
          last_assigned_at?: string | null
          max_concurrent_chats?: number
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_crmecoup_custom_role_id_fkey"
            columns: ["custom_role_id"]
            isOneToOne: false
            referencedRelation: "user_roles_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      message_templates_crmecoup: {
        Row: {
          category: string | null
          content: string
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean | null
          last_used_at: string | null
          media_filename: string | null
          media_mime: string | null
          media_size: number | null
          media_type: string | null
          media_url: string | null
          name: string
          org_id: string
          updated_at: string | null
          usage_count: number | null
          variables: Json | null
        }
        Insert: {
          category?: string | null
          content: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          last_used_at?: string | null
          media_filename?: string | null
          media_mime?: string | null
          media_size?: number | null
          media_type?: string | null
          media_url?: string | null
          name: string
          org_id: string
          updated_at?: string | null
          usage_count?: number | null
          variables?: Json | null
        }
        Update: {
          category?: string | null
          content?: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          last_used_at?: string | null
          media_filename?: string | null
          media_mime?: string | null
          media_size?: number | null
          media_type?: string | null
          media_url?: string | null
          name?: string
          org_id?: string
          updated_at?: string | null
          usage_count?: number | null
          variables?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "message_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "message_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "message_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      messages_crmecoup: {
        Row: {
          body: string
          body_tsv: unknown
          campaign_id: string | null
          contact_id: string | null
          conversation_id: string
          created_at: string
          deleted_at: string | null
          direction: string
          edit_history: Json
          edited_at: string | null
          error_json: Json | null
          id: string
          is_forwarded: boolean
          link_preview: Json | null
          media_download_attempts: number
          media_download_failed: boolean
          media_download_next_retry_at: string | null
          media_type: string | null
          media_url: string | null
          message_type: string
          metadata_json: Json | null
          org_id: string
          private: boolean
          provider_message_id: string | null
          provider_pricing: Json | null
          reactions: Json
          reply_to_id: string | null
          reply_to_message_id: string | null
          status: string
        }
        Insert: {
          body: string
          body_tsv?: unknown
          campaign_id?: string | null
          contact_id?: string | null
          conversation_id: string
          created_at?: string
          deleted_at?: string | null
          direction: string
          edit_history?: Json
          edited_at?: string | null
          error_json?: Json | null
          id?: string
          is_forwarded?: boolean
          link_preview?: Json | null
          media_download_attempts?: number
          media_download_failed?: boolean
          media_download_next_retry_at?: string | null
          media_type?: string | null
          media_url?: string | null
          message_type?: string
          metadata_json?: Json | null
          org_id: string
          private?: boolean
          provider_message_id?: string | null
          provider_pricing?: Json | null
          reactions?: Json
          reply_to_id?: string | null
          reply_to_message_id?: string | null
          status?: string
        }
        Update: {
          body?: string
          body_tsv?: unknown
          campaign_id?: string | null
          contact_id?: string | null
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          direction?: string
          edit_history?: Json
          edited_at?: string | null
          error_json?: Json | null
          id?: string
          is_forwarded?: boolean
          link_preview?: Json | null
          media_download_attempts?: number
          media_download_failed?: boolean
          media_download_next_retry_at?: string | null
          media_type?: string | null
          media_url?: string | null
          message_type?: string
          metadata_json?: Json | null
          org_id?: string
          private?: boolean
          provider_message_id?: string | null
          provider_pricing?: Json | null
          reactions?: Json
          reply_to_id?: string | null
          reply_to_message_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_crmecoup_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "messages_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "messages_crmecoup_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      metricas_criativos_meta: {
        Row: {
          ad_format: string | null
          ad_id: string
          ad_name: string | null
          adset_id: string | null
          adset_name: string | null
          ca_meta_ads: string
          campaign_id: string | null
          campaign_name: string | null
          clicks: number | null
          cliente_id: string | null
          comments: number | null
          conversas: number | null
          cpc: number | null
          cpm: number | null
          created_at: string | null
          creative_id: string | null
          creative_name: string | null
          creative_type: string | null
          ctr: number | null
          data: string
          frequency: number | null
          id: string
          image_url: string | null
          impressions: number | null
          placement_feed_impressions: number | null
          placement_reels_impressions: number | null
          placement_search_impressions: number | null
          placement_stories_impressions: number | null
          reach: number | null
          reactions: number | null
          roas: number | null
          saves: number | null
          shares: number | null
          taxa_conversao: number | null
          thumbnail_url: string | null
          updated_at: string | null
          valor_conversoes: number | null
          valor_investido: number | null
          vendas: number | null
          video_avg_watch_time: number | null
          video_completion_rate: number | null
          video_p100_watched: number | null
          video_p25_watched: number | null
          video_p50_watched: number | null
          video_p75_watched: number | null
          video_url: string | null
          video_views: number | null
        }
        Insert: {
          ad_format?: string | null
          ad_id: string
          ad_name?: string | null
          adset_id?: string | null
          adset_name?: string | null
          ca_meta_ads: string
          campaign_id?: string | null
          campaign_name?: string | null
          clicks?: number | null
          cliente_id?: string | null
          comments?: number | null
          conversas?: number | null
          cpc?: number | null
          cpm?: number | null
          created_at?: string | null
          creative_id?: string | null
          creative_name?: string | null
          creative_type?: string | null
          ctr?: number | null
          data: string
          frequency?: number | null
          id?: string
          image_url?: string | null
          impressions?: number | null
          placement_feed_impressions?: number | null
          placement_reels_impressions?: number | null
          placement_search_impressions?: number | null
          placement_stories_impressions?: number | null
          reach?: number | null
          reactions?: number | null
          roas?: number | null
          saves?: number | null
          shares?: number | null
          taxa_conversao?: number | null
          thumbnail_url?: string | null
          updated_at?: string | null
          valor_conversoes?: number | null
          valor_investido?: number | null
          vendas?: number | null
          video_avg_watch_time?: number | null
          video_completion_rate?: number | null
          video_p100_watched?: number | null
          video_p25_watched?: number | null
          video_p50_watched?: number | null
          video_p75_watched?: number | null
          video_url?: string | null
          video_views?: number | null
        }
        Update: {
          ad_format?: string | null
          ad_id?: string
          ad_name?: string | null
          adset_id?: string | null
          adset_name?: string | null
          ca_meta_ads?: string
          campaign_id?: string | null
          campaign_name?: string | null
          clicks?: number | null
          cliente_id?: string | null
          comments?: number | null
          conversas?: number | null
          cpc?: number | null
          cpm?: number | null
          created_at?: string | null
          creative_id?: string | null
          creative_name?: string | null
          creative_type?: string | null
          ctr?: number | null
          data?: string
          frequency?: number | null
          id?: string
          image_url?: string | null
          impressions?: number | null
          placement_feed_impressions?: number | null
          placement_reels_impressions?: number | null
          placement_search_impressions?: number | null
          placement_stories_impressions?: number | null
          reach?: number | null
          reactions?: number | null
          roas?: number | null
          saves?: number | null
          shares?: number | null
          taxa_conversao?: number | null
          thumbnail_url?: string | null
          updated_at?: string | null
          valor_conversoes?: number | null
          valor_investido?: number | null
          vendas?: number | null
          video_avg_watch_time?: number | null
          video_completion_rate?: number | null
          video_p100_watched?: number | null
          video_p25_watched?: number | null
          video_p50_watched?: number | null
          video_p75_watched?: number | null
          video_url?: string | null
          video_views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "metricas_criativos_meta_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      metricas_google_ads: {
        Row: {
          ca_google_ads: string
          cliente: string | null
          cliente_id: string | null
          conversas: number | null
          custo_por_conversa: string | null
          custo_por_venda: string | null
          data: string
          id: string
          valor_investido: string | null
          vendas: number | null
        }
        Insert: {
          ca_google_ads: string
          cliente?: string | null
          cliente_id?: string | null
          conversas?: number | null
          custo_por_conversa?: string | null
          custo_por_venda?: string | null
          data: string
          id?: string
          valor_investido?: string | null
          vendas?: number | null
        }
        Update: {
          ca_google_ads?: string
          cliente?: string | null
          cliente_id?: string | null
          conversas?: number | null
          custo_por_conversa?: string | null
          custo_por_venda?: string | null
          data?: string
          id?: string
          valor_investido?: string | null
          vendas?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "metricas_google_ads_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      metricas_meta_ads: {
        Row: {
          ad_id: string | null
          ad_name: string | null
          adset_id: string | null
          adset_name: string | null
          ca_meta_ads: string
          campaign_id: string | null
          campaign_name: string | null
          clicks: number | null
          cliente: string | null
          cliente_id: string | null
          conversas: number | null
          cpc: number | null
          cpm: number | null
          ctr: number | null
          custo_por_conversa: string | null
          custo_por_venda: string | null
          data: string
          frequency: number | null
          id: string
          impressions: number | null
          post_comments: number | null
          post_reactions: number | null
          post_saves: number | null
          post_shares: number | null
          reach: number | null
          roas: number | null
          taxa_conversao: number | null
          update: string | null
          valor_conversoes: number | null
          valor_investido: string | null
          vendas: number | null
          video_avg_watch_time: number | null
          video_p100_watched: number | null
          video_p25_watched: number | null
          video_p50_watched: number | null
          video_p75_watched: number | null
          video_views: number | null
        }
        Insert: {
          ad_id?: string | null
          ad_name?: string | null
          adset_id?: string | null
          adset_name?: string | null
          ca_meta_ads: string
          campaign_id?: string | null
          campaign_name?: string | null
          clicks?: number | null
          cliente?: string | null
          cliente_id?: string | null
          conversas?: number | null
          cpc?: number | null
          cpm?: number | null
          ctr?: number | null
          custo_por_conversa?: string | null
          custo_por_venda?: string | null
          data: string
          frequency?: number | null
          id?: string
          impressions?: number | null
          post_comments?: number | null
          post_reactions?: number | null
          post_saves?: number | null
          post_shares?: number | null
          reach?: number | null
          roas?: number | null
          taxa_conversao?: number | null
          update?: string | null
          valor_conversoes?: number | null
          valor_investido?: string | null
          vendas?: number | null
          video_avg_watch_time?: number | null
          video_p100_watched?: number | null
          video_p25_watched?: number | null
          video_p50_watched?: number | null
          video_p75_watched?: number | null
          video_views?: number | null
        }
        Update: {
          ad_id?: string | null
          ad_name?: string | null
          adset_id?: string | null
          adset_name?: string | null
          ca_meta_ads?: string
          campaign_id?: string | null
          campaign_name?: string | null
          clicks?: number | null
          cliente?: string | null
          cliente_id?: string | null
          conversas?: number | null
          cpc?: number | null
          cpm?: number | null
          ctr?: number | null
          custo_por_conversa?: string | null
          custo_por_venda?: string | null
          data?: string
          frequency?: number | null
          id?: string
          impressions?: number | null
          post_comments?: number | null
          post_reactions?: number | null
          post_saves?: number | null
          post_shares?: number | null
          reach?: number | null
          roas?: number | null
          taxa_conversao?: number | null
          update?: string | null
          valor_conversoes?: number | null
          valor_investido?: string | null
          vendas?: number | null
          video_avg_watch_time?: number | null
          video_p100_watched?: number | null
          video_p25_watched?: number | null
          video_p50_watched?: number | null
          video_p75_watched?: number | null
          video_views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "metricas_meta_ads_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      org_webhooks_crmecoup: {
        Row: {
          created_at: string
          event: string
          id: string
          is_active: boolean
          org_id: string
          url: string
        }
        Insert: {
          created_at?: string
          event: string
          id?: string
          is_active?: boolean
          org_id: string
          url: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          is_active?: boolean
          org_id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "org_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "org_webhooks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      organizations_crmecoup: {
        Row: {
          account_status_jsonb: Json | null
          asaas_customer_id: string | null
          asaas_subaccount_api_key_encrypted: string | null
          asaas_subaccount_created_at: string | null
          asaas_subaccount_id: string | null
          asaas_subscription_id: string | null
          asaas_wallet_id: string | null
          assign_transition_message: string | null
          auto_assign_enabled: boolean
          auto_assign_fallback: string
          auto_assign_strategy: string
          billing_status: string
          branding_config_jsonb: Json
          business_hours_config: Json
          cancel_at_period_end: boolean
          created_at: string
          email_invalid: boolean
          feature_flags: Json
          id: string
          industry: string | null
          javascript_node_enabled: boolean
          lead_creation_mode: string | null
          name: string
          openai_api_key: string | null
          org_type: string
          parent_org_id: string | null
          plan_id: string | null
          stale_reassign_minutes: number
          timezone: string | null
          updated_at: string
        }
        Insert: {
          account_status_jsonb?: Json | null
          asaas_customer_id?: string | null
          asaas_subaccount_api_key_encrypted?: string | null
          asaas_subaccount_created_at?: string | null
          asaas_subaccount_id?: string | null
          asaas_subscription_id?: string | null
          asaas_wallet_id?: string | null
          assign_transition_message?: string | null
          auto_assign_enabled?: boolean
          auto_assign_fallback?: string
          auto_assign_strategy?: string
          billing_status?: string
          branding_config_jsonb?: Json
          business_hours_config?: Json
          cancel_at_period_end?: boolean
          created_at?: string
          email_invalid?: boolean
          feature_flags?: Json
          id?: string
          industry?: string | null
          javascript_node_enabled?: boolean
          lead_creation_mode?: string | null
          name: string
          openai_api_key?: string | null
          org_type?: string
          parent_org_id?: string | null
          plan_id?: string | null
          stale_reassign_minutes?: number
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          account_status_jsonb?: Json | null
          asaas_customer_id?: string | null
          asaas_subaccount_api_key_encrypted?: string | null
          asaas_subaccount_created_at?: string | null
          asaas_subaccount_id?: string | null
          asaas_subscription_id?: string | null
          asaas_wallet_id?: string | null
          assign_transition_message?: string | null
          auto_assign_enabled?: boolean
          auto_assign_fallback?: string
          auto_assign_strategy?: string
          billing_status?: string
          branding_config_jsonb?: Json
          business_hours_config?: Json
          cancel_at_period_end?: boolean
          created_at?: string
          email_invalid?: boolean
          feature_flags?: Json
          id?: string
          industry?: string | null
          javascript_node_enabled?: boolean
          lead_creation_mode?: string | null
          name?: string
          openai_api_key?: string | null
          org_type?: string
          parent_org_id?: string | null
          plan_id?: string | null
          stale_reassign_minutes?: number
          timezone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_crmecoup_parent_org_id_fkey"
            columns: ["parent_org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "organizations_crmecoup_parent_org_id_fkey"
            columns: ["parent_org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_crmecoup_parent_org_id_fkey"
            columns: ["parent_org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "organizations_crmecoup_parent_org_id_fkey"
            columns: ["parent_org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "organizations_crmecoup_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans_ecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos_donvicente: {
        Row: {
          acrescimo: string | null
          bairro: string | null
          canal_de_venda: string | null
          cep: string | null
          codigo_da_loja: string | null
          consumidor: string | null
          created_at: string | null
          data_da_venda: string | null
          desconto: string | null
          entrega: string | null
          entregador: string | null
          esta_cancelado: string | null
          id: string
          itens: string | null
          motivo_de_acrescimo: string | null
          motivo_do_desconto: string | null
          nome_da_loja: string | null
          numero_do_pedido_no_parceiro: string | null
          pagamento: string | null
          pedido: string | null
          tem_cupom: string | null
          tipo_do_pedido: string | null
          total: string | null
          total_taxa_de_servico: string | null
          turno: string | null
        }
        Insert: {
          acrescimo?: string | null
          bairro?: string | null
          canal_de_venda?: string | null
          cep?: string | null
          codigo_da_loja?: string | null
          consumidor?: string | null
          created_at?: string | null
          data_da_venda?: string | null
          desconto?: string | null
          entrega?: string | null
          entregador?: string | null
          esta_cancelado?: string | null
          id?: string
          itens?: string | null
          motivo_de_acrescimo?: string | null
          motivo_do_desconto?: string | null
          nome_da_loja?: string | null
          numero_do_pedido_no_parceiro?: string | null
          pagamento?: string | null
          pedido?: string | null
          tem_cupom?: string | null
          tipo_do_pedido?: string | null
          total?: string | null
          total_taxa_de_servico?: string | null
          turno?: string | null
        }
        Update: {
          acrescimo?: string | null
          bairro?: string | null
          canal_de_venda?: string | null
          cep?: string | null
          codigo_da_loja?: string | null
          consumidor?: string | null
          created_at?: string | null
          data_da_venda?: string | null
          desconto?: string | null
          entrega?: string | null
          entregador?: string | null
          esta_cancelado?: string | null
          id?: string
          itens?: string | null
          motivo_de_acrescimo?: string | null
          motivo_do_desconto?: string | null
          nome_da_loja?: string | null
          numero_do_pedido_no_parceiro?: string | null
          pagamento?: string | null
          pedido?: string | null
          tem_cupom?: string | null
          tipo_do_pedido?: string | null
          total?: string | null
          total_taxa_de_servico?: string | null
          turno?: string | null
        }
        Relationships: []
      }
      permissions_crmecoup: {
        Row: {
          category: string
          created_at: string | null
          description: string | null
          display_name: string
          id: string
          name: string
        }
        Insert: {
          category: string
          created_at?: string | null
          description?: string | null
          display_name: string
          id?: string
          name: string
        }
        Update: {
          category?: string
          created_at?: string | null
          description?: string | null
          display_name?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      pipeline_rules_crmecoup: {
        Row: {
          assignee_id: string | null
          conditions: Json | null
          created_at: string | null
          description: string | null
          id: string
          is_active: boolean | null
          name: string
          org_id: string
          priority: number | null
          target_pipeline_id: string
          target_stage_id: string | null
          updated_at: string | null
        }
        Insert: {
          assignee_id?: string | null
          conditions?: Json | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name: string
          org_id: string
          priority?: number | null
          target_pipeline_id: string
          target_stage_id?: string | null
          updated_at?: string | null
        }
        Update: {
          assignee_id?: string | null
          conditions?: Json | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name?: string
          org_id?: string
          priority?: number | null
          target_pipeline_id?: string
          target_stage_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "pipeline_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "pipeline_rules_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "pipeline_rules_crmecoup_target_pipeline_id_fkey"
            columns: ["target_pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_rules_crmecoup_target_stage_id_fkey"
            columns: ["target_stage_id"]
            isOneToOne: false
            referencedRelation: "stages_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      pipelines_crmecoup: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          name: string
          org_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          org_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipelines_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "pipelines_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipelines_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "pipelines_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      plans_ecoup: {
        Row: {
          audience: string
          base_price_cents: number
          client_allowance: number | null
          created_at: string
          features_jsonb: Json
          id: string
          is_active: boolean
          limits_jsonb: Json
          name: string
          overage_per_client_cents: number | null
          slug: string
          updated_at: string
        }
        Insert: {
          audience?: string
          base_price_cents?: number
          client_allowance?: number | null
          created_at?: string
          features_jsonb?: Json
          id?: string
          is_active?: boolean
          limits_jsonb?: Json
          name: string
          overage_per_client_cents?: number | null
          slug: string
          updated_at?: string
        }
        Update: {
          audience?: string
          base_price_cents?: number
          client_allowance?: number | null
          created_at?: string
          features_jsonb?: Json
          id?: string
          is_active?: boolean
          limits_jsonb?: Json
          name?: string
          overage_per_client_cents?: number | null
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      products_crmecoup: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          org_id: string
          price: number
          sku: string | null
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          org_id: string
          price?: number
          sku?: string | null
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          org_id?: string
          price?: number
          sku?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "products_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      profiles_crmecoup: {
        Row: {
          avatar_url: string | null
          cargo: string | null
          created_at: string
          email: string
          id: string
          nome: string
          nome_usuario: string | null
          org_id: string
          telefone: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          cargo?: string | null
          created_at?: string
          email: string
          id?: string
          nome: string
          nome_usuario?: string | null
          org_id: string
          telefone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          cargo?: string | null
          created_at?: string
          email?: string
          id?: string
          nome?: string
          nome_usuario?: string | null
          org_id?: string
          telefone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "profiles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "profiles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      profiles_ecoup: {
        Row: {
          cargo: string | null
          created_at: string
          email: string
          id: string
          nome: string
          nome_usuario: string | null
          telefone: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          cargo?: string | null
          created_at?: string
          email: string
          id?: string
          nome: string
          nome_usuario?: string | null
          telefone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cargo?: string | null
          created_at?: string
          email?: string
          id?: string
          nome?: string
          nome_usuario?: string | null
          telefone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      proposal_items_ecoup: {
        Row: {
          created_at: string | null
          id: string
          proposal_id: string
          quantity: number
          service_id: string
          total_price: number
          unit_price: number
        }
        Insert: {
          created_at?: string | null
          id?: string
          proposal_id: string
          quantity?: number
          service_id: string
          total_price: number
          unit_price: number
        }
        Update: {
          created_at?: string | null
          id?: string
          proposal_id?: string
          quantity?: number
          service_id?: string
          total_price?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "proposal_items_ecoup_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals_ecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_items_ecoup_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services_ecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      proposals_ecoup: {
        Row: {
          client_email: string | null
          client_name: string | null
          created_at: string | null
          discount_amount: number | null
          discount_percentage: number | null
          duration_months: number
          final_amount: number
          id: string
          status: string | null
          total_amount: number
          updated_at: string | null
          user_id: string
        }
        Insert: {
          client_email?: string | null
          client_name?: string | null
          created_at?: string | null
          discount_amount?: number | null
          discount_percentage?: number | null
          duration_months?: number
          final_amount: number
          id?: string
          status?: string | null
          total_amount: number
          updated_at?: string | null
          user_id: string
        }
        Update: {
          client_email?: string | null
          client_name?: string | null
          created_at?: string | null
          discount_amount?: number | null
          discount_percentage?: number | null
          duration_months?: number
          final_amount?: number
          id?: string
          status?: string | null
          total_amount?: number
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      quota_warnings_crmecoup: {
        Row: {
          created_at: string
          current_value: number
          id: string
          limit_value: number
          metric: string
          org_id: string
          period: string
          threshold_percent: number
        }
        Insert: {
          created_at?: string
          current_value: number
          id?: string
          limit_value: number
          metric: string
          org_id: string
          period: string
          threshold_percent?: number
        }
        Update: {
          created_at?: string
          current_value?: number
          id?: string
          limit_value?: number
          metric?: string
          org_id?: string
          period?: string
          threshold_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "quota_warnings_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "quota_warnings_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quota_warnings_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "quota_warnings_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      rate_limit_counters_crmecoup: {
        Row: {
          bucket_start: string
          count: number
          endpoint: string
          org_id: string
        }
        Insert: {
          bucket_start: string
          count?: number
          endpoint: string
          org_id: string
        }
        Update: {
          bucket_start?: string
          count?: number
          endpoint?: string
          org_id?: string
        }
        Relationships: []
      }
      reseller_impersonation_log_crmecoup: {
        Row: {
          actor_org_id: string | null
          actor_user_id: string
          ended_at: string | null
          id: string
          impersonated_org_id: string | null
          ip: string | null
          metadata_jsonb: Json | null
          reason: string | null
          started_at: string
          user_agent: string | null
        }
        Insert: {
          actor_org_id?: string | null
          actor_user_id: string
          ended_at?: string | null
          id?: string
          impersonated_org_id?: string | null
          ip?: string | null
          metadata_jsonb?: Json | null
          reason?: string | null
          started_at?: string
          user_agent?: string | null
        }
        Update: {
          actor_org_id?: string | null
          actor_user_id?: string
          ended_at?: string | null
          id?: string
          impersonated_org_id?: string | null
          ip?: string | null
          metadata_jsonb?: Json | null
          reason?: string | null
          started_at?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_actor_org_id_fkey"
            columns: ["actor_org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_actor_org_id_fkey"
            columns: ["actor_org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_actor_org_id_fkey"
            columns: ["actor_org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_actor_org_id_fkey"
            columns: ["actor_org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_impersonated_org_id_fkey"
            columns: ["impersonated_org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_impersonated_org_id_fkey"
            columns: ["impersonated_org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_impersonated_org_id_fkey"
            columns: ["impersonated_org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_impersonation_log_crmecoup_impersonated_org_id_fkey"
            columns: ["impersonated_org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      reseller_master_payments_crmecoup: {
        Row: {
          asaas_payment_id: string
          asaas_subscription_id: string | null
          created_at: string
          due_date: string | null
          event: string
          id: string
          invoice_url: string | null
          net_value_cents: number | null
          org_id: string
          paid_at: string | null
          raw_payload: Json
          status: string
          updated_at: string
          value_cents: number
        }
        Insert: {
          asaas_payment_id: string
          asaas_subscription_id?: string | null
          created_at?: string
          due_date?: string | null
          event: string
          id?: string
          invoice_url?: string | null
          net_value_cents?: number | null
          org_id: string
          paid_at?: string | null
          raw_payload?: Json
          status: string
          updated_at?: string
          value_cents: number
        }
        Update: {
          asaas_payment_id?: string
          asaas_subscription_id?: string | null
          created_at?: string
          due_date?: string | null
          event?: string
          id?: string
          invoice_url?: string | null
          net_value_cents?: number | null
          org_id?: string
          paid_at?: string | null
          raw_payload?: Json
          status?: string
          updated_at?: string
          value_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "reseller_master_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_master_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_master_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_master_payments_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      reseller_signup_intents_crmecoup: {
        Row: {
          asaas_customer_id: string | null
          asaas_payment_id: string | null
          cpf_cnpj: string
          created_at: string
          email: string
          error: string | null
          expires_at: string
          id: string
          ip_address: unknown
          name: string
          paid_at: string | null
          payment_link_id: string | null
          payment_link_url: string | null
          phone: string | null
          plan_slug: string
          provisioned_at: string | null
          provisioned_org_id: string | null
          status: string
          user_agent: string | null
        }
        Insert: {
          asaas_customer_id?: string | null
          asaas_payment_id?: string | null
          cpf_cnpj: string
          created_at?: string
          email: string
          error?: string | null
          expires_at?: string
          id?: string
          ip_address?: unknown
          name: string
          paid_at?: string | null
          payment_link_id?: string | null
          payment_link_url?: string | null
          phone?: string | null
          plan_slug: string
          provisioned_at?: string | null
          provisioned_org_id?: string | null
          status?: string
          user_agent?: string | null
        }
        Update: {
          asaas_customer_id?: string | null
          asaas_payment_id?: string | null
          cpf_cnpj?: string
          created_at?: string
          email?: string
          error?: string | null
          expires_at?: string
          id?: string
          ip_address?: unknown
          name?: string
          paid_at?: string | null
          payment_link_id?: string | null
          payment_link_url?: string | null
          phone?: string | null
          plan_slug?: string
          provisioned_at?: string | null
          provisioned_org_id?: string | null
          status?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reseller_signup_intents_crmecoup_provisioned_org_id_fkey"
            columns: ["provisioned_org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_signup_intents_crmecoup_provisioned_org_id_fkey"
            columns: ["provisioned_org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_signup_intents_crmecoup_provisioned_org_id_fkey"
            columns: ["provisioned_org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "reseller_signup_intents_crmecoup_provisioned_org_id_fkey"
            columns: ["provisioned_org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      role_permissions_crmecoup: {
        Row: {
          permission_id: string
          role_id: string
        }
        Insert: {
          permission_id: string
          role_id: string
        }
        Update: {
          permission_id?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_crmecoup_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_crmecoup_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "user_roles_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_messages_crmecoup: {
        Row: {
          body: string
          contact_id: string
          conversation_id: string | null
          created_at: string | null
          created_by: string | null
          error_message: string | null
          id: string
          media_url: string | null
          org_id: string
          retry_count: number | null
          scheduled_for: string
          sent_at: string | null
          started_at: string | null
          status: string
          template_id: string | null
          template_variables: Json | null
          timezone: string | null
        }
        Insert: {
          body: string
          contact_id: string
          conversation_id?: string | null
          created_at?: string | null
          created_by?: string | null
          error_message?: string | null
          id?: string
          media_url?: string | null
          org_id: string
          retry_count?: number | null
          scheduled_for: string
          sent_at?: string | null
          started_at?: string | null
          status?: string
          template_id?: string | null
          template_variables?: Json | null
          timezone?: string | null
        }
        Update: {
          body?: string
          contact_id?: string
          conversation_id?: string | null
          created_at?: string | null
          created_by?: string | null
          error_message?: string | null
          id?: string
          media_url?: string | null
          org_id?: string
          retry_count?: number | null
          scheduled_for?: string
          sent_at?: string | null
          started_at?: string | null
          status?: string
          template_id?: string | null
          template_variables?: Json | null
          timezone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_contact"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_ai_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "v_manual_conversations"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "message_templates_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      scraping_instagram_post: {
        Row: {
          comentarios_post: string | null
          conteudo_image: string | null
          conteudo_reel: string | null
          created_at: string | null
          data_post: string | null
          descricao_post: string | null
          id: string
          id_image: string | null
          id_post: string | null
          id_reel: string | null
          id_unico: string | null
          instagram_post: string | null
          likes_post: string | null
          tipo_post: string | null
          url_image: string | null
          url_post: string | null
          url_reel: string | null
        }
        Insert: {
          comentarios_post?: string | null
          conteudo_image?: string | null
          conteudo_reel?: string | null
          created_at?: string | null
          data_post?: string | null
          descricao_post?: string | null
          id?: string
          id_image?: string | null
          id_post?: string | null
          id_reel?: string | null
          id_unico?: string | null
          instagram_post?: string | null
          likes_post?: string | null
          tipo_post?: string | null
          url_image?: string | null
          url_post?: string | null
          url_reel?: string | null
        }
        Update: {
          comentarios_post?: string | null
          conteudo_image?: string | null
          conteudo_reel?: string | null
          created_at?: string | null
          data_post?: string | null
          descricao_post?: string | null
          id?: string
          id_image?: string | null
          id_post?: string | null
          id_reel?: string | null
          id_unico?: string | null
          instagram_post?: string | null
          likes_post?: string | null
          tipo_post?: string | null
          url_image?: string | null
          url_post?: string | null
          url_reel?: string | null
        }
        Relationships: []
      }
      services_ecoup: {
        Row: {
          category: string
          created_at: string | null
          description: string
          id: string
          is_active: boolean | null
          monthly_price: number | null
          name: string
          price: number | null
          service_key: string
          type: Database["public"]["Enums"]["service_type_ecoup"]
          updated_at: string | null
        }
        Insert: {
          category: string
          created_at?: string | null
          description: string
          id?: string
          is_active?: boolean | null
          monthly_price?: number | null
          name: string
          price?: number | null
          service_key: string
          type: Database["public"]["Enums"]["service_type_ecoup"]
          updated_at?: string | null
        }
        Update: {
          category?: string
          created_at?: string | null
          description?: string
          id?: string
          is_active?: boolean | null
          monthly_price?: number | null
          name?: string
          price?: number | null
          service_key?: string
          type?: Database["public"]["Enums"]["service_type_ecoup"]
          updated_at?: string | null
        }
        Relationships: []
      }
      sla_policies_crmecoup: {
        Row: {
          created_at: string
          id: string
          org_id: string
          response_minutes: number
          stage_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          response_minutes: number
          stage_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          response_minutes?: number
          stage_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sla_policies_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "sla_policies_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sla_policies_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "sla_policies_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "sla_policies_crmecoup_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      stages_crmecoup: {
        Row: {
          count_in_metrics: boolean
          created_at: string
          id: string
          name: string
          org_id: string
          pipeline_id: string
          position: number
          updated_at: string
        }
        Insert: {
          count_in_metrics?: boolean
          created_at?: string
          id?: string
          name: string
          org_id: string
          pipeline_id: string
          position?: number
          updated_at?: string
        }
        Update: {
          count_in_metrics?: boolean
          created_at?: string
          id?: string
          name?: string
          org_id?: string
          pipeline_id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "stages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "stages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "stages_crmecoup_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      super_admins_crmecoup: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          is_active: boolean | null
          last_login_at: string | null
          notes: string | null
          permissions: Json | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_active?: boolean | null
          last_login_at?: string | null
          notes?: string | null
          permissions?: Json | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_active?: boolean | null
          last_login_at?: string | null
          notes?: string | null
          permissions?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      suppression_list_crmecoup: {
        Row: {
          contact_id: string | null
          created_at: string
          created_by: string | null
          id: string
          org_id: string
          phone: string | null
          reason: string
          source: string | null
        }
        Insert: {
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          org_id: string
          phone?: string | null
          reason?: string
          source?: string | null
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          org_id?: string
          phone?: string | null
          reason?: string
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppression_list_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppression_list_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "suppression_list_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppression_list_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "suppression_list_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      sync_control_meta: {
        Row: {
          ads_synced: number | null
          ca_meta_ads: string
          cliente_id: string | null
          created_at: string | null
          creatives_synced: number | null
          error_count: number | null
          error_message: string | null
          id: string
          last_sync_date: string | null
          last_sync_timestamp: string | null
          next_sync_scheduled: string | null
          records_synced: number | null
          status: string | null
          sync_duration_ms: number | null
          updated_at: string | null
        }
        Insert: {
          ads_synced?: number | null
          ca_meta_ads: string
          cliente_id?: string | null
          created_at?: string | null
          creatives_synced?: number | null
          error_count?: number | null
          error_message?: string | null
          id?: string
          last_sync_date?: string | null
          last_sync_timestamp?: string | null
          next_sync_scheduled?: string | null
          records_synced?: number | null
          status?: string | null
          sync_duration_ms?: number | null
          updated_at?: string | null
        }
        Update: {
          ads_synced?: number | null
          ca_meta_ads?: string
          cliente_id?: string | null
          created_at?: string | null
          creatives_synced?: number | null
          error_count?: number | null
          error_message?: string | null
          id?: string
          last_sync_date?: string | null
          last_sync_timestamp?: string | null
          next_sync_scheduled?: string | null
          records_synced?: number | null
          status?: string | null
          sync_duration_ms?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sync_control_meta_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      sync_history_meta: {
        Row: {
          ads_days_synced: number | null
          ads_synced: number | null
          ca_meta_ads: string | null
          cliente_id: string | null
          completed_at: string | null
          created_at: string | null
          creatives_days_synced: number | null
          creatives_synced: number | null
          days_synced: number | null
          end_date: string
          error_message: string | null
          id: string
          progress_percentage: number | null
          records_synced: number | null
          start_date: string
          started_at: string | null
          status: string
          sync_type: string | null
          total_days: number | null
          updated_at: string | null
        }
        Insert: {
          ads_days_synced?: number | null
          ads_synced?: number | null
          ca_meta_ads?: string | null
          cliente_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          creatives_days_synced?: number | null
          creatives_synced?: number | null
          days_synced?: number | null
          end_date: string
          error_message?: string | null
          id?: string
          progress_percentage?: number | null
          records_synced?: number | null
          start_date: string
          started_at?: string | null
          status?: string
          sync_type?: string | null
          total_days?: number | null
          updated_at?: string | null
        }
        Update: {
          ads_days_synced?: number | null
          ads_synced?: number | null
          ca_meta_ads?: string | null
          cliente_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          creatives_days_synced?: number | null
          creatives_synced?: number | null
          days_synced?: number | null
          end_date?: string
          error_message?: string | null
          id?: string
          progress_percentage?: number | null
          records_synced?: number | null
          start_date?: string
          started_at?: string | null
          status?: string
          sync_type?: string | null
          total_days?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sync_history_meta_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      tags_crmecoup: {
        Row: {
          color: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          org_id: string
          updated_at: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          org_id: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tags_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      tasks_crmecoup: {
        Row: {
          assigned_to: string | null
          completed_at: string | null
          contact_id: string | null
          created_at: string | null
          created_by: string | null
          deal_id: string | null
          description: string | null
          due_date: string | null
          id: string
          metadata: Json | null
          org_id: string
          priority: string | null
          status: string
          title: string
          updated_at: string | null
        }
        Insert: {
          assigned_to?: string | null
          completed_at?: string | null
          contact_id?: string | null
          created_at?: string | null
          created_by?: string | null
          deal_id?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          metadata?: Json | null
          org_id: string
          priority?: string | null
          status?: string
          title: string
          updated_at?: string | null
        }
        Update: {
          assigned_to?: string | null
          completed_at?: string | null
          contact_id?: string | null
          created_at?: string | null
          created_by?: string | null
          deal_id?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          metadata?: Json | null
          org_id?: string
          priority?: string | null
          status?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_contact"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_deal"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      uazapi_webhook_events_crmecoup: {
        Row: {
          attempts: number
          channel_id: string | null
          error_text: string | null
          event_id: string | null
          event_type: string | null
          fanout_orgs: string[] | null
          id: string
          org_id: string | null
          processed_at: string | null
          raw_payload: Json
          received_at: string
          status: string
        }
        Insert: {
          attempts?: number
          channel_id?: string | null
          error_text?: string | null
          event_id?: string | null
          event_type?: string | null
          fanout_orgs?: string[] | null
          id?: string
          org_id?: string | null
          processed_at?: string | null
          raw_payload: Json
          received_at?: string
          status?: string
        }
        Update: {
          attempts?: number
          channel_id?: string | null
          error_text?: string | null
          event_id?: string | null
          event_type?: string | null
          fanout_orgs?: string[] | null
          id?: string
          org_id?: string | null
          processed_at?: string | null
          raw_payload?: Json
          received_at?: string
          status?: string
        }
        Relationships: []
      }
      usage_counters_crmecoup: {
        Row: {
          last_updated: string
          limit_snapshot: number | null
          metric: string
          org_id: string
          period: string
          value: number
        }
        Insert: {
          last_updated?: string
          limit_snapshot?: number | null
          metric: string
          org_id: string
          period: string
          value?: number
        }
        Update: {
          last_updated?: string
          limit_snapshot?: number | null
          metric?: string
          org_id?: string
          period?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "usage_counters_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "usage_counters_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usage_counters_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "usage_counters_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      user_context_crmecoup: {
        Row: {
          current_org_id: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          current_org_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          current_org_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_permissions_crmecoup: {
        Row: {
          created_at: string | null
          granted: boolean | null
          granted_by: string | null
          id: string
          org_id: string
          permission_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          granted?: boolean | null
          granted_by?: string | null
          id?: string
          org_id: string
          permission_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          granted?: boolean | null
          granted_by?: string | null
          id?: string
          org_id?: string
          permission_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permissions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "user_permissions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permissions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "user_permissions_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "user_permissions_crmecoup_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles_crmecoup: {
        Row: {
          created_at: string | null
          description: string | null
          display_name: string
          id: string
          is_system: boolean
          name: string
          org_id: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          display_name: string
          id?: string
          is_system?: boolean
          name: string
          org_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          display_name?: string
          id?: string
          is_system?: boolean
          name?: string
          org_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "user_roles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "user_roles_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      user_roles_ecoup: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role_ecoup"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role_ecoup"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role_ecoup"]
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_cloud_templates_crmecoup: {
        Row: {
          category: string
          channel_id: string
          components: Json
          created_at: string | null
          id: string
          language: string
          last_synced_at: string | null
          meta_template_id: string
          name: string
          org_id: string
          quality_score: Json | null
          rejection_reason: string | null
          status: string
          updated_at: string | null
          variable_count: number | null
          variable_names: Json | null
        }
        Insert: {
          category: string
          channel_id: string
          components: Json
          created_at?: string | null
          id?: string
          language: string
          last_synced_at?: string | null
          meta_template_id: string
          name: string
          org_id: string
          quality_score?: Json | null
          rejection_reason?: string | null
          status: string
          updated_at?: string | null
          variable_count?: number | null
          variable_names?: Json | null
        }
        Update: {
          category?: string
          channel_id?: string
          components?: Json
          created_at?: string | null
          id?: string
          language?: string
          last_synced_at?: string | null
          meta_template_id?: string
          name?: string
          org_id?: string
          quality_score?: Json | null
          rejection_reason?: string | null
          status?: string
          updated_at?: string | null
          variable_count?: number | null
          variable_names?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_cloud_templates_crmecoup_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_cloud_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "whatsapp_cloud_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_cloud_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "whatsapp_cloud_templates_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      whatsapp_cloud_webhook_events_crmecoup: {
        Row: {
          channel_id: string
          error: string | null
          event_id: string
          event_type: string
          id: string
          processed: boolean | null
          processed_at: string | null
          raw_payload: Json
          received_at: string | null
          retry_count: number | null
        }
        Insert: {
          channel_id: string
          error?: string | null
          event_id: string
          event_type: string
          id?: string
          processed?: boolean | null
          processed_at?: string | null
          raw_payload: Json
          received_at?: string | null
          retry_count?: number | null
        }
        Update: {
          channel_id?: string
          error?: string | null
          event_id?: string
          event_type?: string
          id?: string
          processed?: boolean | null
          processed_at?: string | null
          raw_payload?: Json
          received_at?: string | null
          retry_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_cloud_webhook_events_crmecoup_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels_crmecoup"
            referencedColumns: ["id"]
          },
        ]
      }
      working_hours_crmecoup: {
        Row: {
          created_at: string
          id: string
          name: string
          org_id: string
          schedule: Json
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          org_id: string
          schedule?: Json
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          org_id?: string
          schedule?: Json
        }
        Relationships: [
          {
            foreignKeyName: "working_hours_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "working_hours_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "working_hours_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "working_hours_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
    }
    Views: {
      organization_stats_view: {
        Row: {
          conversations_last_30_days: number | null
          created_at: string | null
          deals_last_30_days: number | null
          lead_creation_mode: string | null
          org_id: string | null
          org_name: string | null
          total_channels: number | null
          total_contacts: number | null
          total_conversations: number | null
          total_deals: number | null
          total_pipeline_value: number | null
          total_pipelines: number | null
          total_users: number | null
        }
        Relationships: []
      }
      v_admin_reseller_mrr_monthly: {
        Row: {
          churn_rate: number | null
          churned_count: number | null
          month: string | null
          mrr_cents: number | null
          new_count: number | null
          reseller_count: number | null
        }
        Relationships: []
      }
      v_ai_conversations: {
        Row: {
          contact_id: string | null
          contact_name: string | null
          contact_phone: string | null
          conversation_id: string | null
          created_at: string | null
          last_message_at: string | null
          org_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      v_attendance_metrics: {
        Row: {
          attendants_active: number | null
          attendants_offline: number | null
          avg_time_to_pickup_seconds: number | null
          conversations_with_handoff: number | null
          handoff_rate: number | null
          metric_date: string | null
          org_id: string | null
          return_to_ai_count: number | null
          return_to_ai_rate: number | null
          top_handover_reasons: Json | null
          total_conversations: number | null
        }
        Relationships: []
      }
      v_attendant_workload: {
        Row: {
          attendant_channels: string[] | null
          avg_response_time_today_seconds: number | null
          conversations_today: number | null
          current_load: number | null
          is_available: boolean | null
          last_assigned_at: string | null
          max_concurrent_chats: number | null
          membership_id: string | null
          org_id: string | null
          user_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "memberships_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      v_delayed_messages: {
        Row: {
          body: string | null
          contact_id: string | null
          created_at: string | null
          id: string | null
          minutes_late: number | null
          org_id: string | null
          scheduled_for: string | null
        }
        Insert: {
          body?: string | null
          contact_id?: string | null
          created_at?: string | null
          id?: string | null
          minutes_late?: never
          org_id?: string | null
          scheduled_for?: string | null
        }
        Update: {
          body?: string | null
          contact_id?: string | null
          created_at?: string | null
          id?: string | null
          minutes_late?: never
          org_id?: string | null
          scheduled_for?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_contact"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "scheduled_messages_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      v_manual_conversations: {
        Row: {
          contact_id: string | null
          contact_name: string | null
          contact_phone: string | null
          conversation_id: string | null
          handed_over_at: string | null
          handover_reason: string | null
          last_message_at: string | null
          minutes_waiting: number | null
          org_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_crmecoup_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "conversations_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      v_org_usage_crmecoup: {
        Row: {
          api_calls_24h: number | null
          campaigns_30d: number | null
          contacts_total: number | null
          deals_active: number | null
          msgs_ai_30d: number | null
          msgs_in_30d: number | null
          msgs_out_30d: number | null
          org_created_at: string | null
          org_id: string | null
          org_name: string | null
          refreshed_at: string | null
          storage_bytes: number | null
        }
        Relationships: []
      }
      v_tasks_pending: {
        Row: {
          assigned_to: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string | null
          deal_title: string | null
          description: string | null
          due_date: string | null
          id: string | null
          is_overdue: boolean | null
          org_id: string | null
          priority: string | null
          title: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "fk_org"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization_stats_view"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_crmecoup"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_attendance_metrics"
            referencedColumns: ["org_id"]
          },
          {
            foreignKeyName: "tasks_crmecoup_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "v_org_usage_crmecoup"
            referencedColumns: ["org_id"]
          },
        ]
      }
      v_unified_dispatch_queue: {
        Row: {
          completed_at: string | null
          failed: number | null
          id: string | null
          kind: string | null
          name: string | null
          org_id: string | null
          started_at: string | null
          status: string | null
          successful: number | null
          total: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_audit_log_retention: { Args: never; Returns: number }
      ai_usage_summary: {
        Args: { p_from?: string; p_org_id: string; p_to?: string }
        Returns: Json
      }
      assign_next_attendant: {
        Args: {
          p_channel?: string
          p_conversation_id: string
          p_org_id: string
          p_reason?: string
        }
        Returns: string
      }
      auto_set_first_org: { Args: never; Returns: undefined }
      automation_can_run_for_contact: {
        Args: {
          p_automation_id: string
          p_contact_id: string
          p_cooldown: number
          p_once: boolean
        }
        Returns: boolean
      }
      automation_trigger_matches: {
        Args: { p_config: Json; p_trigger_data: Json; p_trigger_type: string }
        Returns: boolean
      }
      build_system_prompt: {
        Args: {
          p_constraints: string[]
          p_fallback_system_prompt: string
          p_persona: string
          p_role: string
          p_skills: string[]
        }
        Returns: string
      }
      call_automation_executor: {
        Args: {
          p_automation_id: string
          p_context: Json
          p_execution_id: string
          p_trigger_data: Json
        }
        Returns: number
      }
      call_automation_executor_simple: {
        Args: {
          p_automation_id: string
          p_context: Json
          p_execution_id: string
          p_trigger_data: Json
        }
        Returns: number
      }
      cancel_boost: { Args: { p_boost_id: string }; Returns: boolean }
      cancel_campaign_messages: {
        Args: { p_campaign_id: string }
        Returns: number
      }
      cancel_scheduled_message: {
        Args: { p_scheduled_message_id: string }
        Returns: boolean
      }
      cancel_sync_history: { Args: { sync_id: string }; Returns: undefined }
      check_automation_cron_status: {
        Args: never
        Returns: {
          active: boolean
          command: string
          database: string
          jobid: number
          jobname: string
          nodename: string
          nodeport: number
          schedule: string
          username: string
        }[]
      }
      check_org_quota: {
        Args: { p_delta?: number; p_metric: string; p_org_id: string }
        Returns: undefined
      }
      check_pipeline_unique_default: {
        Args: { org_id_param: string }
        Returns: Json
      }
      check_rate_limit: {
        Args: {
          p_endpoint: string
          p_limit: number
          p_org_id: string
          p_window_seconds?: number
        }
        Returns: {
          allowed: boolean
          remaining: number
          reset_at: string
        }[]
      }
      claim_boost_leads: {
        Args: { p_batch?: number; p_boost_id: string }
        Returns: {
          attempts: number
          boost_id: string
          contact_id: string
          created_at: string | null
          error_message: string | null
          id: string
          next_retry_at: string | null
          processed_at: string | null
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "boost_leads_crmecoup"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_export_job: {
        Args: never
        Returns: {
          id: string
          org_id: string
          requested_by: string
        }[]
      }
      claim_next_campaign_message: {
        Args: { p_campaign_id: string }
        Returns: {
          body: string
          body_tsv: unknown
          campaign_id: string | null
          contact_id: string | null
          conversation_id: string
          created_at: string
          deleted_at: string | null
          direction: string
          edit_history: Json
          edited_at: string | null
          error_json: Json | null
          id: string
          is_forwarded: boolean
          link_preview: Json | null
          media_download_attempts: number
          media_download_failed: boolean
          media_download_next_retry_at: string | null
          media_type: string | null
          media_url: string | null
          message_type: string
          metadata_json: Json | null
          org_id: string
          private: boolean
          provider_message_id: string | null
          provider_pricing: Json | null
          reactions: Json
          reply_to_id: string | null
          reply_to_message_id: string | null
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "messages_crmecoup"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      clean_expired_contact_cache: { Args: never; Returns: undefined }
      cleanup_expired_memberships: { Args: never; Returns: Json }
      cleanup_impersonation_log: { Args: never; Returns: undefined }
      cleanup_old_interactions: { Args: never; Returns: number }
      cleanup_old_scheduled_messages: { Args: never; Returns: number }
      cleanup_webhook_events: { Args: never; Returns: undefined }
      clone_automation: {
        Args: { p_automation_id: string; p_new_name?: string }
        Returns: string
      }
      count_tasks_by_status: {
        Args: { p_org_id: string }
        Returns: {
          count: number
          status: string
        }[]
      }
      create_api_key: {
        Args: { p_name: string; p_org_id: string }
        Returns: {
          api_key: string
          key_prefix: string
        }[]
      }
      create_audit_partition: {
        Args: { p_month_start: string }
        Returns: undefined
      }
      create_first_super_admin: {
        Args: { admin_email: string }
        Returns: string
      }
      create_organization_full_crmecoup: {
        Args: {
          org_industry?: string
          org_name: string
          org_timezone?: string
          owner_email: string
        }
        Returns: Json
      }
      create_organization_with_owner_id: {
        Args: {
          org_industry?: string
          org_name: string
          org_timezone?: string
          p_owner_id: string
        }
        Returns: Json
      }
      current_org_matches: { Args: { org_id_param: string }; Returns: boolean }
      dispatch_due_scheduled_campaigns: { Args: never; Returns: Json }
      dispatch_org_webhooks_http: {
        Args: { p_event: string; p_org_id: string; p_payload: Json }
        Returns: undefined
      }
      drop_old_audit_partitions: { Args: never; Returns: undefined }
      evaluate_pipeline_rules: {
        Args: {
          channel_provider_param?: string
          channel_type_param?: string
          contact_attributes_param?: Json
          contact_phone_param?: string
          message_body_param?: string
          org_id_param: string
        }
        Returns: {
          assignee_id: string
          pipeline_id: string
          rule_name: string
          stage_id: string
        }[]
      }
      execute_automation_immediately: {
        Args: {
          p_automation_id: string
          p_context?: Json
          p_org_id: string
          p_trigger_data: Json
        }
        Returns: string
      }
      fail_stale_boost_leads: { Args: { p_boost_id: string }; Returns: number }
      fail_stale_campaign_messages: {
        Args: { p_campaign_id: string }
        Returns: number
      }
      find_or_create_conversation: {
        Args: { p_channel_id: string; p_contact_id: string; p_org_id: string }
        Returns: string
      }
      find_user_by_email: { Args: { p_email: string }; Returns: string }
      find_user_by_email_crmecoup: {
        Args: { target_email: string }
        Returns: {
          email: string
          full_name: string
          user_id: string
        }[]
      }
      get_active_automations_by_trigger: {
        Args: { p_org_id: string; p_trigger_type: string }
        Returns: {
          automation_id: string
          automation_name: string
          trigger_config: Json
        }[]
      }
      get_admin_mrr_timeseries: {
        Args: { p_months?: number }
        Returns: {
          churn_rate: number
          churned_count: number
          month: string
          mrr_cents: number
          new_count: number
          reseller_count: number
        }[]
      }
      get_all_organization_stats: { Args: never; Returns: Json[] }
      get_attendance_metrics: {
        Args: { p_days?: number; p_org_id: string }
        Returns: {
          attendants_active: number | null
          attendants_offline: number | null
          avg_time_to_pickup_seconds: number | null
          conversations_with_handoff: number | null
          handoff_rate: number | null
          metric_date: string | null
          org_id: string | null
          return_to_ai_count: number | null
          return_to_ai_rate: number | null
          top_handover_reasons: Json | null
          total_conversations: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "v_attendance_metrics"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_attendant_workload: {
        Args: { p_org_id: string }
        Returns: {
          attendant_channels: string[] | null
          avg_response_time_today_seconds: number | null
          conversations_today: number | null
          current_load: number | null
          is_available: boolean | null
          last_assigned_at: string | null
          max_concurrent_chats: number | null
          membership_id: string | null
          org_id: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "v_attendant_workload"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_automation_daily_stats: {
        Args: { p_automation_id: string; p_days?: number }
        Returns: {
          completed: number
          day: string
          failed: number
          total: number
        }[]
      }
      get_automation_full_data: {
        Args: { p_automation_id: string }
        Returns: Json
      }
      get_campaign_contacts: {
        Args: { campaign_id_param: string }
        Returns: {
          contact_data: Json
          contact_id: string
        }[]
      }
      get_campaign_recipients: {
        Args: {
          p_campaign_id: string
          p_cursor_created_at?: string
          p_cursor_id?: string
          p_limit?: number
          p_status?: string
        }
        Returns: {
          contact_id: string
          contact_name: string
          contact_phone: string
          created_at: string
          error_text: string
          message_id: string
          provider_message_id: string
          status: string
        }[]
      }
      get_conversation_counts: {
        Args: never
        Returns: {
          assigned: number
          closed: number
          my_assigned: number
          open: number
          snoozed: number
          total: number
          unassigned: number
          unread: number
          waiting: number
        }[]
      }
      get_conversation_last_messages: {
        Args: { p_conversation_ids: string[] }
        Returns: {
          body: string
          conversation_id: string
          created_at: string
          direction: string
          id: string
        }[]
      }
      get_current_org_id: { Args: never; Returns: string }
      get_messages_ready_to_send: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          contact_id: string
          conversation_id: string
          id: string
          media_url: string
          org_id: string
          scheduled_for: string
        }[]
      }
      get_org_usage: {
        Args: { p_org_id: string }
        Returns: {
          api_calls_24h: number | null
          campaigns_30d: number | null
          contacts_total: number | null
          deals_active: number | null
          msgs_ai_30d: number | null
          msgs_in_30d: number | null
          msgs_out_30d: number | null
          org_created_at: string | null
          org_id: string | null
          org_name: string | null
          refreshed_at: string | null
          storage_bytes: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "v_org_usage_crmecoup"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_organization_stats: { Args: { p_org_id: string }; Returns: Json }
      get_overdue_tasks: {
        Args: { p_org_id: string }
        Returns: {
          assigned_to: string
          contact_id: string
          days_overdue: number
          due_date: string
          id: string
          title: string
        }[]
      }
      get_pending_handover_conversations: {
        Args: { p_org_id: string }
        Returns: {
          contact_id: string
          contact_name: string
          contact_phone: string
          conversation_id: string
          handed_over_at: string
          handover_reason: string
          last_message_at: string
          last_message_body: string
          minutes_waiting: number
        }[]
      }
      get_recent_executions: {
        Args: { p_limit?: number; p_org_id: string }
        Returns: {
          automation_id: string
          automation_name: string
          completed_at: string
          duration_seconds: number
          error_message: string
          execution_id: string
          started_at: string
          status: string
          trigger_data: Json
          trigger_type: string
        }[]
      }
      get_sla_metrics: {
        Args: {
          p_assignee_id?: string
          p_channel_id?: string
          p_org_id: string
          p_since: string
          p_until: string
        }
        Returns: {
          avg_first_response_minutes: number
          avg_resolution_minutes: number
          conversations_breached_now: number
          conversations_waiting_now: number
          median_first_response_minutes: number
          p90_first_response_minutes: number
          sla_first_response_met_pct: number
          sla_resolution_met_pct: number
          total_conversations: number
        }[]
      }
      get_unread_counts: {
        Args: { p_conversation_ids: string[] }
        Returns: {
          conversation_id: string
          unread_count: number
        }[]
      }
      get_user_display_name_crmecoup: {
        Args: { user_uuid: string }
        Returns: string
      }
      get_user_permissions_crmecoup: {
        Args: { org_id: string; user_id: string }
        Returns: {
          category: string
          granted_via: string
          permission_name: string
        }[]
      }
      has_role_ecoup: {
        Args: {
          _role: Database["public"]["Enums"]["app_role_ecoup"]
          _user_id: string
        }
        Returns: boolean
      }
      import_contacts_batch: { Args: { rows: Json }; Returns: Json }
      import_contacts_batch_v2: {
        Args: { p_dedup_key?: string; p_strategy?: string; rows: Json }
        Returns: Json
      }
      increment_automation_stats: {
        Args: { p_automation_id: string; p_success: boolean }
        Returns: undefined
      }
      increment_custom_tool_execution: {
        Args: { p_org_id: string; p_tool_name: string }
        Returns: undefined
      }
      increment_template_usage: {
        Args: { p_template_id: string }
        Returns: undefined
      }
      increment_tool_execution: {
        Args: { p_org_id: string; p_tool_name: string }
        Returns: undefined
      }
      invoke_wacl_refresh_tokens: { Args: never; Returns: undefined }
      invoke_wacl_retry_failed_events: { Args: never; Returns: undefined }
      invoke_wacl_templates_sync_cron: { Args: never; Returns: undefined }
      is_phone_suppressed: {
        Args: { p_org_id: string; p_phone: string }
        Returns: boolean
      }
      is_super_admin_crmecoup: {
        Args: { user_id_param: string }
        Returns: boolean
      }
      is_within_business_hours: { Args: { p_org_id: string }; Returns: boolean }
      list_agents: {
        Args: { p_org_id: string }
        Returns: {
          agent_name: string
          agent_type: string
          enabled_tools: string[]
          inherits_from: string[]
          total_tools: number
        }[]
      }
      list_conversations_page: {
        Args: {
          p_assignee?: string
          p_channel_id?: string
          p_cursor_id?: string
          p_cursor_ts?: string
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_priority?: string
          p_read?: string
          p_status?: string
          p_tag_ids?: string[]
          p_waiting?: boolean
        }
        Returns: {
          assignee_id: string
          channel_id: string
          channel_provider: string
          channel_type: string
          contact_avatar_url: string
          contact_email: string
          contact_id: string
          contact_name: string
          contact_phone: string
          created_at: string
          first_attendant_message_at: string
          first_reply_at: string
          handed_over_at: string
          handed_over_by: string
          handover_reason: string
          id: string
          is_ai_enabled: boolean
          is_read: boolean
          last_attendant_message_at: string
          last_inbound_message_at: string
          last_message_at: string
          last_message_from: string
          outside_hours_replied_at: string
          priority: string
          snoozed_until: string
          status: string
          temporarily_ai_due_to_no_attendant: boolean
          unread_count: number
          updated_at: string
          waiting_since: string
        }[]
      }
      list_super_admins_crmecoup: {
        Args: never
        Returns: {
          created_at: string
          created_by: string
          email: string
          full_name: string
          id: string
          is_active: boolean
          last_login_at: string
          notes: string
          permissions: Json
          user_id: string
        }[]
      }
      log_admin_action: {
        Args: {
          action_param: string
          metadata_param?: Json
          new_value_param?: Json
          old_value_param?: Json
          p_target_org_id?: string
          resource_id_param: string
          resource_type_param: string
        }
        Returns: string
      }
      mark_conversation_read: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      mark_message_as_failed: {
        Args: { p_error_message: string; p_scheduled_message_id: string }
        Returns: undefined
      }
      mark_message_as_sent: {
        Args: { p_message_id: string; p_scheduled_message_id: string }
        Returns: undefined
      }
      merge_contacts: {
        Args: { p_keep_id: string; p_org_id: string; p_remove_id: string }
        Returns: Json
      }
      normalize_phone_e164: {
        Args: { p_default_ddi?: string; p_raw: string }
        Returns: string
      }
      org_feature_enabled: {
        Args: { p_key: string; p_org_id: string }
        Returns: boolean
      }
      process_graceful_cancellations: { Args: never; Returns: undefined }
      process_message_template: {
        Args: { contact_data: Json; template: string }
        Returns: string
      }
      publish_automation_draft: {
        Args: { p_automation_id: string }
        Returns: number
      }
      purge_ai_tools_change_log_cron: { Args: never; Returns: undefined }
      purge_assignment_log_old: { Args: never; Returns: Json }
      reassign_stale_conversations: { Args: never; Returns: Json }
      recalculate_reseller_subscriptions: {
        Args: { p_window_days?: number }
        Returns: undefined
      }
      recalculate_storage_bytes: { Args: never; Returns: undefined }
      record_automation_contact_run: {
        Args: {
          p_automation_id: string
          p_contact_id: string
          p_org_id: string
        }
        Returns: undefined
      }
      recount_boost_progress: {
        Args: { p_boost_id: string }
        Returns: undefined
      }
      replace_template_variables: {
        Args: { p_template_content: string; p_variables: Json }
        Returns: string
      }
      reprocess_real_messages_automation: {
        Args: { p_limit?: number; p_org_id: string }
        Returns: Json
      }
      request_handover_to_human: {
        Args: { p_conversation_id: string; p_reason?: string }
        Returns: {
          conversation_id: string
          message: string
          success: boolean
        }[]
      }
      resolve_agent_config: {
        Args: { p_agent_name: string; p_org_id: string }
        Returns: {
          agent_id: string
          agent_name: string
          all_tools: string[]
          display_name: string
          inherited_from_agents: string[]
          max_tokens: number
          model: string
          system_prompt: string
          temperature: number
        }[]
      }
      resolve_agent_tools: {
        Args: {
          p_agent_name: string
          p_enabled_tools?: string[]
          p_org_id: string
        }
        Returns: {
          is_custom: boolean
          source_agent: string
          tool_category: string
          tool_description: string
          tool_name: string
          tool_parameters_schema: Json
        }[]
      }
      resolve_api_key: {
        Args: { p_key_hash: string }
        Returns: {
          org_id: string
          scopes: string[]
        }[]
      }
      resume_ai_conversation: {
        Args: { p_conversation_id: string; p_user_id: string }
        Returns: {
          message: string
          success: boolean
        }[]
      }
      resume_paused_executions: { Args: never; Returns: Json }
      retry_failed_boost_leads: {
        Args: { p_boost_id: string; p_max_attempts?: number }
        Returns: number
      }
      retry_failed_campaign_messages: {
        Args: { p_campaign_id: string; p_max_attempts?: number }
        Returns: number
      }
      retry_stuck_executions: { Args: never; Returns: Json }
      return_to_ai: { Args: { p_conversation_id: string }; Returns: boolean }
      revert_automation_version: {
        Args: { p_automation_id: string; p_version: number }
        Returns: undefined
      }
      role_permission_manageable_crmecoup: {
        Args: { p_role_id: string; p_uid: string }
        Returns: boolean
      }
      role_permission_visible_crmecoup: {
        Args: { p_role_id: string; p_uid: string }
        Returns: boolean
      }
      schedule_automation_cron: {
        Args: { p_automation_id: string; p_cron: string }
        Returns: number
      }
      search_contacts: {
        Args: {
          p_created_after?: string
          p_created_before?: string
          p_limit?: number
          p_offset?: number
          p_org_id: string
          p_search?: string
          p_source?: string
          p_tag_ids?: string[]
        }
        Returns: Json
      }
      search_conversations: {
        Args: {
          p_channel_id?: string
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_offset?: number
          p_query: string
        }
        Returns: {
          body: string
          channel_id: string
          contact_id: string
          contact_name: string
          conversation_id: string
          created_at: string
          direction: string
          message_id: string
          rank: number
          snippet: string
        }[]
      }
      search_knowledge_base: {
        Args: {
          filter_embedding_model?: string
          filter_org_id?: string
          match_count?: number
          match_threshold?: number
          query_embedding: string
        }
        Returns: {
          content: string
          id: string
          metadata_json: Json
          similarity: number
          title: string
        }[]
      }
      set_current_org_id: { Args: { org_id_param: string }; Returns: undefined }
      setup_initial_crm_data: { Args: { org_id: string }; Returns: undefined }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      start_automation_draft: {
        Args: { p_automation_id: string }
        Returns: undefined
      }
      suspend_overdue_resellers: { Args: never; Returns: undefined }
      test_new_message_trigger: {
        Args: {
          p_contact_id: string
          p_conversation_id: string
          p_message_body?: string
          p_org_id: string
        }
        Returns: Json
      }
      trigger_automation: {
        Args: {
          p_context?: Json
          p_org_id: string
          p_trigger_data: Json
          p_trigger_type: string
        }
        Returns: {
          automation_id: string
          execution_id: string
        }[]
      }
      trigger_automation_webhook: {
        Args: { p_payload: Json; p_webhook_id: string }
        Returns: Json
      }
      trigger_scheduled_messages: { Args: never; Returns: undefined }
      try_advisory_lock_message: { Args: { p_key: string }; Returns: boolean }
      try_complete_campaign: {
        Args: { p_campaign_id: string }
        Returns: boolean
      }
      unschedule_automation_cron: {
        Args: { p_automation_id: string }
        Returns: undefined
      }
      unsnooze_due_conversations: { Args: never; Returns: Json }
      update_automation_execution_stats: {
        Args: { p_automation_id: string; p_success: boolean }
        Returns: undefined
      }
      update_campaign_stats: {
        Args: {
          campaign_id_param: string
          increment?: number
          stat_type: string
        }
        Returns: undefined
      }
      user_has_org_access_crmecoup: {
        Args: { org_id: string; user_id: string }
        Returns: boolean
      }
      user_has_org_role_crmecoup: {
        Args: { allowed_roles: string[]; org_id_param: string }
        Returns: boolean
      }
      user_has_permission_crmecoup: {
        Args: { org_id: string; permission_name: string; user_id: string }
        Returns: boolean
      }
      user_is_reseller_parent_of: {
        Args: { p_child_org_id: string }
        Returns: boolean
      }
      v_admin_reseller_mrr_monthly_refresh: { Args: never; Returns: undefined }
    }
    Enums: {
      app_role_ecoup: "admin" | "funcionario"
      service_type_ecoup: "monthly" | "unique"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role_ecoup: ["admin", "funcionario"],
      service_type_ecoup: ["monthly", "unique"],
    },
  },
} as const
