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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_brain: {
        Row: {
          content: string
          id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content?: string
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: string
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      admin_credentials: {
        Row: {
          account_id: string | null
          base_url: string | null
          created_at: string
          created_by: string | null
          id: string
          key_encrypted: string
          kind: string
          label: string
          notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          base_url?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          key_encrypted: string
          kind?: string
          label: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          account_id?: string | null
          base_url?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          key_encrypted?: string
          kind?: string
          label?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      agent_inbox: {
        Row: {
          attachments: NonNullable<Json>
          content: string
          created_at: string
          id: string
          job_id: string | null
          mode: string
          position: number
          project_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          content: string
          created_at?: string
          id?: string
          job_id?: string | null
          mode?: string
          position?: number
          project_id: string
          status?: string
          user_id: string
        }
        Update: {
          attachments?: NonNullable<Json>
          content?: string
          created_at?: string
          id?: string
          job_id?: string | null
          mode?: string
          position?: number
          project_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_inbox_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_intel_settings: {
        Row: {
          capture_content: boolean
          langfuse_enabled: boolean
          max_duration_minutes: number | null
          max_project_usd: number | null
          max_provider_usd: number | null
          max_repair_rounds: number | null
          max_task_usd: number | null
          morph_enabled: boolean
          morph_model: string
          no_progress_pause_minutes: number
          serena_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          capture_content?: boolean
          langfuse_enabled?: boolean
          max_duration_minutes?: number | null
          max_project_usd?: number | null
          max_provider_usd?: number | null
          max_repair_rounds?: number | null
          max_task_usd?: number | null
          morph_enabled?: boolean
          morph_model?: string
          no_progress_pause_minutes?: number
          serena_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          capture_content?: boolean
          langfuse_enabled?: boolean
          max_duration_minutes?: number | null
          max_project_usd?: number | null
          max_provider_usd?: number | null
          max_repair_rounds?: number | null
          max_task_usd?: number | null
          morph_enabled?: boolean
          morph_model?: string
          no_progress_pause_minutes?: number
          serena_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_limits: {
        Row: {
          engine: string
          max_working: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          engine: string
          max_working: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          engine?: string
          max_working?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_questions: {
        Row: {
          answer: string | null
          answered_at: string | null
          created_at: string
          header: string
          id: string
          job_id: string | null
          multi: boolean
          options: NonNullable<Json>
          project_id: string
          question: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          created_at?: string
          header: string
          id?: string
          job_id?: string | null
          multi?: boolean
          options?: NonNullable<Json>
          project_id: string
          question: string
          status?: string
          user_id: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          created_at?: string
          header?: string
          id?: string
          job_id?: string | null
          multi?: boolean
          options?: NonNullable<Json>
          project_id?: string
          question?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_questions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_queue: {
        Row: {
          agent_id: string | null
          attempt: number
          created_at: string
          engine: string
          id: string
          project_id: string
          prompt: string
          request_key: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          attempt?: number
          created_at?: string
          engine: string
          id?: string
          project_id: string
          prompt: string
          request_key: string
          status?: string
          user_id: string
        }
        Update: {
          agent_id?: string | null
          attempt?: number
          created_at?: string
          engine?: string
          id?: string
          project_id?: string
          prompt?: string
          request_key?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_queue_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_telemetry_events: {
        Row: {
          cost_source: string | null
          cost_usd: number | null
          created_at: string
          duration_ms: number | null
          error: string | null
          id: string
          input_tokens: number | null
          kind: string
          model: string | null
          output_tokens: number | null
          project_id: string | null
          provider: string | null
          status: string
          tool: string | null
          trace_id: string | null
          user_id: string
          workflow: string | null
        }
        ComputedFields: never
        Insert: {
          cost_source?: string | null
          cost_usd?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          kind: string
          model?: string | null
          output_tokens?: number | null
          project_id?: string | null
          provider?: string | null
          status?: string
          tool?: string | null
          trace_id?: string | null
          user_id: string
          workflow?: string | null
        }
        Update: {
          cost_source?: string | null
          cost_usd?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          kind?: string
          model?: string | null
          output_tokens?: number | null
          project_id?: string | null
          provider?: string | null
          status?: string
          tool?: string | null
          trace_id?: string | null
          user_id?: string
          workflow?: string | null
        }
        Relationships: []
      }
      ai_gateway_settings: {
        Row: {
          enabled: boolean
          id: string
          updated_at: string
          updated_by: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: string
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Update: {
          enabled?: boolean
          id?: string
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Relationships: []
      }
      ai_model_settings: {
        Row: {
          auto_fallback: boolean
          id: string
          model: string
          provider: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_fallback?: boolean
          id?: string
          model?: string
          provider?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_fallback?: boolean
          id?: string
          model?: string
          provider?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_model_status: {
        Row: {
          last_error: string | null
          last_status: string | null
          last_used_at: string | null
          limit_requests: number | null
          limit_tokens: number | null
          model: string
          provider: string
          remaining_requests: number | null
          remaining_tokens: number | null
          requests_used: number
          reset_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          last_error?: string | null
          last_status?: string | null
          last_used_at?: string | null
          limit_requests?: number | null
          limit_tokens?: number | null
          model: string
          provider: string
          remaining_requests?: number | null
          remaining_tokens?: number | null
          requests_used?: number
          reset_at?: string | null
          updated_at?: string
        }
        Update: {
          last_error?: string | null
          last_status?: string | null
          last_used_at?: string | null
          limit_requests?: number | null
          limit_tokens?: number | null
          model?: string
          provider?: string
          remaining_requests?: number | null
          remaining_tokens?: number | null
          requests_used?: number
          reset_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      ai_pool_settings: {
        Row: {
          cloudflare_pool_enabled: boolean
          coding_model: string
          id: string
          run_cap: number
          run_cap_enabled: boolean
          updated_at: string
          updated_by: string | null
          vision_model: string | null
          vision_provider: string | null
        }
        ComputedFields: never
        Insert: {
          cloudflare_pool_enabled?: boolean
          coding_model?: string
          id?: string
          run_cap?: number
          run_cap_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          vision_model?: string | null
          vision_provider?: string | null
        }
        Update: {
          cloudflare_pool_enabled?: boolean
          coding_model?: string
          id?: string
          run_cap?: number
          run_cap_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          vision_model?: string | null
          vision_provider?: string | null
        }
        Relationships: []
      }
      assistant_chats: {
        Row: {
          chosen_model_id: string | null
          created_at: string
          id: string
          initialized_at: string | null
          live_text: string | null
          model: string | null
          ollama_key_id: string | null
          project_id: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chosen_model_id?: string | null
          created_at?: string
          id?: string
          initialized_at?: string | null
          live_text?: string | null
          model?: string | null
          ollama_key_id?: string | null
          project_id?: string | null
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          chosen_model_id?: string | null
          created_at?: string
          id?: string
          initialized_at?: string | null
          live_text?: string | null
          model?: string | null
          ollama_key_id?: string | null
          project_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_chats_chosen_model_id_fkey"
            columns: ["chosen_model_id"]
            isOneToOne: false
            referencedRelation: "chat_chosen_models"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_chats_ollama_key_id_fkey"
            columns: ["ollama_key_id"]
            isOneToOne: false
            referencedRelation: "ollama_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_chats_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_edit_requests: {
        Row: {
          chat_id: string
          chat_job_id: string | null
          created_at: string
          id: string
          images: NonNullable<Json>
          kind: string
          project_id: string | null
          prompt: string
          report: Json | null
          request_key: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          chat_job_id?: string | null
          created_at?: string
          id?: string
          images?: NonNullable<Json>
          kind?: string
          project_id?: string | null
          prompt: string
          report?: Json | null
          request_key?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          chat_id?: string
          chat_job_id?: string | null
          created_at?: string
          id?: string
          images?: NonNullable<Json>
          kind?: string
          project_id?: string | null
          prompt?: string
          report?: Json | null
          request_key?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_edit_requests_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "assistant_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_edit_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_messages: {
        Row: {
          chat_id: string
          content: string
          created_at: string
          id: string
          parts: NonNullable<Json>
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          content?: string
          created_at?: string
          id?: string
          parts?: NonNullable<Json>
          role: string
          user_id: string
        }
        Update: {
          chat_id?: string
          content?: string
          created_at?: string
          id?: string
          parts?: NonNullable<Json>
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "assistant_chats"
            referencedColumns: ["id"]
          },
        ]
      }
      browser_checks: {
        Row: {
          capture_status: string
          created_at: string
          duration_ms: number | null
          error_short: string | null
          findings: NonNullable<Json>
          id: string
          inspection_status: string
          job_id: string | null
          ok: boolean
          project_id: string
          screenshots: NonNullable<Json>
          source_fingerprint: string | null
          target: string
          trace_id: string | null
          user_id: string
          visual_model: string | null
          visual_phase: string
          visual_report: string | null
          visual_status: string
        }
        ComputedFields: never
        Insert: {
          capture_status?: string
          created_at?: string
          duration_ms?: number | null
          error_short?: string | null
          findings?: NonNullable<Json>
          id?: string
          inspection_status?: string
          job_id?: string | null
          ok?: boolean
          project_id: string
          screenshots?: NonNullable<Json>
          source_fingerprint?: string | null
          target: string
          trace_id?: string | null
          user_id: string
          visual_model?: string | null
          visual_phase?: string
          visual_report?: string | null
          visual_status?: string
        }
        Update: {
          capture_status?: string
          created_at?: string
          duration_ms?: number | null
          error_short?: string | null
          findings?: NonNullable<Json>
          id?: string
          inspection_status?: string
          job_id?: string | null
          ok?: boolean
          project_id?: string
          screenshots?: NonNullable<Json>
          source_fingerprint?: string | null
          target?: string
          trace_id?: string | null
          user_id?: string
          visual_model?: string | null
          visual_phase?: string
          visual_report?: string | null
          visual_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "browser_checks_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "chat_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      build_agents: {
        Row: {
          claimed_at: string | null
          created_at: string
          current_project_id: string | null
          current_request_key: string | null
          engine: string
          id: string
          label: string | null
          last_used_at: string | null
          model: string
          paused_reason: string | null
          provider_id: string | null
          slot: number
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          created_at?: string
          current_project_id?: string | null
          current_request_key?: string | null
          engine: string
          id?: string
          label?: string | null
          last_used_at?: string | null
          model: string
          paused_reason?: string | null
          provider_id?: string | null
          slot: number
          state?: string
          user_id: string
        }
        Update: {
          claimed_at?: string | null
          created_at?: string
          current_project_id?: string | null
          current_request_key?: string | null
          engine?: string
          id?: string
          label?: string | null
          last_used_at?: string | null
          model?: string
          paused_reason?: string | null
          provider_id?: string | null
          slot?: number
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_chosen_models: {
        Row: {
          created_at: string
          id: string
          key_label: string
          key_ref: string
          last_status: string
          model: string
          provider: string
          tested_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_label?: string
          key_ref: string
          last_status?: string
          model: string
          provider: string
          tested_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          key_label?: string
          key_ref?: string
          last_status?: string
          model?: string
          provider?: string
          tested_at?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_drafts: {
        Row: {
          attachments: NonNullable<Json>
          content: string
          from_device: string
          project_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          content?: string
          from_device?: string
          project_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attachments?: NonNullable<Json>
          content?: string
          from_device?: string
          project_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_drafts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_jobs: {
        Row: {
          agent_id: string | null
          assistant_reply: string | null
          auto_resumes: number
          build_engine: string | null
          completed_at: string | null
          cost_usd: number
          created_at: string
          engine_model: string | null
          engine_provider: string | null
          error: string | null
          files_changed: number
          handoff: Json | null
          id: string
          live_text: string | null
          outcome: string | null
          paused_at_key: number | null
          pool_ledger: Json | null
          pool_run: boolean
          progress: string | null
          project_id: string
          prompt: string
          request_key: string
          resume_payload: Json | null
          resumed_at: string | null
          rounds: number
          status: string
          steps_done: number
          stop_requested: boolean
          tokens_in: number
          tokens_out: number
          trace_id: string | null
          updated_at: string
          user_id: string
          visual_check_count: number
          visual_reader_model: string | null
          visual_reader_provider: string | null
          visual_required: boolean | null
          work_paused_at: string | null
          work_paused_ms: number
          work_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          assistant_reply?: string | null
          auto_resumes?: number
          build_engine?: string | null
          completed_at?: string | null
          cost_usd?: number
          created_at?: string
          engine_model?: string | null
          engine_provider?: string | null
          error?: string | null
          files_changed?: number
          handoff?: Json | null
          id?: string
          live_text?: string | null
          outcome?: string | null
          paused_at_key?: number | null
          pool_ledger?: Json | null
          pool_run?: boolean
          progress?: string | null
          project_id: string
          prompt?: string
          request_key: string
          resume_payload?: Json | null
          resumed_at?: string | null
          rounds?: number
          status?: string
          steps_done?: number
          stop_requested?: boolean
          tokens_in?: number
          tokens_out?: number
          trace_id?: string | null
          updated_at?: string
          user_id: string
          visual_check_count?: number
          visual_reader_model?: string | null
          visual_reader_provider?: string | null
          visual_required?: boolean | null
          work_paused_at?: string | null
          work_paused_ms?: number
          work_started_at?: string | null
        }
        Update: {
          agent_id?: string | null
          assistant_reply?: string | null
          auto_resumes?: number
          build_engine?: string | null
          completed_at?: string | null
          cost_usd?: number
          created_at?: string
          engine_model?: string | null
          engine_provider?: string | null
          error?: string | null
          files_changed?: number
          handoff?: Json | null
          id?: string
          live_text?: string | null
          outcome?: string | null
          paused_at_key?: number | null
          pool_ledger?: Json | null
          pool_run?: boolean
          progress?: string | null
          project_id?: string
          prompt?: string
          request_key?: string
          resume_payload?: Json | null
          resumed_at?: string | null
          rounds?: number
          status?: string
          steps_done?: number
          stop_requested?: boolean
          tokens_in?: number
          tokens_out?: number
          trace_id?: string | null
          updated_at?: string
          user_id?: string
          visual_check_count?: number
          visual_reader_model?: string | null
          visual_reader_provider?: string | null
          visual_required?: boolean | null
          work_paused_at?: string | null
          work_paused_ms?: number
          work_started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_jobs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          project_id: string
          role: string
          suggestions: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          project_id: string
          role: string
          suggestions?: Json | null
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          project_id?: string
          role?: string
          suggestions?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_traces: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          duration_ms: number | null
          id: string
          message: string | null
          phase: string
          project_id: string
          seq: number
          status: string
          trace_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          duration_ms?: number | null
          id?: string
          message?: string | null
          phase: string
          project_id: string
          seq?: number
          status?: string
          trace_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          duration_ms?: number | null
          id?: string
          message?: string | null
          phase?: string
          project_id?: string
          seq?: number
          status?: string
          trace_id?: string
          user_id?: string
        }
        Relationships: []
      }
      cloudflare_neuron_usage: {
        Row: {
          day: string
          exhausted: boolean
          neurons_used: number
          provider_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          exhausted?: boolean
          neurons_used?: number
          provider_id: string
          updated_at?: string
        }
        Update: {
          day?: string
          exhausted?: boolean
          neurons_used?: number
          provider_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      credit_ledger: {
        Row: {
          created_at: string
          delta: number
          id: string
          reason: string
          ref: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          id?: string
          reason: string
          ref?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          delta?: number
          id?: string
          reason?: string
          ref?: string | null
          user_id?: string
        }
        Relationships: []
      }
      custom_ai_providers: {
        Row: {
          base_url: string
          created_at: string
          created_by: string | null
          id: string
          imported_models: NonNullable<Json>
          key_encrypted: string
          label: string
          meta_license_agreed_at: string | null
          pool_position: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_url: string
          created_at?: string
          created_by?: string | null
          id: string
          imported_models?: NonNullable<Json>
          key_encrypted: string
          label: string
          meta_license_agreed_at?: string | null
          pool_position?: number | null
          updated_at?: string
        }
        Update: {
          base_url?: string
          created_at?: string
          created_by?: string | null
          id?: string
          imported_models?: NonNullable<Json>
          key_encrypted?: string
          label?: string
          meta_license_agreed_at?: string | null
          pool_position?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      files: {
        Row: {
          content: string
          created_at: string
          id: string
          kind: string
          path: string
          project_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          kind?: string
          path: string
          project_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          kind?: string
          path?: string
          project_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "files_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      github_oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          state?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      github_tokens: {
        Row: {
          access_token: string
          created_at: string
          github_login: string | null
          scope: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          created_at?: string
          github_login?: string | null
          scope?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string
          created_at?: string
          github_login?: string | null
          scope?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      job_resume_config: {
        Row: {
          id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          token?: string
        }
        Update: {
          id?: string
          token?: string
        }
        Relationships: []
      }
      model_call_log: {
        Row: {
          base_url: string | null
          chat_id: string | null
          created_at: string
          error_short: string | null
          first_token_ms: number | null
          id: string
          key_index: number | null
          model: string
          project_id: string | null
          provider: string
          section: string
          started_at: string
          status: string
          total_ms: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          base_url?: string | null
          chat_id?: string | null
          created_at?: string
          error_short?: string | null
          first_token_ms?: number | null
          id?: string
          key_index?: number | null
          model: string
          project_id?: string | null
          provider: string
          section?: string
          started_at?: string
          status?: string
          total_ms?: number | null
          user_id: string
        }
        Update: {
          base_url?: string | null
          chat_id?: string | null
          created_at?: string
          error_short?: string | null
          first_token_ms?: number | null
          id?: string
          key_index?: number | null
          model?: string
          project_id?: string | null
          provider?: string
          section?: string
          started_at?: string
          status?: string
          total_ms?: number | null
          user_id?: string
        }
        Relationships: []
      }
      model_catalog_seen: {
        Row: {
          dismissed: boolean
          first_seen_at: string
          model_id: string
        }
        ComputedFields: never
        Insert: {
          dismissed?: boolean
          first_seen_at?: string
          model_id: string
        }
        Update: {
          dismissed?: boolean
          first_seen_at?: string
          model_id?: string
        }
        Relationships: []
      }
      neuron_call_ledger: {
        Row: {
          action: string
          chat_id: string | null
          created_at: string
          id: string
          input_tokens: number | null
          key_number: number | null
          model: string
          neurons: number
          output_tokens: number | null
          project_id: string | null
          provider_id: string
          request_key: string | null
          section: string
          source: string
          status: string
          step: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action?: string
          chat_id?: string | null
          created_at?: string
          id?: string
          input_tokens?: number | null
          key_number?: number | null
          model: string
          neurons?: number
          output_tokens?: number | null
          project_id?: string | null
          provider_id: string
          request_key?: string | null
          section: string
          source?: string
          status?: string
          step?: number
          user_id?: string | null
        }
        Update: {
          action?: string
          chat_id?: string | null
          created_at?: string
          id?: string
          input_tokens?: number | null
          key_number?: number | null
          model?: string
          neurons?: number
          output_tokens?: number | null
          project_id?: string | null
          provider_id?: string
          request_key?: string | null
          section?: string
          source?: string
          status?: string
          step?: number
          user_id?: string | null
        }
        Relationships: []
      }
      ollama_keys: {
        Row: {
          activated_at: string | null
          active: boolean
          active_model: string | null
          base_url: string
          created_at: string
          id: string
          key_encrypted: string
          label: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          active?: boolean
          active_model?: string | null
          base_url?: string
          created_at?: string
          id?: string
          key_encrypted: string
          label: string
          user_id: string
        }
        Update: {
          activated_at?: string | null
          active?: boolean
          active_model?: string | null
          base_url?: string
          created_at?: string
          id?: string
          key_encrypted?: string
          label?: string
          user_id?: string
        }
        Relationships: []
      }
      plans: {
        Row: {
          active: boolean
          created_at: string
          id: string
          monthly_credits: number
          name: string
          price_cents: number
          slug: string
          stripe_price_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          monthly_credits?: number
          name: string
          price_cents?: number
          slug: string
          stripe_price_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          monthly_credits?: number
          name?: string
          price_cents?: number
          slug?: string
          stripe_price_id?: string | null
        }
        Relationships: []
      }
      platform_integration_keys: {
        Row: {
          field: string
          service: string
          updated_at: string
          updated_by: string | null
          value_encrypted: string
        }
        ComputedFields: never
        Insert: {
          field: string
          service: string
          updated_at?: string
          updated_by?: string | null
          value_encrypted: string
        }
        Update: {
          field?: string
          service?: string
          updated_at?: string
          updated_by?: string | null
          value_encrypted?: string
        }
        Relationships: []
      }
      platform_supabase_connection: {
        Row: {
          anon_key_encrypted: string
          created_at: string
          id: string
          label: string | null
          project_url: string
          service_key_encrypted: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          anon_key_encrypted: string
          created_at?: string
          id?: string
          label?: string | null
          project_url: string
          service_key_encrypted?: string | null
          updated_at?: string
        }
        Update: {
          anon_key_encrypted?: string
          created_at?: string
          id?: string
          label?: string | null
          project_url?: string
          service_key_encrypted?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      preview_tokens: {
        Row: {
          created_at: string
          expires_at: string
          html: string
          project_id: string
          token_hash: string
          user_id: string
          uses: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          html: string
          project_id: string
          token_hash: string
          user_id: string
          uses?: number
        }
        Update: {
          created_at?: string
          expires_at?: string
          html?: string
          project_id?: string
          token_hash?: string
          user_id?: string
          uses?: number
        }
        Relationships: []
      }
      project_ai_settings: {
        Row: {
          brain_credential_id: string | null
          cloudflare_enabled: boolean
          day_requests: number
          last_checked_at: string | null
          last_error: string | null
          last_reply: string | null
          model: string | null
          project_id: string
          source: string
          status: string
          token_hash: string | null
          updated_at: string
          usage_day: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brain_credential_id?: string | null
          cloudflare_enabled?: boolean
          day_requests?: number
          last_checked_at?: string | null
          last_error?: string | null
          last_reply?: string | null
          model?: string | null
          project_id: string
          source?: string
          status?: string
          token_hash?: string | null
          updated_at?: string
          usage_day?: string | null
          user_id: string
        }
        Update: {
          brain_credential_id?: string | null
          cloudflare_enabled?: boolean
          day_requests?: number
          last_checked_at?: string | null
          last_error?: string | null
          last_reply?: string | null
          model?: string | null
          project_id?: string
          source?: string
          status?: string
          token_hash?: string | null
          updated_at?: string
          usage_day?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_ai_settings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_assets: {
        Row: {
          content_type: string | null
          created_at: string
          handle: string
          id: string
          project_id: string
          size: number | null
          storage_path: string
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content_type?: string | null
          created_at?: string
          handle: string
          id?: string
          project_id: string
          size?: number | null
          storage_path: string
          url: string
          user_id: string
        }
        Update: {
          content_type?: string | null
          created_at?: string
          handle?: string
          id?: string
          project_id?: string
          size?: number | null
          storage_path?: string
          url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_assets_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_brain_notes: {
        Row: {
          content: string
          project_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          project_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          project_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_brain_notes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_brain_zips: {
        Row: {
          byte_size: number
          created_at: string
          id: string
          manifest: NonNullable<Json>
          name: string
          project_id: string
          storage_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          byte_size: number
          created_at?: string
          id?: string
          manifest?: NonNullable<Json>
          name: string
          project_id: string
          storage_path: string
          user_id: string
        }
        Update: {
          byte_size?: number
          created_at?: string
          id?: string
          manifest?: NonNullable<Json>
          name?: string
          project_id?: string
          storage_path?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_brain_zips_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_domains: {
        Row: {
          consecutive_failures: number
          created_at: string
          dns_records: NonNullable<Json>
          first_failure_at: string | null
          hostname: string
          id: string
          is_primary: boolean
          last_check_at: string | null
          last_check_error: string | null
          project_id: string
          ssl_status: string | null
          status: string
          updated_at: string
          user_id: string
          verification_token: string
          verified: boolean
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          created_at?: string
          dns_records?: NonNullable<Json>
          first_failure_at?: string | null
          hostname: string
          id?: string
          is_primary?: boolean
          last_check_at?: string | null
          last_check_error?: string | null
          project_id: string
          ssl_status?: string | null
          status?: string
          updated_at?: string
          user_id: string
          verification_token?: string
          verified?: boolean
          verified_at?: string | null
        }
        Update: {
          consecutive_failures?: number
          created_at?: string
          dns_records?: NonNullable<Json>
          first_failure_at?: string | null
          hostname?: string
          id?: string
          is_primary?: boolean
          last_check_at?: string | null
          last_check_error?: string | null
          project_id?: string
          ssl_status?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          verification_token?: string
          verified?: boolean
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_domains_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_drafts: {
        Row: {
          device_id: string
          project_id: string
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_id?: string
          project_id: string
          text?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          device_id?: string
          project_id?: string
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_drafts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_github_links: {
        Row: {
          created_at: string
          default_branch: string
          id: string
          last_pushed_at: string | null
          last_pushed_branch: string | null
          last_pushed_message: string | null
          last_pushed_sha: string | null
          owner: string
          project_id: string
          repo: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_branch?: string
          id?: string
          last_pushed_at?: string | null
          last_pushed_branch?: string | null
          last_pushed_message?: string | null
          last_pushed_sha?: string | null
          owner: string
          project_id: string
          repo: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          default_branch?: string
          id?: string
          last_pushed_at?: string | null
          last_pushed_branch?: string | null
          last_pushed_message?: string | null
          last_pushed_sha?: string | null
          owner?: string
          project_id?: string
          repo?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_github_links_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_secrets: {
        Row: {
          created_at: string
          description: string | null
          expose_to_client: boolean
          id: string
          key: string
          project_id: string
          tested_at: string | null
          updated_at: string
          user_id: string
          value_encrypted: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          expose_to_client?: boolean
          id?: string
          key: string
          project_id: string
          tested_at?: string | null
          updated_at?: string
          user_id: string
          value_encrypted: string
        }
        Update: {
          created_at?: string
          description?: string | null
          expose_to_client?: boolean
          id?: string
          key?: string
          project_id?: string
          tested_at?: string | null
          updated_at?: string
          user_id?: string
          value_encrypted?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_secrets_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_snapshots: {
        Row: {
          created_at: string
          files: NonNullable<Json>
          id: string
          label: string
          project_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          files: NonNullable<Json>
          id?: string
          label?: string
          project_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          files?: NonNullable<Json>
          id?: string
          label?: string
          project_id?: string
          user_id?: string
        }
        Relationships: []
      }
      project_tasks: {
        Row: {
          created_at: string
          id: string
          project_id: string
          reason: string | null
          source_message: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          project_id: string
          reason?: string | null
          source_message?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          project_id?: string
          reason?: string | null
          source_message?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_transfers: {
        Row: {
          accepted_at: string | null
          accepted_by_user_id: string | null
          created_at: string
          expires_at: string
          from_user_id: string
          id: string
          project_id: string
          status: string
          to_email: string
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by_user_id?: string | null
          created_at?: string
          expires_at?: string
          from_user_id: string
          id?: string
          project_id: string
          status?: string
          to_email: string
          token?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by_user_id?: string | null
          created_at?: string
          expires_at?: string
          from_user_id?: string
          id?: string
          project_id?: string
          status?: string
          to_email?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_transfers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_visual_briefs: {
        Row: {
          brief: string
          created_at: string
          id: string
          project_id: string
          source_name: string | null
          user_id: string
          vision_model: string
          vision_provider: string
        }
        ComputedFields: never
        Insert: {
          brief: string
          created_at?: string
          id?: string
          project_id: string
          source_name?: string | null
          user_id: string
          vision_model: string
          vision_provider: string
        }
        Update: {
          brief?: string
          created_at?: string
          id?: string
          project_id?: string
          source_name?: string | null
          user_id?: string
          vision_model?: string
          vision_provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_visual_briefs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          agent_progress: Json | null
          backend_setup: string
          cloudflare_pages_project: string | null
          cloudflare_pages_url: string | null
          created_at: string
          description: string | null
          id: string
          key_intake: string | null
          key_intake_keys: string[] | null
          lovable_project_id: string | null
          name: string
          needs_first_plan: boolean
          published: boolean
          remix_of_project_id: string | null
          slug: string | null
          template_id: string | null
          updated_at: string
          user_id: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_progress?: Json | null
          backend_setup?: string
          cloudflare_pages_project?: string | null
          cloudflare_pages_url?: string | null
          created_at?: string
          description?: string | null
          id?: string
          key_intake?: string | null
          key_intake_keys?: string[] | null
          lovable_project_id?: string | null
          name: string
          needs_first_plan?: boolean
          published?: boolean
          remix_of_project_id?: string | null
          slug?: string | null
          template_id?: string | null
          updated_at?: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          agent_progress?: Json | null
          backend_setup?: string
          cloudflare_pages_project?: string | null
          cloudflare_pages_url?: string | null
          created_at?: string
          description?: string | null
          id?: string
          key_intake?: string | null
          key_intake_keys?: string[] | null
          lovable_project_id?: string | null
          name?: string
          needs_first_plan?: boolean
          published?: boolean
          remix_of_project_id?: string | null
          slug?: string | null
          template_id?: string | null
          updated_at?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_remix_of_project_id_fkey"
            columns: ["remix_of_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reclone_sessions: {
        Row: {
          expires_at: string
          sandbox_host: string
          sandbox_id: string
          sandbox_token: string | null
          task_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          sandbox_host: string
          sandbox_id: string
          sandbox_token?: string | null
          task_id: string
        }
        Update: {
          expires_at?: string
          sandbox_host?: string
          sandbox_id?: string
          sandbox_token?: string | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reclone_sessions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: true
            referencedRelation: "reclone_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      reclone_tasks: {
        Row: {
          brief: string | null
          created_at: string
          error: string | null
          hint: string | null
          id: string
          login_fields: NonNullable<Json>
          login_host: string | null
          manifest: NonNullable<Json>
          project_id: string
          site_url: string
          status: string
          steps: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brief?: string | null
          created_at?: string
          error?: string | null
          hint?: string | null
          id?: string
          login_fields?: NonNullable<Json>
          login_host?: string | null
          manifest?: NonNullable<Json>
          project_id: string
          site_url: string
          status?: string
          steps?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          brief?: string | null
          created_at?: string
          error?: string | null
          hint?: string | null
          id?: string
          login_fields?: NonNullable<Json>
          login_host?: string | null
          manifest?: NonNullable<Json>
          project_id?: string
          site_url?: string
          status?: string
          steps?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reclone_tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      runtime_mcp_connections: {
        Row: {
          encrypted_auth: string
          id: string
          oauth_expires_at: string | null
          oauth_state: string | null
          origin: string
          provider: string
          state: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          encrypted_auth: string
          id?: string
          oauth_expires_at?: string | null
          oauth_state?: string | null
          origin: string
          provider: string
          state?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          encrypted_auth?: string
          id?: string
          oauth_expires_at?: string | null
          oauth_state?: string | null
          origin?: string
          provider?: string
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      scrolltide_drafts: {
        Row: {
          brief: string
          created_at: string
          id: string
          project_id: string
          request_key: string | null
          requirements: string
          source: string
          state: string
          template_id: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brief: string
          created_at?: string
          id?: string
          project_id: string
          request_key?: string | null
          requirements?: string
          source: string
          state?: string
          template_id: string
          title: string
          user_id: string
        }
        Update: {
          brief?: string
          created_at?: string
          id?: string
          project_id?: string
          request_key?: string | null
          requirements?: string
          source?: string
          state?: string
          template_id?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scrolltide_drafts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      share_links: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          label: string | null
          project_id: string
          revoked: boolean
          token: string
          user_id: string
          view_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          label?: string | null
          project_id: string
          revoked?: boolean
          token: string
          user_id: string
          view_count?: number
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          label?: string | null
          project_id?: string
          revoked?: boolean
          token?: string
          user_id?: string
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "share_links_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      site_ai_key_state: {
        Row: {
          cooldown_until: string | null
          day: string
          provider_id: string
        }
        ComputedFields: never
        Insert: {
          cooldown_until?: string | null
          day: string
          provider_id: string
        }
        Update: {
          cooldown_until?: string | null
          day?: string
          provider_id?: string
        }
        Relationships: []
      }
      site_ai_requests: {
        Row: {
          attempt_serial: number
          created_at: string
          deadline: string
          error: string | null
          id: string
          key_attempt: number
          key_position: number
          lease_until: string | null
          lease_version: number
          messages: NonNullable<Json>
          model: string
          next_attempt_at: string
          project_id: string
          provider_id: string | null
          reply: string
          request_key: string
          reserved: number
          status: string
          updated_at: string
          usage_day: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_serial?: number
          created_at?: string
          deadline?: string
          error?: string | null
          id?: string
          key_attempt?: number
          key_position?: number
          lease_until?: string | null
          lease_version?: number
          messages: NonNullable<Json>
          model: string
          next_attempt_at?: string
          project_id: string
          provider_id?: string | null
          reply?: string
          request_key: string
          reserved?: number
          status?: string
          updated_at?: string
          usage_day?: string
          user_id: string
        }
        Update: {
          attempt_serial?: number
          created_at?: string
          deadline?: string
          error?: string | null
          id?: string
          key_attempt?: number
          key_position?: number
          lease_until?: string | null
          lease_version?: number
          messages?: NonNullable<Json>
          model?: string
          next_attempt_at?: string
          project_id?: string
          provider_id?: string | null
          reply?: string
          request_key?: string
          reserved?: number
          status?: string
          updated_at?: string
          usage_day?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_ai_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      site_data: {
        Row: {
          collection: string
          created_at: string
          data: NonNullable<Json>
          id: string
          is_public: boolean
          owner_site_user_id: string | null
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collection: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          is_public?: boolean
          owner_site_user_id?: string | null
          project_id: string
          updated_at?: string
        }
        Update: {
          collection?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          is_public?: boolean
          owner_site_user_id?: string | null
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_data_owner_site_user_id_fkey"
            columns: ["owner_site_user_id"]
            isOneToOne: false
            referencedRelation: "site_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_data_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      site_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          project_id: string
          site_user_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          project_id: string
          site_user_id: string
          token_hash: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          project_id?: string
          site_user_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_sessions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_sessions_site_user_id_fkey"
            columns: ["site_user_id"]
            isOneToOne: false
            referencedRelation: "site_users"
            referencedColumns: ["id"]
          },
        ]
      }
      site_users: {
        Row: {
          created_at: string
          display_name: string | null
          email: string
          id: string
          metadata: NonNullable<Json>
          password_hash: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          email: string
          id?: string
          metadata?: NonNullable<Json>
          password_hash: string
          project_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string
          id?: string
          metadata?: NonNullable<Json>
          password_hash?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_users_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          created_at: string
          current_period_end: string | null
          id: string
          plan_id: string | null
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan_id?: string | null
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan_id?: string | null
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      templates: {
        Row: {
          author_user_id: string | null
          category: string | null
          created_at: string
          description: string | null
          featured: boolean
          files: NonNullable<Json>
          id: string
          name: string
          slug: string
          thumbnail_url: string | null
        }
        ComputedFields: never
        Insert: {
          author_user_id?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          featured?: boolean
          files?: NonNullable<Json>
          id?: string
          name: string
          slug: string
          thumbnail_url?: string | null
        }
        Update: {
          author_user_id?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          featured?: boolean
          files?: NonNullable<Json>
          id?: string
          name?: string
          slug?: string
          thumbnail_url?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          build_efforts: NonNullable<Json>
          theme: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          build_efforts?: NonNullable<Json>
          theme?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          build_efforts?: NonNullable<Json>
          theme?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      workspace_ai_settings: {
        Row: {
          build_engine: string
          chat_engine: string
          id: string
          image_model: string | null
          image_provider: string | null
          text_model: string | null
          text_provider: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          build_engine?: string
          chat_engine?: string
          id?: string
          image_model?: string | null
          image_provider?: string | null
          text_model?: string | null
          text_provider?: string | null
          updated_at?: string
        }
        Update: {
          build_engine?: string
          chat_engine?: string
          id?: string
          image_model?: string | null
          image_provider?: string | null
          text_model?: string | null
          text_provider?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      workspace_members: {
        Row: {
          created_at: string
          role: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_user_id: string
          personal: boolean
          slug: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_user_id: string
          personal?: boolean
          slug: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_user_id?: string
          personal?: boolean
          slug?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_job_usage: {
        Args: { _cost: number; _in: number; _job: string; _out: number }
        Returns: undefined
      }
      admit_site_ai: {
        Args: {
          _key: string
          _messages: Json
          _model: string
          _project: string
          _user: string
        }
        Returns: string
      }
      arm_job_resume: { Args: Record<PropertyKey, never>; Returns: undefined }
      claim_build_agent: {
        Args: {
          _engine: string
          _project: string
          _request_key: string
          _user: string
        }
        Returns: {
          claimed_at: string | null
          created_at: string
          current_project_id: string | null
          current_request_key: string | null
          engine: string
          id: string
          label: string | null
          last_used_at: string | null
          model: string
          paused_reason: string | null
          provider_id: string | null
          slot: number
          state: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "build_agents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_scrolltide_draft: {
        Args: { p_id: string; p_key: string; p_project: string; p_user: string }
        Returns: {
          brief: string
          created_at: string
          id: string
          project_id: string
          request_key: string | null
          requirements: string
          source: string
          state: string
          template_id: string
          title: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "scrolltide_drafts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_scrolltide_oauth: {
        Args: { p_state: string }
        Returns: {
          encrypted_auth: string
          id: string
          oauth_expires_at: string | null
          oauth_state: string | null
          origin: string
          provider: string
          state: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "runtime_mcp_connections"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_site_ai: {
        Args: { _id: string }
        Returns: {
          attempt_serial: number
          created_at: string
          deadline: string
          error: string | null
          id: string
          key_attempt: number
          key_position: number
          lease_until: string | null
          lease_version: number
          messages: NonNullable<Json>
          model: string
          next_attempt_at: string
          project_id: string
          provider_id: string | null
          reply: string
          request_key: string
          reserved: number
          status: string
          updated_at: string
          usage_day: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "site_ai_requests"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      disarm_job_resume_if_idle: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      disarm_site_ai_recovery: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_agent_queue: { Args: { _user: string }; Returns: number }
      dispatch_saved_build: { Args: { _job: string }; Returns: number }
      dispatch_site_ai: { Args: { _id: string }; Returns: number }
      get_credit_balance: { Args: { _user: string }; Returns: number }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_workspace_member: {
        Args: { _user: string; _ws: string }
        Returns: boolean
      }
      reserve_site_ai: {
        Args: {
          _cost: number
          _id: string
          _observed: number
          _position: number
          _provider: string
          _version: number
        }
        Returns: boolean
      }
      settle_site_ai: {
        Args: {
          _delay: number
          _error: string
          _id: string
          _neurons: number
          _outcome: string
          _version: number
        }
        Returns: boolean
      }
      start_approved_workspace_job: { Args: { _edit: string }; Returns: number }
      start_build_job: {
        Args: {
          _project: string
          _prompt: string
          _request_key: string
          _user: string
        }
        Returns: number
      }
      workspace_session_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      workspace_signup_email_allowed: {
        Args: { candidate_email: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user"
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
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
