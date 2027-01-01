export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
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
  public: {
    Tables: {
      account_deletion_requests: {
        Row: {
          account_id: string;
          cancelled_at: string | null;
          created_at: string;
          id: string;
          requested_at: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          cancelled_at?: string | null;
          created_at?: string;
          id?: string;
          requested_at?: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          account_id?: string;
          cancelled_at?: string | null;
          created_at?: string;
          id?: string;
          requested_at?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      app_settings: {
        Row: {
          created_at: string;
          int_value: number | null;
          is_public: boolean;
          key: string;
          text_value: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          int_value?: number | null;
          is_public?: boolean;
          key: string;
          text_value?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          int_value?: number | null;
          is_public?: boolean;
          key?: string;
          text_value?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      appointments: {
        Row: {
          attention_at: string | null;
          booked_by: string;
          buffer_minutes: number;
          cancel_code: string | null;
          cancelled_side: string | null;
          clinic_id: string | null;
          created_at: string;
          doctor_id: string;
          ends_at: string;
          fee_id: string;
          fee_paise: number;
          id: string;
          link_id: string | null;
          mode: string;
          patient_name: string;
          patient_phone: string | null;
          patient_profile_id: string;
          payment_mode: string;
          reference: string;
          starts_at: string;
          status: string;
          status_changed_at: string | null;
          status_changed_by: string | null;
          consultation_chat_allowed: boolean | null;
        };
        ComputedFields: "consultation_chat_allowed";
        Insert: {
          attention_at?: string | null;
          booked_by: string;
          buffer_minutes?: number;
          cancel_code?: string | null;
          cancelled_side?: string | null;
          clinic_id?: string | null;
          created_at?: string;
          doctor_id: string;
          ends_at: string;
          fee_id: string;
          fee_paise: number;
          id?: string;
          link_id?: string | null;
          mode?: string;
          patient_name: string;
          patient_phone?: string | null;
          patient_profile_id: string;
          payment_mode?: string;
          reference: string;
          starts_at: string;
          status?: string;
          status_changed_at?: string | null;
          status_changed_by?: string | null;
        };
        Update: {
          attention_at?: string | null;
          booked_by?: string;
          buffer_minutes?: number;
          cancel_code?: string | null;
          cancelled_side?: string | null;
          clinic_id?: string | null;
          created_at?: string;
          doctor_id?: string;
          ends_at?: string;
          fee_id?: string;
          fee_paise?: number;
          id?: string;
          link_id?: string | null;
          mode?: string;
          patient_name?: string;
          patient_phone?: string | null;
          patient_profile_id?: string;
          payment_mode?: string;
          reference?: string;
          starts_at?: string;
          status?: string;
          status_changed_at?: string | null;
          status_changed_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "appointments_clinic_id_fkey";
            columns: ["clinic_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appointments_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appointments_fee_id_fkey";
            columns: ["fee_id"];
            isOneToOne: false;
            referencedRelation: "doctor_fees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appointments_link_id_fkey";
            columns: ["link_id"];
            isOneToOne: false;
            referencedRelation: "clinic_doctor_links";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appointments_patient_profile_id_fkey";
            columns: ["patient_profile_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          id: string;
          metadata: NonNullable<Json>;
          subject_id: string | null;
          subject_type: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          subject_id?: string | null;
          subject_type?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          subject_id?: string | null;
          subject_type?: string | null;
        };
        Relationships: [];
      };
      clinic_change_requests: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          id: string;
          kind: string;
          partner_id: string;
          proposed: NonNullable<Json>;
          requested_at: string;
          requested_by: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          id?: string;
          kind: string;
          partner_id: string;
          proposed: NonNullable<Json>;
          requested_at?: string;
          requested_by: string;
          status?: string;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          id?: string;
          kind?: string;
          partner_id?: string;
          proposed?: NonNullable<Json>;
          requested_at?: string;
          requested_by?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_change_requests_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      clinic_doctor_links: {
        Row: {
          clinic_id: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          doctor_id: string;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          ended_side: string | null;
          id: string;
          requested_at: string;
          requested_by: string;
          requested_side: string;
          responded_at: string | null;
          responded_by: string | null;
          state: string;
        };
        ComputedFields: never;
        Insert: {
          clinic_id: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          doctor_id: string;
          end_reason?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          ended_side?: string | null;
          id?: string;
          requested_at?: string;
          requested_by: string;
          requested_side: string;
          responded_at?: string | null;
          responded_by?: string | null;
          state?: string;
        };
        Update: {
          clinic_id?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          doctor_id?: string;
          end_reason?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          ended_side?: string | null;
          id?: string;
          requested_at?: string;
          requested_by?: string;
          requested_side?: string;
          responded_at?: string | null;
          responded_by?: string | null;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_doctor_links_clinic_id_fkey";
            columns: ["clinic_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clinic_doctor_links_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "clinic_doctor_links_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      clinic_link_switches: {
        Row: {
          changed_at: string;
          changed_by: string;
          link_id: string;
          visits_off: boolean;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by: string;
          link_id: string;
          visits_off: boolean;
        };
        Update: {
          changed_at?: string;
          changed_by?: string;
          link_id?: string;
          visits_off?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_link_switches_link_id_fkey";
            columns: ["link_id"];
            isOneToOne: true;
            referencedRelation: "clinic_doctor_links";
            referencedColumns: ["id"];
          },
        ];
      };
      clinic_owner_transfers: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          expires_at: string;
          from_user_id: string;
          id: string;
          old_owner_stays: boolean;
          partner_id: string;
          proposed_at: string;
          proposed_by: string;
          reason: string;
          status: string;
          to_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          expires_at: string;
          from_user_id: string;
          id?: string;
          old_owner_stays: boolean;
          partner_id: string;
          proposed_at?: string;
          proposed_by: string;
          reason: string;
          status?: string;
          to_user_id: string;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          expires_at?: string;
          from_user_id?: string;
          id?: string;
          old_owner_stays?: boolean;
          partner_id?: string;
          proposed_at?: string;
          proposed_by?: string;
          reason?: string;
          status?: string;
          to_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_owner_transfers_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clinic_owner_transfers_proposed_by_fkey";
            columns: ["proposed_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      clinic_photos: {
        Row: {
          bytes_deleted_at: string | null;
          confirm_version: number;
          confirmed_at: string;
          created_at: string;
          created_by: string;
          file_id: string;
          hidden_at: string | null;
          hidden_by: string | null;
          hidden_reason: string | null;
          id: string;
          partner_id: string;
          position: number;
          purge_claimed_until: string | null;
          purge_requested_at: string | null;
          removed_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          updated_at: string;
          clinic_photo_visible: boolean | null;
        };
        ComputedFields: "clinic_photo_visible";
        Insert: {
          bytes_deleted_at?: string | null;
          confirm_version?: number;
          confirmed_at: string;
          created_at?: string;
          created_by: string;
          file_id: string;
          hidden_at?: string | null;
          hidden_by?: string | null;
          hidden_reason?: string | null;
          id?: string;
          partner_id: string;
          position: number;
          purge_claimed_until?: string | null;
          purge_requested_at?: string | null;
          removed_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          updated_at?: string;
        };
        Update: {
          bytes_deleted_at?: string | null;
          confirm_version?: number;
          confirmed_at?: string;
          created_at?: string;
          created_by?: string;
          file_id?: string;
          hidden_at?: string | null;
          hidden_by?: string | null;
          hidden_reason?: string | null;
          id?: string;
          partner_id?: string;
          position?: number;
          purge_claimed_until?: string | null;
          purge_requested_at?: string | null;
          removed_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_photos_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: true;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clinic_photos_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      clinic_profiles: {
        Row: {
          accepts_offers: boolean;
          accessibility: string[];
          appointment_instructions: string | null;
          custom_accessibility: string[];
          custom_facilities: string[];
          description: string | null;
          display_name: string | null;
          email: string | null;
          facilities: string[];
          licence_authority: string | null;
          licence_expires_on: string | null;
          licence_number: string | null;
          licence_verified_at: string | null;
          licence_verified_by: string | null;
          logo_file_id: string | null;
          main_phone: string | null;
          partner_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accepts_offers?: boolean;
          accessibility?: string[];
          appointment_instructions?: string | null;
          custom_accessibility?: string[];
          custom_facilities?: string[];
          description?: string | null;
          display_name?: string | null;
          email?: string | null;
          facilities?: string[];
          licence_authority?: string | null;
          licence_expires_on?: string | null;
          licence_number?: string | null;
          licence_verified_at?: string | null;
          licence_verified_by?: string | null;
          logo_file_id?: string | null;
          main_phone?: string | null;
          partner_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          accepts_offers?: boolean;
          accessibility?: string[];
          appointment_instructions?: string | null;
          custom_accessibility?: string[];
          custom_facilities?: string[];
          description?: string | null;
          display_name?: string | null;
          email?: string | null;
          facilities?: string[];
          licence_authority?: string | null;
          licence_expires_on?: string | null;
          licence_number?: string | null;
          licence_verified_at?: string | null;
          licence_verified_by?: string | null;
          logo_file_id?: string | null;
          main_phone?: string | null;
          partner_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_profiles_licence_verified_by_fkey";
            columns: ["licence_verified_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "clinic_profiles_logo_file_id_fkey";
            columns: ["logo_file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clinic_profiles_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: true;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      clinic_tag_removals: {
        Row: {
          created_at: string;
          id: string;
          partner_id: string;
          reason: string;
          removed_by: string;
          tag: string;
          tag_group: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          partner_id: string;
          reason: string;
          removed_by: string;
          tag: string;
          tag_group: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          partner_id?: string;
          reason?: string;
          removed_by?: string;
          tag?: string;
          tag_group?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clinic_tag_removals_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      conditions: {
        Row: {
          active: boolean;
          created_at: string;
          name_en: string;
          name_hi: string;
          slug: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          name_en: string;
          name_hi: string;
          slug: string;
          sort_order: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          name_en?: string;
          name_hi?: string;
          slug?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      consents: {
        Row: {
          consent_type: Database["public"]["Enums"]["consent_type"];
          created_at: string;
          document_version: string;
          granted: boolean;
          id: string;
          source: Database["public"]["Enums"]["consent_source"];
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          consent_type: Database["public"]["Enums"]["consent_type"];
          created_at?: string;
          document_version: string;
          granted: boolean;
          id?: string;
          source: Database["public"]["Enums"]["consent_source"];
          user_id?: string | null;
        };
        Update: {
          consent_type?: Database["public"]["Enums"]["consent_type"];
          created_at?: string;
          document_version?: string;
          granted?: boolean;
          id?: string;
          source?: Database["public"]["Enums"]["consent_source"];
          user_id?: string | null;
        };
        Relationships: [];
      };
      consultation_events: {
        Row: {
          actor_role: string;
          camera_on: boolean | null;
          connection_ref: string | null;
          consultation_id: string;
          id: number;
          mic_on: boolean | null;
          occurred_at: string;
          provider_event_id: string | null;
          received_at: string;
          source: string;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          actor_role: string;
          camera_on?: boolean | null;
          connection_ref?: string | null;
          consultation_id: string;
          id?: never;
          mic_on?: boolean | null;
          occurred_at: string;
          provider_event_id?: string | null;
          received_at?: string;
          source: string;
          type: string;
        };
        Update: {
          actor_role?: string;
          camera_on?: boolean | null;
          connection_ref?: string | null;
          consultation_id?: string;
          id?: never;
          mic_on?: boolean | null;
          occurred_at?: string;
          provider_event_id?: string | null;
          received_at?: string;
          source?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "consultation_events_consultation_id_fkey";
            columns: ["consultation_id"];
            isOneToOne: false;
            referencedRelation: "consultations";
            referencedColumns: ["id"];
          },
        ];
      };
      consultation_messages: {
        Row: {
          body: string;
          client_id: string;
          consultation_id: string;
          sender_role: string;
          sent_at: string;
          seq: number;
          consultation_message_json: Json | null;
        };
        ComputedFields: "consultation_message_json";
        Insert: {
          body: string;
          client_id: string;
          consultation_id: string;
          sender_role: string;
          sent_at?: string;
          seq: number;
        };
        Update: {
          body?: string;
          client_id?: string;
          consultation_id?: string;
          sender_role?: string;
          sent_at?: string;
          seq?: number;
        };
        Relationships: [
          {
            foreignKeyName: "consultation_messages_consultation_id_fkey";
            columns: ["consultation_id"];
            isOneToOne: false;
            referencedRelation: "consultations";
            referencedColumns: ["id"];
          },
        ];
      };
      consultations: {
        Row: {
          admitted_at: string | null;
          appointment_id: string;
          audio_seconds: number | null;
          connected_seconds: number | null;
          created_at: string;
          doctor_identity: string;
          ended_at: string | null;
          id: string;
          needs_review: boolean;
          patient_identity: string;
          patient_seen_at: string | null;
          patient_waiting_at: string | null;
          result: string | null;
          review_reasons: string[];
          room_closed_at: string | null;
          room_name: string;
          started_at: string | null;
          status: string;
          updated_at: string;
          video_seconds: number | null;
        };
        ComputedFields: never;
        Insert: {
          admitted_at?: string | null;
          appointment_id: string;
          audio_seconds?: number | null;
          connected_seconds?: number | null;
          created_at?: string;
          doctor_identity?: string;
          ended_at?: string | null;
          id?: string;
          needs_review?: boolean;
          patient_identity?: string;
          patient_seen_at?: string | null;
          patient_waiting_at?: string | null;
          result?: string | null;
          review_reasons?: string[];
          room_closed_at?: string | null;
          room_name?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          video_seconds?: number | null;
        };
        Update: {
          admitted_at?: string | null;
          appointment_id?: string;
          audio_seconds?: number | null;
          connected_seconds?: number | null;
          created_at?: string;
          doctor_identity?: string;
          ended_at?: string | null;
          id?: string;
          needs_review?: boolean;
          patient_identity?: string;
          patient_seen_at?: string | null;
          patient_waiting_at?: string | null;
          result?: string | null;
          review_reasons?: string[];
          room_closed_at?: string | null;
          room_name?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          video_seconds?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "consultations_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: true;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_change_requests: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          file_id: string | null;
          id: string;
          kind: string;
          partner_id: string;
          previous: NonNullable<Json>;
          proposed: NonNullable<Json>;
          requested_at: string;
          requested_by: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          file_id?: string | null;
          id?: string;
          kind: string;
          partner_id: string;
          previous: NonNullable<Json>;
          proposed: NonNullable<Json>;
          requested_at?: string;
          requested_by: string;
          status?: string;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          file_id?: string | null;
          id?: string;
          kind?: string;
          partner_id?: string;
          previous?: NonNullable<Json>;
          proposed?: NonNullable<Json>;
          requested_at?: string;
          requested_by?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_change_requests_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_change_requests_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_conditions: {
        Row: {
          condition_slug: string;
          created_at: string;
          partner_id: string;
          position: number;
        };
        ComputedFields: never;
        Insert: {
          condition_slug: string;
          created_at?: string;
          partner_id: string;
          position: number;
        };
        Update: {
          condition_slug?: string;
          created_at?: string;
          partner_id?: string;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_conditions_condition_slug_fkey";
            columns: ["condition_slug"];
            isOneToOne: false;
            referencedRelation: "conditions";
            referencedColumns: ["slug"];
          },
          {
            foreignKeyName: "doctor_conditions_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_education: {
        Row: {
          created_at: string;
          degree: string;
          end_year: number;
          id: string;
          institution: string;
          partner_id: string;
          position: number;
          request_id: string;
          start_year: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          degree: string;
          end_year: number;
          id?: string;
          institution: string;
          partner_id: string;
          position: number;
          request_id: string;
          start_year?: number | null;
        };
        Update: {
          created_at?: string;
          degree?: string;
          end_year?: number;
          id?: string;
          institution?: string;
          partner_id?: string;
          position?: number;
          request_id?: string;
          start_year?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_education_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_education_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "doctor_change_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_experience: {
        Row: {
          created_at: string;
          end_year: number | null;
          id: string;
          partner_id: string;
          place: string;
          position: number;
          role: string;
          start_year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          end_year?: number | null;
          id?: string;
          partner_id: string;
          place: string;
          position: number;
          role: string;
          start_year: number;
        };
        Update: {
          created_at?: string;
          end_year?: number | null;
          id?: string;
          partner_id?: string;
          place?: string;
          position?: number;
          role?: string;
          start_year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_experience_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_fees: {
        Row: {
          amount_paise: number;
          doctor_id: string;
          id: string;
          link_id: string | null;
          set_at: string;
          set_by: string;
        };
        ComputedFields: never;
        Insert: {
          amount_paise: number;
          doctor_id: string;
          id?: string;
          link_id?: string | null;
          set_at?: string;
          set_by: string;
        };
        Update: {
          amount_paise?: number;
          doctor_id?: string;
          id?: string;
          link_id?: string | null;
          set_at?: string;
          set_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_fees_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_fees_link_id_fkey";
            columns: ["link_id"];
            isOneToOne: false;
            referencedRelation: "clinic_doctor_links";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_leave: {
        Row: {
          created_at: string;
          created_by: string;
          doctor_id: string;
          ends_on: string;
          id: string;
          removed_at: string | null;
          removed_by: string | null;
          starts_on: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          doctor_id: string;
          ends_on: string;
          id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          starts_on: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          doctor_id?: string;
          ends_on?: string;
          id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          starts_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_leave_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_photo_purges: {
        Row: {
          bytes_deleted_at: string | null;
          claimed_until: string | null;
          created_at: string;
          file_id: string;
        };
        ComputedFields: never;
        Insert: {
          bytes_deleted_at?: string | null;
          claimed_until?: string | null;
          created_at?: string;
          file_id: string;
        };
        Update: {
          bytes_deleted_at?: string | null;
          claimed_until?: string | null;
          created_at?: string;
          file_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_photo_purges_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: true;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_profiles: {
        Row: {
          agreement_file_id: string | null;
          agreement_uploaded_at: string | null;
          biography: string | null;
          booking_enabled: boolean;
          booking_set_at: string | null;
          booking_set_by: string | null;
          languages: string[] | null;
          partner_id: string;
          photo_file_id: string | null;
          photo_removed_at: string | null;
          photo_removed_reason: string | null;
          registration_year: number | null;
          updated_at: string;
          updated_by: string | null;
          years_experience: number | null;
        };
        ComputedFields: never;
        Insert: {
          agreement_file_id?: string | null;
          agreement_uploaded_at?: string | null;
          biography?: string | null;
          booking_enabled?: boolean;
          booking_set_at?: string | null;
          booking_set_by?: string | null;
          languages?: string[] | null;
          partner_id: string;
          photo_file_id?: string | null;
          photo_removed_at?: string | null;
          photo_removed_reason?: string | null;
          registration_year?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          years_experience?: number | null;
        };
        Update: {
          agreement_file_id?: string | null;
          agreement_uploaded_at?: string | null;
          biography?: string | null;
          booking_enabled?: boolean;
          booking_set_at?: string | null;
          booking_set_by?: string | null;
          languages?: string[] | null;
          partner_id?: string;
          photo_file_id?: string | null;
          photo_removed_at?: string | null;
          photo_removed_reason?: string | null;
          registration_year?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          years_experience?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_profiles_agreement_file_id_fkey";
            columns: ["agreement_file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_profiles_booking_set_by_fkey";
            columns: ["booking_set_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "doctor_profiles_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: true;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_profiles_photo_file_id_fkey";
            columns: ["photo_file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_reviews: {
        Row: {
          account_id: string;
          appointment_id: string;
          body: string | null;
          decided_at: string | null;
          decided_by: string | null;
          doctor_id: string;
          id: string;
          reject_reason: string | null;
          rejections: number;
          report_code: string | null;
          report_state: string | null;
          reported_at: string | null;
          shown_name: string | null;
          status: string;
          submitted_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          appointment_id: string;
          body?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          doctor_id: string;
          id?: string;
          reject_reason?: string | null;
          rejections?: number;
          report_code?: string | null;
          report_state?: string | null;
          reported_at?: string | null;
          shown_name?: string | null;
          status?: string;
          submitted_at?: string;
          version?: number;
        };
        Update: {
          account_id?: string;
          appointment_id?: string;
          body?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          doctor_id?: string;
          id?: string;
          reject_reason?: string | null;
          rejections?: number;
          report_code?: string | null;
          report_state?: string | null;
          reported_at?: string | null;
          shown_name?: string | null;
          status?: string;
          submitted_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_reviews_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: true;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_reviews_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_schedule_versions: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          decline_reason: string | null;
          doctor_id: string;
          effective_from: string;
          id: string;
          link_id: string | null;
          proposed_at: string;
          proposed_by: string;
          proposed_side: string;
          slot_minutes: number;
          state: string;
          week: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          decline_reason?: string | null;
          doctor_id: string;
          effective_from: string;
          id?: string;
          link_id?: string | null;
          proposed_at?: string;
          proposed_by: string;
          proposed_side: string;
          slot_minutes: number;
          state: string;
          week: NonNullable<Json>;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          decline_reason?: string | null;
          doctor_id?: string;
          effective_from?: string;
          id?: string;
          link_id?: string | null;
          proposed_at?: string;
          proposed_by?: string;
          proposed_side?: string;
          slot_minutes?: number;
          state?: string;
          week?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_schedule_versions_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_schedule_versions_link_id_fkey";
            columns: ["link_id"];
            isOneToOne: false;
            referencedRelation: "clinic_doctor_links";
            referencedColumns: ["id"];
          },
        ];
      };
      doctor_verifications: {
        Row: {
          agreement_file_id: string | null;
          agreement_signed_on: string;
          agreement_version: string;
          checks: NonNullable<Json>;
          id: string;
          partner_id: string;
          revoke_reason: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          valid_until: string;
          verified_at: string;
          verified_by: string;
        };
        ComputedFields: never;
        Insert: {
          agreement_file_id?: string | null;
          agreement_signed_on: string;
          agreement_version: string;
          checks: NonNullable<Json>;
          id?: string;
          partner_id: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          valid_until: string;
          verified_at?: string;
          verified_by: string;
        };
        Update: {
          agreement_file_id?: string | null;
          agreement_signed_on?: string;
          agreement_version?: string;
          checks?: NonNullable<Json>;
          id?: string;
          partner_id?: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          valid_until?: string;
          verified_at?: string;
          verified_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "doctor_verifications_agreement_file_id_fkey";
            columns: ["agreement_file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_verifications_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "doctor_verifications_revoked_by_fkey";
            columns: ["revoked_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "doctor_verifications_verified_by_fkey";
            columns: ["verified_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      legal_versions: {
        Row: {
          consent_type: Database["public"]["Enums"]["consent_type"];
          created_at: string;
          updated_at: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          consent_type: Database["public"]["Enums"]["consent_type"];
          created_at?: string;
          updated_at?: string;
          version: string;
        };
        Update: {
          consent_type?: Database["public"]["Enums"]["consent_type"];
          created_at?: string;
          updated_at?: string;
          version?: string;
        };
        Relationships: [];
      };
      offer_uses: {
        Row: {
          appointment_id: string;
          created_at: string;
          discount_paise: number;
          offer_id: string;
          used_by: string;
        };
        ComputedFields: never;
        Insert: {
          appointment_id: string;
          created_at?: string;
          discount_paise: number;
          offer_id: string;
          used_by: string;
        };
        Update: {
          appointment_id?: string;
          created_at?: string;
          discount_paise?: number;
          offer_id?: string;
          used_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "offer_uses_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: true;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offer_uses_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id"];
          },
        ];
      };
      offers: {
        Row: {
          activated_at: string | null;
          amount_paise: number | null;
          applies_to: string;
          approved_by: string | null;
          budget_paise: number;
          cities: string[];
          clinic_budget_paise: number;
          clinics: string[];
          code: string | null;
          created_at: string;
          created_by: string;
          doctors: string[];
          edited_by: string[];
          ended_at: string | null;
          ends_at: string;
          first_visit_only: boolean;
          funded_by: string;
          id: string;
          kind: string;
          line_en: string | null;
          line_hi: string | null;
          max_discount_paise: number | null;
          max_uses: number;
          max_uses_per_account: number;
          min_fee_paise: number;
          name: string;
          on_site: boolean;
          percent_bps: number | null;
          reference: string;
          reject_reason: string | null;
          specialities: string[];
          starts_at: string;
          state: string;
          submitted_by: string | null;
          title_en: string;
          title_hi: string;
          updated_at: string;
          version: number;
          offer_needs_second: boolean | null;
          offer_public_json: Json | null;
          offer_running: boolean | null;
          offer_staff_json: Json | null;
          offer_start_check: undefined | null;
        };
        ComputedFields:
          | "offer_needs_second"
          | "offer_public_json"
          | "offer_running"
          | "offer_staff_json"
          | "offer_start_check";
        Insert: {
          activated_at?: string | null;
          amount_paise?: number | null;
          applies_to?: string;
          approved_by?: string | null;
          budget_paise: number;
          cities?: string[];
          clinic_budget_paise: number;
          clinics?: string[];
          code?: string | null;
          created_at?: string;
          created_by: string;
          doctors?: string[];
          edited_by?: string[];
          ended_at?: string | null;
          ends_at: string;
          first_visit_only?: boolean;
          funded_by?: string;
          id?: string;
          kind: string;
          line_en?: string | null;
          line_hi?: string | null;
          max_discount_paise?: number | null;
          max_uses: number;
          max_uses_per_account: number;
          min_fee_paise?: number;
          name: string;
          on_site?: boolean;
          percent_bps?: number | null;
          reference: string;
          reject_reason?: string | null;
          specialities?: string[];
          starts_at: string;
          state?: string;
          submitted_by?: string | null;
          title_en: string;
          title_hi: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          activated_at?: string | null;
          amount_paise?: number | null;
          applies_to?: string;
          approved_by?: string | null;
          budget_paise?: number;
          cities?: string[];
          clinic_budget_paise?: number;
          clinics?: string[];
          code?: string | null;
          created_at?: string;
          created_by?: string;
          doctors?: string[];
          edited_by?: string[];
          ended_at?: string | null;
          ends_at?: string;
          first_visit_only?: boolean;
          funded_by?: string;
          id?: string;
          kind?: string;
          line_en?: string | null;
          line_hi?: string | null;
          max_discount_paise?: number | null;
          max_uses?: number;
          max_uses_per_account?: number;
          min_fee_paise?: number;
          name?: string;
          on_site?: boolean;
          percent_bps?: number | null;
          reference?: string;
          reject_reason?: string | null;
          specialities?: string[];
          starts_at?: string;
          state?: string;
          submitted_by?: string | null;
          title_en?: string;
          title_hi?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [];
      };
      partner_applications: {
        Row: {
          address_line1: string | null;
          address_line2: string | null;
          audit_flushed_at: string;
          audit_pending_fields: string[];
          business_email: string | null;
          business_mobile: string | null;
          business_name: string | null;
          city: string | null;
          contact_designation: string | null;
          contact_name: string | null;
          created_at: string;
          decision_reason: string | null;
          description: string | null;
          gstin: string | null;
          gstin_last4: string | null;
          id: string;
          landmark: string | null;
          location_confirmed_at: string | null;
          location_confirmed_by: string | null;
          location_lat: number | null;
          location_lng: number | null;
          owner_user_id: string;
          pan: string | null;
          pan_last4: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pincode: string | null;
          requested_capabilities: string[];
          review_round: number;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state_code: string | null;
          status: Database["public"]["Enums"]["partner_application_status"];
          submitted_at: string | null;
          type_details: NonNullable<Json>;
          updated_at: string;
          website: string | null;
        };
        ComputedFields: never;
        Insert: {
          address_line1?: string | null;
          address_line2?: string | null;
          audit_flushed_at?: string;
          audit_pending_fields?: string[];
          business_email?: string | null;
          business_mobile?: string | null;
          business_name?: string | null;
          city?: string | null;
          contact_designation?: string | null;
          contact_name?: string | null;
          created_at?: string;
          decision_reason?: string | null;
          description?: string | null;
          gstin?: string | null;
          gstin_last4?: never;
          id?: string;
          landmark?: string | null;
          location_confirmed_at?: string | null;
          location_confirmed_by?: string | null;
          location_lat?: number | null;
          location_lng?: number | null;
          owner_user_id: string;
          pan?: string | null;
          pan_last4?: never;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pincode?: string | null;
          requested_capabilities?: string[];
          review_round?: number;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          state_code?: string | null;
          status?: Database["public"]["Enums"]["partner_application_status"];
          submitted_at?: string | null;
          type_details?: NonNullable<Json>;
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          address_line1?: string | null;
          address_line2?: string | null;
          audit_flushed_at?: string;
          audit_pending_fields?: string[];
          business_email?: string | null;
          business_mobile?: string | null;
          business_name?: string | null;
          city?: string | null;
          contact_designation?: string | null;
          contact_name?: string | null;
          created_at?: string;
          decision_reason?: string | null;
          description?: string | null;
          gstin?: string | null;
          gstin_last4?: never;
          id?: string;
          landmark?: string | null;
          location_confirmed_at?: string | null;
          location_confirmed_by?: string | null;
          location_lat?: number | null;
          location_lng?: number | null;
          owner_user_id?: string;
          pan?: string | null;
          pan_last4?: never;
          partner_type?: Database["public"]["Enums"]["partner_type"];
          pincode?: string | null;
          requested_capabilities?: string[];
          review_round?: number;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          state_code?: string | null;
          status?: Database["public"]["Enums"]["partner_application_status"];
          submitted_at?: string | null;
          type_details?: NonNullable<Json>;
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "partner_applications_location_confirmed_by_fkey";
            columns: ["location_confirmed_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      partner_decisions: {
        Row: {
          actor_id: string | null;
          application_id: string;
          created_at: string;
          from_status: Database["public"]["Enums"]["partner_application_status"] | null;
          id: string;
          reason: string | null;
          review_round: number;
          to_status: Database["public"]["Enums"]["partner_application_status"];
          withdrawn: boolean;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          application_id: string;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["partner_application_status"] | null;
          id?: string;
          reason?: string | null;
          review_round: number;
          to_status: Database["public"]["Enums"]["partner_application_status"];
          withdrawn?: boolean;
        };
        Update: {
          actor_id?: string | null;
          application_id?: string;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["partner_application_status"] | null;
          id?: string;
          reason?: string | null;
          review_round?: number;
          to_status?: Database["public"]["Enums"]["partner_application_status"];
          withdrawn?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "partner_decisions_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      partner_documents: {
        Row: {
          application_id: string;
          created_at: string;
          declared_mime: string;
          declared_size: number;
          deleted_at: string | null;
          doc_type: string;
          id: string;
          owner_user_id: string;
          pending_expires_at: string;
          review_state: Database["public"]["Enums"]["partner_document_state"];
          size_bytes: number | null;
          storage_path: string;
          updated_at: string;
          uploaded_at: string | null;
          verified_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          created_at?: string;
          declared_mime: string;
          declared_size: number;
          deleted_at?: string | null;
          doc_type: string;
          id?: string;
          owner_user_id: string;
          pending_expires_at: string;
          review_state?: Database["public"]["Enums"]["partner_document_state"];
          size_bytes?: number | null;
          storage_path: string;
          updated_at?: string;
          uploaded_at?: string | null;
          verified_at?: string | null;
        };
        Update: {
          application_id?: string;
          created_at?: string;
          declared_mime?: string;
          declared_size?: number;
          deleted_at?: string | null;
          doc_type?: string;
          id?: string;
          owner_user_id?: string;
          pending_expires_at?: string;
          review_state?: Database["public"]["Enums"]["partner_document_state"];
          size_bytes?: number | null;
          storage_path?: string;
          updated_at?: string;
          uploaded_at?: string | null;
          verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "partner_documents_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      partner_listings: {
        Row: {
          application_id: string;
          created_at: string;
          hidden_at: string | null;
          hidden_by: string | null;
          hidden_reason: string | null;
          lat: number | null;
          lng: number | null;
          partner_id: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pin_address_key: string | null;
          pin_set_at: string | null;
          pin_set_by: string | null;
          pin_state: string;
          reference: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          created_at?: string;
          hidden_at?: string | null;
          hidden_by?: string | null;
          hidden_reason?: string | null;
          lat?: number | null;
          lng?: number | null;
          partner_id?: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pin_address_key?: string | null;
          pin_set_at?: string | null;
          pin_set_by?: string | null;
          pin_state?: string;
          reference: string;
          updated_at?: string;
        };
        Update: {
          application_id?: string;
          created_at?: string;
          hidden_at?: string | null;
          hidden_by?: string | null;
          hidden_reason?: string | null;
          lat?: number | null;
          lng?: number | null;
          partner_id?: string | null;
          partner_type?: Database["public"]["Enums"]["partner_type"];
          pin_address_key?: string | null;
          pin_set_at?: string | null;
          pin_set_by?: string | null;
          pin_state?: string;
          reference?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "partner_listings_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: true;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "partner_listings_hidden_by_fkey";
            columns: ["hidden_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "partner_listings_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "partner_listings_pin_set_by_fkey";
            columns: ["pin_set_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      partner_location_requests: {
        Row: {
          address_key: string;
          application_id: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          id: string;
          lat: number;
          lng: number;
          partner_type: Database["public"]["Enums"]["partner_type"];
          reason: string;
          requested_by: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address_key: string;
          application_id: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          id?: string;
          lat: number;
          lng: number;
          partner_type: Database["public"]["Enums"]["partner_type"];
          reason: string;
          requested_by: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          address_key?: string;
          application_id?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          id?: string;
          lat?: number;
          lng?: number;
          partner_type?: Database["public"]["Enums"]["partner_type"];
          reason?: string;
          requested_by?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "partner_location_requests_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "partner_location_requests_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      partner_members: {
        Row: {
          created_at: string;
          ended_at: string | null;
          ended_by: string | null;
          id: string;
          invited_at: string | null;
          invited_by: string | null;
          invited_email: string | null;
          partner_id: string;
          responded_at: string | null;
          role: string;
          status: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          invited_at?: string | null;
          invited_by?: string | null;
          invited_email?: string | null;
          partner_id: string;
          responded_at?: string | null;
          role: string;
          status: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          invited_at?: string | null;
          invited_by?: string | null;
          invited_email?: string | null;
          partner_id?: string;
          responded_at?: string | null;
          role?: string;
          status?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "partner_members_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      partner_notifications: {
        Row: {
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["partner_notification_kind"];
          params: NonNullable<Json>;
          partner_id: string;
          read_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: Database["public"]["Enums"]["partner_notification_kind"];
          params?: NonNullable<Json>;
          partner_id: string;
          read_at?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["partner_notification_kind"];
          params?: NonNullable<Json>;
          partner_id?: string;
          read_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "partner_notifications_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      partner_record_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          from_state: Database["public"]["Enums"]["partner_profile_state"] | null;
          id: string;
          kind: string;
          partner_id: string;
          reason: string | null;
          to_state: Database["public"]["Enums"]["partner_profile_state"] | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          from_state?: Database["public"]["Enums"]["partner_profile_state"] | null;
          id?: string;
          kind: string;
          partner_id: string;
          reason?: string | null;
          to_state?: Database["public"]["Enums"]["partner_profile_state"] | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          from_state?: Database["public"]["Enums"]["partner_profile_state"] | null;
          id?: string;
          kind?: string;
          partner_id?: string;
          reason?: string | null;
          to_state?: Database["public"]["Enums"]["partner_profile_state"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "partner_record_events_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      partner_review_items: {
        Row: {
          application_id: string;
          created_at: string;
          id: string;
          partner_note: string;
          review_round: number;
          target_key: string;
          target_type: Database["public"]["Enums"]["partner_review_target"];
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          created_at?: string;
          id?: string;
          partner_note: string;
          review_round: number;
          target_key: string;
          target_type: Database["public"]["Enums"]["partner_review_target"];
        };
        Update: {
          application_id?: string;
          created_at?: string;
          id?: string;
          partner_note?: string;
          review_round?: number;
          target_key?: string;
          target_type?: Database["public"]["Enums"]["partner_review_target"];
        };
        Relationships: [
          {
            foreignKeyName: "partner_review_items_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      partner_review_notes: {
        Row: {
          application_id: string;
          author_id: string;
          body: string;
          created_at: string;
          decision_id: string | null;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          author_id: string;
          body: string;
          created_at?: string;
          decision_id?: string | null;
          id?: string;
        };
        Update: {
          application_id?: string;
          author_id?: string;
          body?: string;
          created_at?: string;
          decision_id?: string | null;
          id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "partner_review_notes_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "partner_review_notes_decision_id_fkey";
            columns: ["decision_id"];
            isOneToOne: false;
            referencedRelation: "partner_decisions";
            referencedColumns: ["id"];
          },
        ];
      };
      partners: {
        Row: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          close_reason?: string | null;
          closed_at?: string | null;
          created_at?: string;
          escalated_at?: string | null;
          escalated_by?: string | null;
          id?: string;
          last_verified_at?: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason?: string | null;
          paused_at?: string | null;
          paused_side?: string | null;
          profile_state?: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause?: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at?: string;
          state_reason?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
        };
        Update: {
          application_id?: string;
          close_reason?: string | null;
          closed_at?: string | null;
          created_at?: string;
          escalated_at?: string | null;
          escalated_by?: string | null;
          id?: string;
          last_verified_at?: string | null;
          owner_user_id?: string;
          partner_type?: Database["public"]["Enums"]["partner_type"];
          pause_reason?: string | null;
          paused_at?: string | null;
          paused_side?: string | null;
          profile_state?: Database["public"]["Enums"]["partner_profile_state"];
          reference?: string;
          state_before_pause?: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at?: string;
          state_reason?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "partners_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: true;
            referencedRelation: "partner_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_addresses: {
        Row: {
          city: string;
          created_at: string;
          id: string;
          is_default: boolean;
          label: string;
          landmark: string | null;
          latitude: number | null;
          line1: string;
          line2: string | null;
          longitude: number | null;
          patient_profile_id: string;
          pincode: string;
          state: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          city: string;
          created_at?: string;
          id?: string;
          is_default?: boolean;
          label: string;
          landmark?: string | null;
          latitude?: number | null;
          line1: string;
          line2?: string | null;
          longitude?: number | null;
          patient_profile_id: string;
          pincode: string;
          state: string;
          updated_at?: string;
        };
        Update: {
          city?: string;
          created_at?: string;
          id?: string;
          is_default?: boolean;
          label?: string;
          landmark?: string | null;
          latitude?: number | null;
          line1?: string;
          line2?: string | null;
          longitude?: number | null;
          patient_profile_id?: string;
          pincode?: string;
          state?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "patient_addresses_patient_profile_id_fkey";
            columns: ["patient_profile_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_notifications: {
        Row: {
          account_id: string;
          appointment_id: string;
          created_at: string;
          id: string;
          kind: string;
          read_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          appointment_id: string;
          created_at?: string;
          id?: string;
          kind: string;
          read_at?: string | null;
        };
        Update: {
          account_id?: string;
          appointment_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          read_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "patient_notifications_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: false;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_profiles: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          consultation_language: string | null;
          contact_phone: string | null;
          created_at: string;
          created_by: string | null;
          date_of_birth: string | null;
          full_name: string;
          gender: Database["public"]["Enums"]["profile_gender"] | null;
          id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          consultation_language?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          created_by?: string | null;
          date_of_birth?: string | null;
          full_name: string;
          gender?: Database["public"]["Enums"]["profile_gender"] | null;
          id?: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          consultation_language?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          created_by?: string | null;
          date_of_birth?: string | null;
          full_name?: string;
          gender?: Database["public"]["Enums"]["profile_gender"] | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profile_access: {
        Row: {
          account_id: string;
          created_at: string;
          granted_at: string;
          id: string;
          patient_profile_id: string;
          relationship: Database["public"]["Enums"]["profile_relationship"];
          revoked_at: string | null;
          role: Database["public"]["Enums"]["profile_access_role"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          created_at?: string;
          granted_at?: string;
          id?: string;
          patient_profile_id: string;
          relationship: Database["public"]["Enums"]["profile_relationship"];
          revoked_at?: string | null;
          role?: Database["public"]["Enums"]["profile_access_role"];
          updated_at?: string;
        };
        Update: {
          account_id?: string;
          created_at?: string;
          granted_at?: string;
          id?: string;
          patient_profile_id?: string;
          relationship?: Database["public"]["Enums"]["profile_relationship"];
          revoked_at?: string | null;
          role?: Database["public"]["Enums"]["profile_access_role"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profile_access_patient_profile_id_fkey";
            columns: ["patient_profile_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          email: string | null;
          full_name: string;
          id: string;
          last_seen_at: string | null;
          phone: string | null;
          preferred_language: string;
          step_up_cleared_session: string | null;
          step_up_pending_sessions: string[];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          email?: string | null;
          full_name: string;
          id: string;
          last_seen_at?: string | null;
          phone?: string | null;
          preferred_language?: string;
          step_up_cleared_session?: string | null;
          step_up_pending_sessions?: string[];
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          email?: string | null;
          full_name?: string;
          id?: string;
          last_seen_at?: string | null;
          phone?: string | null;
          preferred_language?: string;
          step_up_cleared_session?: string | null;
          step_up_pending_sessions?: string[];
          updated_at?: string;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: {
          hits: number;
          key_hash: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          hits: number;
          key_hash: string;
          window_start: string;
        };
        Update: {
          hits?: number;
          key_hash?: string;
          window_start?: string;
        };
        Relationships: [];
      };
      saved_doctors: {
        Row: {
          account_id: string;
          created_at: string;
          doctor_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          created_at?: string;
          doctor_id: string;
        };
        Update: {
          account_id?: string;
          created_at?: string;
          doctor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "saved_doctors_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      settlement_adjustments: {
        Row: {
          after_week: string;
          amount_paise: number;
          appointment_id: string;
          created_at: string;
          created_by: string;
          id: string;
          partner_id: string;
          reason: string;
          statement_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          after_week: string;
          amount_paise: number;
          appointment_id: string;
          created_at?: string;
          created_by: string;
          id?: string;
          partner_id: string;
          reason: string;
          statement_id?: string | null;
        };
        Update: {
          after_week?: string;
          amount_paise?: number;
          appointment_id?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          partner_id?: string;
          reason?: string;
          statement_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "settlement_adjustments_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: false;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlement_adjustments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "settlement_adjustments_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlement_adjustments_statement_id_fkey";
            columns: ["statement_id"];
            isOneToOne: false;
            referencedRelation: "settlement_statements";
            referencedColumns: ["id"];
          },
        ];
      };
      settlement_exclusions: {
        Row: {
          appointment_id: string;
          created_at: string;
          created_by: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          appointment_id: string;
          created_at?: string;
          created_by: string;
          reason: string;
        };
        Update: {
          appointment_id?: string;
          created_at?: string;
          created_by?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "settlement_exclusions_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: true;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlement_exclusions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      settlement_items: {
        Row: {
          appointment_id: string;
          fee_paise: number;
          offer_paise: number;
          statement_id: string;
        };
        ComputedFields: never;
        Insert: {
          appointment_id: string;
          fee_paise: number;
          offer_paise?: number;
          statement_id: string;
        };
        Update: {
          appointment_id?: string;
          fee_paise?: number;
          offer_paise?: number;
          statement_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "settlement_items_appointment_id_fkey";
            columns: ["appointment_id"];
            isOneToOne: true;
            referencedRelation: "appointments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlement_items_statement_id_fkey";
            columns: ["statement_id"];
            isOneToOne: false;
            referencedRelation: "settlement_statements";
            referencedColumns: ["id"];
          },
        ];
      };
      settlement_statements: {
        Row: {
          adjustments_paise: number;
          amount_due_paise: number;
          bank_reference: string | null;
          collection: string;
          due_to: string;
          fee_bps: number;
          fees_paise: number;
          id: string;
          issued_at: string;
          issued_by: string;
          no_shows: number;
          offers_paise: number;
          partner_id: string;
          payout_on: string | null;
          payout_recorded_by: string | null;
          payout_reference: string | null;
          platform_fee_paise: number;
          settled_at: string | null;
          settled_by: string | null;
          settled_on: string | null;
          status: string;
          unmarked: number;
          unmarked_offers_paise: number;
          visits: number;
          week_start: string;
        };
        ComputedFields: never;
        Insert: {
          adjustments_paise?: number;
          amount_due_paise: number;
          bank_reference?: string | null;
          collection?: string;
          due_to: string;
          fee_bps: number;
          fees_paise: number;
          id?: string;
          issued_at?: string;
          issued_by: string;
          no_shows: number;
          offers_paise?: number;
          partner_id: string;
          payout_on?: string | null;
          payout_recorded_by?: string | null;
          payout_reference?: string | null;
          platform_fee_paise: number;
          settled_at?: string | null;
          settled_by?: string | null;
          settled_on?: string | null;
          status?: string;
          unmarked: number;
          unmarked_offers_paise?: number;
          visits: number;
          week_start: string;
        };
        Update: {
          adjustments_paise?: number;
          amount_due_paise?: number;
          bank_reference?: string | null;
          collection?: string;
          due_to?: string;
          fee_bps?: number;
          fees_paise?: number;
          id?: string;
          issued_at?: string;
          issued_by?: string;
          no_shows?: number;
          offers_paise?: number;
          partner_id?: string;
          payout_on?: string | null;
          payout_recorded_by?: string | null;
          payout_reference?: string | null;
          platform_fee_paise?: number;
          settled_at?: string | null;
          settled_by?: string | null;
          settled_on?: string | null;
          status?: string;
          unmarked?: number;
          unmarked_offers_paise?: number;
          visits?: number;
          week_start?: string;
        };
        Relationships: [
          {
            foreignKeyName: "settlement_statements_issued_by_fkey";
            columns: ["issued_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "settlement_statements_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlement_statements_payout_recorded_by_fkey";
            columns: ["payout_recorded_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "settlement_statements_settled_by_fkey";
            columns: ["settled_by"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      shop_change_requests: {
        Row: {
          created_at: string;
          created_by: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          escalated_at: string | null;
          escalated_by: string | null;
          escalation_reason: string | null;
          file_id: string | null;
          id: string;
          kind: Database["public"]["Enums"]["shop_change_kind"];
          owner_reason: string;
          partner_id: string;
          previous: Json | null;
          proposed: NonNullable<Json>;
          status: Database["public"]["Enums"]["shop_change_status"];
          updated_at: string;
          withdrawn_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          escalated_at?: string | null;
          escalated_by?: string | null;
          escalation_reason?: string | null;
          file_id?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["shop_change_kind"];
          owner_reason: string;
          partner_id: string;
          previous?: Json | null;
          proposed: NonNullable<Json>;
          status?: Database["public"]["Enums"]["shop_change_status"];
          updated_at?: string;
          withdrawn_at?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          escalated_at?: string | null;
          escalated_by?: string | null;
          escalation_reason?: string | null;
          file_id?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["shop_change_kind"];
          owner_reason?: string;
          partner_id?: string;
          previous?: Json | null;
          proposed?: NonNullable<Json>;
          status?: Database["public"]["Enums"]["shop_change_status"];
          updated_at?: string;
          withdrawn_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shop_change_requests_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shop_change_requests_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_files: {
        Row: {
          created_at: string;
          declared_mime: string;
          declared_size: number;
          deleted_at: string | null;
          id: string;
          object_version: string | null;
          owner_user_id: string;
          partner_id: string;
          pending_expires_at: string;
          purpose: Database["public"]["Enums"]["shop_file_purpose"];
          size_bytes: number | null;
          source_document_id: string | null;
          state: Database["public"]["Enums"]["partner_document_state"];
          storage_path: string;
          updated_at: string;
          uploaded_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          declared_mime: string;
          declared_size: number;
          deleted_at?: string | null;
          id?: string;
          object_version?: string | null;
          owner_user_id: string;
          partner_id: string;
          pending_expires_at: string;
          purpose: Database["public"]["Enums"]["shop_file_purpose"];
          size_bytes?: number | null;
          source_document_id?: string | null;
          state?: Database["public"]["Enums"]["partner_document_state"];
          storage_path: string;
          updated_at?: string;
          uploaded_at?: string | null;
        };
        Update: {
          created_at?: string;
          declared_mime?: string;
          declared_size?: number;
          deleted_at?: string | null;
          id?: string;
          object_version?: string | null;
          owner_user_id?: string;
          partner_id?: string;
          pending_expires_at?: string;
          purpose?: Database["public"]["Enums"]["shop_file_purpose"];
          size_bytes?: number | null;
          source_document_id?: string | null;
          state?: Database["public"]["Enums"]["partner_document_state"];
          storage_path?: string;
          updated_at?: string;
          uploaded_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shop_files_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shop_files_source_document_id_fkey";
            columns: ["source_document_id"];
            isOneToOne: false;
            referencedRelation: "partner_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_hours_versions: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          partner_id: string;
          week: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          partner_id: string;
          week: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          partner_id?: string;
          week?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "shop_hours_versions_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_licences: {
        Row: {
          created_at: string;
          current_file_id: string | null;
          expires_on: string | null;
          id: string;
          issued_on: string | null;
          issuing_authority: string | null;
          kind: Database["public"]["Enums"]["shop_licence_kind"];
          last_verified_at: string | null;
          number: string | null;
          partner_id: string;
          rejected_at: string | null;
          rejection_reason: string | null;
          source_document_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          current_file_id?: string | null;
          expires_on?: string | null;
          id?: string;
          issued_on?: string | null;
          issuing_authority?: string | null;
          kind: Database["public"]["Enums"]["shop_licence_kind"];
          last_verified_at?: string | null;
          number?: string | null;
          partner_id: string;
          rejected_at?: string | null;
          rejection_reason?: string | null;
          source_document_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          current_file_id?: string | null;
          expires_on?: string | null;
          id?: string;
          issued_on?: string | null;
          issuing_authority?: string | null;
          kind?: Database["public"]["Enums"]["shop_licence_kind"];
          last_verified_at?: string | null;
          number?: string | null;
          partner_id?: string;
          rejected_at?: string | null;
          rejection_reason?: string | null;
          source_document_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_licences_current_file_id_fkey";
            columns: ["current_file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shop_licences_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shop_licences_source_document_id_fkey";
            columns: ["source_document_id"];
            isOneToOne: false;
            referencedRelation: "partner_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_profiles: {
        Row: {
          address_line1: string;
          address_line2: string | null;
          alternate_phone: string | null;
          business_email: string | null;
          city: string;
          created_at: string;
          description: string | null;
          display_name: string;
          landmark: string | null;
          logo_file_id: string | null;
          partner_id: string;
          pincode: string;
          primary_phone: string;
          state_code: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address_line1: string;
          address_line2?: string | null;
          alternate_phone?: string | null;
          business_email?: string | null;
          city: string;
          created_at?: string;
          description?: string | null;
          display_name: string;
          landmark?: string | null;
          logo_file_id?: string | null;
          partner_id: string;
          pincode: string;
          primary_phone: string;
          state_code: string;
          updated_at?: string;
        };
        Update: {
          address_line1?: string;
          address_line2?: string | null;
          alternate_phone?: string | null;
          business_email?: string | null;
          city?: string;
          created_at?: string;
          description?: string | null;
          display_name?: string;
          landmark?: string | null;
          logo_file_id?: string | null;
          partner_id?: string;
          pincode?: string;
          primary_phone?: string;
          state_code?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_profiles_logo_file_id_fkey";
            columns: ["logo_file_id"];
            isOneToOne: false;
            referencedRelation: "shop_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shop_profiles_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: true;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_special_days: {
        Row: {
          closed: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          intervals: NonNullable<Json>;
          label: string;
          on_date: string;
          partner_id: string;
          removed_at: string | null;
          removed_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          closed: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          intervals?: NonNullable<Json>;
          label: string;
          on_date: string;
          partner_id: string;
          removed_at?: string | null;
          removed_by?: string | null;
        };
        Update: {
          closed?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          intervals?: NonNullable<Json>;
          label?: string;
          on_date?: string;
          partner_id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shop_special_days_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_temporary_closures: {
        Row: {
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          ended_by: string | null;
          ends_on: string | null;
          id: string;
          note: string | null;
          partner_id: string;
          starts_on: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          ends_on?: string | null;
          id?: string;
          note?: string | null;
          partner_id: string;
          starts_on: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          ends_on?: string | null;
          id?: string;
          note?: string | null;
          partner_id?: string;
          starts_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_temporary_closures_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      slot_holds: {
        Row: {
          account_id: string;
          buffer_minutes: number;
          created_at: string;
          discount_paise: number | null;
          doctor_id: string;
          ends_at: string;
          expires_at: string;
          link_id: string;
          offer_id: string | null;
          starts_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          buffer_minutes?: number;
          created_at?: string;
          discount_paise?: number | null;
          doctor_id: string;
          ends_at: string;
          expires_at: string;
          link_id: string;
          offer_id?: string | null;
          starts_at: string;
        };
        Update: {
          account_id?: string;
          buffer_minutes?: number;
          created_at?: string;
          discount_paise?: number | null;
          doctor_id?: string;
          ends_at?: string;
          expires_at?: string;
          link_id?: string;
          offer_id?: string | null;
          starts_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "slot_holds_doctor_id_fkey";
            columns: ["doctor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "slot_holds_link_id_fkey";
            columns: ["link_id"];
            isOneToOne: false;
            referencedRelation: "clinic_doctor_links";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "slot_holds_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_alert_marks: {
        Row: {
          seen_at: string;
          staff_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          seen_at: string;
          staff_user_id: string;
        };
        Update: {
          seen_at?: string;
          staff_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_alert_marks_staff_user_id_fkey";
            columns: ["staff_user_id"];
            isOneToOne: true;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      staff_invitation_roles: {
        Row: {
          invitation_id: string;
          role_key: string;
        };
        ComputedFields: never;
        Insert: {
          invitation_id: string;
          role_key: string;
        };
        Update: {
          invitation_id?: string;
          role_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_invitation_roles_invitation_id_fkey";
            columns: ["invitation_id"];
            isOneToOne: false;
            referencedRelation: "staff_invitations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_invitation_roles_role_key_fkey";
            columns: ["role_key"];
            isOneToOne: false;
            referencedRelation: "staff_roles";
            referencedColumns: ["key"];
          },
        ];
      };
      staff_invitations: {
        Row: {
          accepted_at: string | null;
          accepted_user_id: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_user_id?: string | null;
          created_at?: string;
          email: string;
          expires_at: string;
          id?: string;
          invited_by?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Update: {
          accepted_at?: string | null;
          accepted_user_id?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Relationships: [];
      };
      staff_members: {
        Row: {
          created_at: string;
          deactivated_at: string | null;
          deactivated_by: string | null;
          deactivation_reason: string | null;
          display_name: string;
          invitation_id: string | null;
          last_sign_in_at: string | null;
          login_email: string;
          reactivated_at: string | null;
          reactivated_by: string | null;
          reactivation_reason: string | null;
          status: Database["public"]["Enums"]["staff_status"];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          display_name: string;
          invitation_id?: string | null;
          last_sign_in_at?: string | null;
          login_email: string;
          reactivated_at?: string | null;
          reactivated_by?: string | null;
          reactivation_reason?: string | null;
          status?: Database["public"]["Enums"]["staff_status"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          display_name?: string;
          invitation_id?: string | null;
          last_sign_in_at?: string | null;
          login_email?: string;
          reactivated_at?: string | null;
          reactivated_by?: string | null;
          reactivation_reason?: string | null;
          status?: Database["public"]["Enums"]["staff_status"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_members_invitation_id_fkey";
            columns: ["invitation_id"];
            isOneToOne: false;
            referencedRelation: "staff_invitations";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_permissions: {
        Row: {
          created_at: string;
          description: string;
          key: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description: string;
          key: string;
          sort_order: number;
        };
        Update: {
          created_at?: string;
          description?: string;
          key?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      staff_role_assignments: {
        Row: {
          granted_at: string;
          granted_by: string | null;
          id: string;
          revoke_reason: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          role_key: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          granted_at?: string;
          granted_by?: string | null;
          id?: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          role_key: string;
          user_id: string;
        };
        Update: {
          granted_at?: string;
          granted_by?: string | null;
          id?: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          role_key?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_role_assignments_role_key_fkey";
            columns: ["role_key"];
            isOneToOne: false;
            referencedRelation: "staff_roles";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "staff_role_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "staff_members";
            referencedColumns: ["user_id"];
          },
        ];
      };
      staff_role_permissions: {
        Row: {
          permission_key: string;
          role_key: string;
        };
        ComputedFields: never;
        Insert: {
          permission_key: string;
          role_key: string;
        };
        Update: {
          permission_key?: string;
          role_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_role_permissions_permission_key_fkey";
            columns: ["permission_key"];
            isOneToOne: false;
            referencedRelation: "staff_permissions";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "staff_role_permissions_role_key_fkey";
            columns: ["role_key"];
            isOneToOne: false;
            referencedRelation: "staff_roles";
            referencedColumns: ["key"];
          },
        ];
      };
      staff_roles: {
        Row: {
          created_at: string;
          description: string;
          is_system: boolean;
          key: string;
          label: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description: string;
          is_system?: boolean;
          key: string;
          label: string;
          sort_order: number;
        };
        Update: {
          created_at?: string;
          description?: string;
          is_system?: boolean;
          key?: string;
          label?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      staff_sessions: {
        Row: {
          chain_started_at: string;
          created_at: string;
          previous_session_id: string | null;
          revoked_at: string | null;
          session_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          chain_started_at: string;
          created_at?: string;
          previous_session_id?: string | null;
          revoked_at?: string | null;
          session_id: string;
          user_id: string;
        };
        Update: {
          chain_started_at?: string;
          created_at?: string;
          previous_session_id?: string | null;
          revoked_at?: string | null;
          session_id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_staff_invitation: { Args: { p_display_name: string }; Returns: string };
      account_closing: { Args: { p_account: string }; Returns: boolean };
      actable_profile_ids: {
        Args: { p_capability: Database["public"]["Enums"]["profile_capability"] };
        Returns: string[];
      };
      active_dependent_count: { Args: { p_account: string }; Returns: number };
      add_clinic_photo: { Args: { p_file: string; p_workspace: string }; Returns: string };
      add_doctor_leave: {
        Args: { p_ends_on: string; p_starts_on: string; p_workspace: string };
        Returns: string;
      };
      admin_add_adjustment: {
        Args: { p_amount_paise: number; p_appointment: string; p_reason: string };
        Returns: undefined;
      };
      admin_add_partner_note: { Args: { p_body: string; p_id: string }; Returns: string };
      admin_application_documents: {
        Args: { p_application: string };
        Returns: {
          doc_type: string;
          document_id: string;
          needs_replacement: boolean;
          verified: boolean;
        }[];
      };
      admin_appointment_list: { Args: { p_partner?: string; p_status?: string }; Returns: Json };
      admin_audit_page: {
        Args: {
          p_action?: string;
          p_actor?: string;
          p_before_at?: string;
          p_before_id?: string;
          p_from?: string;
          p_limit?: number;
          p_to?: string;
        };
        Returns: {
          action: string;
          actor_id: string;
          created_at: string;
          id: string;
          metadata: Json;
          subject_id: string;
          subject_type: string;
        }[];
      };
      admin_change_requests: {
        Args: {
          p_after?: Json;
          p_kind?: Database["public"]["Enums"]["shop_change_kind"];
          p_limit?: number;
          p_status?: string;
        };
        Returns: Json;
      };
      admin_clinic_booking_open: { Args: Record<PropertyKey, never>; Returns: boolean };
      admin_clinic_get: { Args: { p_partner: string }; Returns: Json };
      admin_clinic_lifecycle: {
        Args: { p_action: string; p_partner: string; p_reason: string };
        Returns: Json;
      };
      admin_clinic_list: { Args: { p_q?: string }; Returns: Json };
      admin_confirm_application_location: {
        Args: { p_application: string; p_lat: number; p_lng: number };
        Returns: undefined;
      };
      admin_confirm_payout: { Args: { p_id: string; p_reference: string }; Returns: undefined };
      admin_consultation_list: { Args: { p_filter?: string }; Returns: Json };
      admin_copy_offer: { Args: { p_id: string }; Returns: Json };
      admin_decide_clinic_change: {
        Args: { p_decision: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_decide_clinic_doctor_link: {
        Args: { p_decision: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_decide_clinic_profile: {
        Args: { p_decision: string; p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_decide_doctor_change: {
        Args: { p_decision: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_decide_location_request: {
        Args: { p_decision: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_decide_offer: {
        Args: { p_decision: string; p_id: string; p_reason?: string; p_version: number };
        Returns: undefined;
      };
      admin_decide_review: {
        Args: { p_decision: string; p_id: string; p_reason?: string; p_version: number };
        Returns: undefined;
      };
      admin_decide_shop_change: {
        Args: { p_decision: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_decide_shop_profile: {
        Args: { p_decision: string; p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_doctor_booking_state: { Args: { p_doctor: string }; Returns: Json };
      admin_doctor_get: { Args: { p_partner: string }; Returns: Json };
      admin_doctor_list: { Args: { p_q?: string }; Returns: Json };
      admin_doctor_schedules: { Args: { p_partner: string }; Returns: Json };
      admin_documents_gate_on: { Args: Record<PropertyKey, never>; Returns: boolean };
      admin_end_clinic_doctor_link: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_escalate_shop_change: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      admin_escalate_shop_profile: {
        Args: { p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_exclude_offer_visit: {
        Args: { p_appointment: string; p_reason: string };
        Returns: undefined;
      };
      admin_hide_clinic_photo: {
        Args: { p_delete: boolean; p_photo: string; p_reason: string };
        Returns: undefined;
      };
      admin_hide_listing: { Args: { p_application: string; p_reason: string }; Returns: undefined };
      admin_issue_settlements: {
        Args: { p_expected_fee_bps: number; p_week_start: string };
        Returns: Json;
      };
      admin_link_list: { Args: { p_partner?: string; p_state?: string }; Returns: Json };
      admin_listing_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          item_count: number;
          view_name: string;
        }[];
      };
      admin_listing_get: { Args: { p_reference: string }; Returns: Json };
      admin_listing_pin_request: { Args: { p_application: string }; Returns: Json };
      admin_listing_status: { Args: { p_application: string }; Returns: Json };
      admin_listings: {
        Args: { p_after?: Json; p_limit?: number; p_search?: string; p_view?: string };
        Returns: Json;
      };
      admin_location_request_get: { Args: { p_id: string }; Returns: Json };
      admin_location_requests: { Args: { p_after?: Json; p_limit?: number }; Returns: Json };
      admin_mark_clinic_photos_reviewed: {
        Args: { p_ids: string[]; p_partner: string };
        Returns: number;
      };
      admin_offer: { Args: { p_id: string }; Returns: Json };
      admin_offers: { Args: { p_page?: number; p_tab: string }; Returns: Json };
      admin_open_clinic_logo: { Args: { p_request: string }; Returns: string };
      admin_open_clinic_photo: { Args: { p_photo: string }; Returns: string };
      admin_open_doctor_file: { Args: { p_file: string }; Returns: string };
      admin_open_partner_document: {
        Args: { p_id: string };
        Returns: {
          declared_mime: string;
          storage_path: string;
        }[];
      };
      admin_open_shop_file: {
        Args: { p_file: string };
        Returns: {
          declared_mime: string;
          storage_path: string;
        }[];
      };
      admin_partner_applicant: { Args: { p_id: string }; Returns: Json };
      admin_partner_application: { Args: { p_id: string }; Returns: Json };
      admin_partner_queue: {
        Args: {
          p_after_at?: string;
          p_after_id?: string;
          p_limit?: number;
          p_search?: string;
          p_type: Database["public"]["Enums"]["partner_type"];
          p_view?: string;
        };
        Returns: {
          business_name: string;
          city: string;
          document_count: number;
          id: string;
          is_self: boolean;
          picked_up_by_name: string;
          review_round: number;
          sort_at: string;
          state_code: string;
          status: Database["public"]["Enums"]["partner_application_status"];
          withdrawn: boolean;
        }[];
      };
      admin_partner_queue_summary: {
        Args: { p_type: Database["public"]["Enums"]["partner_type"] };
        Returns: {
          app_count: number;
          oldest_at: string;
          view_name: string;
        }[];
      };
      admin_propose_clinic_owner: {
        Args: { p_old_owner_stays: boolean; p_partner: string; p_reason: string; p_user: string };
        Returns: Json;
      };
      admin_queue_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          count: number;
          oldest_submitted_at: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          status: Database["public"]["Enums"]["partner_application_status"];
        }[];
      };
      admin_record_shop_reverification: {
        Args: { p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_reject_partner_documents: {
        Args: { p_application: string; p_items: Json };
        Returns: undefined;
      };
      admin_reject_shop_licence: {
        Args: {
          p_kind: Database["public"]["Enums"]["shop_licence_kind"];
          p_partner: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      admin_remove_clinic_custom_tag: {
        Args: { p_group: string; p_partner: string; p_reason: string; p_tag: string };
        Returns: undefined;
      };
      admin_remove_doctor_photo: {
        Args: { p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_reveal_partner_tax_ids: {
        Args: { p_id: string };
        Returns: {
          gstin: string;
          pan: string;
        }[];
      };
      admin_review_counts: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_reviews: { Args: { p_page?: number; p_tab: string }; Returns: Json };
      admin_revoke_doctor_verification: {
        Args: { p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_role_catalog: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_save_offer: {
        Args: { p_fields: Json; p_id: string; p_version: number };
        Returns: Json;
      };
      admin_send_back_shop_change: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      admin_send_back_shop_profile: {
        Args: { p_partner: string; p_reason: string };
        Returns: undefined;
      };
      admin_set_clinic_booking_open: { Args: { p_open: boolean }; Returns: undefined };
      admin_set_doctor_booking: {
        Args: { p_enabled: boolean; p_partner: string };
        Returns: undefined;
      };
      admin_set_listing_pin: {
        Args: {
          p_address_key: string;
          p_application: string;
          p_lat: number;
          p_lng: number;
          p_state: string;
        };
        Returns: undefined;
      };
      admin_set_offer_state: {
        Args: { p_action: string; p_id: string; p_version: number };
        Returns: undefined;
      };
      admin_set_offers_open: { Args: { p_open: boolean }; Returns: undefined };
      admin_settle_statement: {
        Args: { p_id: string; p_reference: string; p_settled_on: string };
        Returns: undefined;
      };
      admin_settlement_visits: { Args: { p_clinic: string; p_week_start: string }; Returns: Json };
      admin_settlement_week: { Args: { p_week_start: string }; Returns: Json };
      admin_shop_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          item_count: number;
          oldest_at: string;
          view_name: string;
        }[];
      };
      admin_shop_get: { Args: { p_partner: string }; Returns: Json };
      admin_shop_history: {
        Args: { p_before?: Json; p_limit?: number; p_partner: string };
        Returns: Json;
      };
      admin_shop_list: {
        Args: { p_after?: Json; p_limit?: number; p_search?: string; p_view?: string };
        Returns: Json;
      };
      admin_shop_logo: { Args: { p_partner: string }; Returns: Json };
      admin_show_listing: { Args: { p_application: string }; Returns: undefined };
      admin_staff_get: {
        Args: { p_user_id: string };
        Returns: {
          assignments: Json;
          created_at: string;
          deactivated_at: string;
          deactivation_reason: string;
          display_name: string;
          holds_powerful_role: boolean;
          is_last_super_admin: boolean;
          is_self: boolean;
          last_sign_in_at: string;
          login_email: string;
          reactivated_at: string;
          recent_events: Json;
          status: Database["public"]["Enums"]["staff_status"];
          user_id: string;
        }[];
      };
      admin_staff_invitations: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          roles: Json;
        }[];
      };
      admin_staff_list: {
        Args: { p_search?: string; p_status?: Database["public"]["Enums"]["staff_status"] };
        Returns: {
          created_at: string;
          display_name: string;
          last_sign_in_at: string;
          login_email: string;
          roles: Json;
          status: Database["public"]["Enums"]["staff_status"];
          truncated: boolean;
          user_id: string;
        }[];
      };
      admin_submit_offer: { Args: { p_id: string; p_version: number }; Returns: Json };
      admin_unhide_clinic_photo: { Args: { p_photo: string }; Returns: undefined };
      admin_verify_clinic_licence: { Args: { p_partner: string }; Returns: undefined };
      admin_verify_doctor: {
        Args: { p_agreement_version: string; p_partner: string; p_signed_on: string };
        Returns: string;
      };
      admin_verify_partner_document: { Args: { p_id: string }; Returns: undefined };
      admin_verify_shop_licence: {
        Args: { p_kind: Database["public"]["Enums"]["shop_licence_kind"]; p_partner: string };
        Returns: undefined;
      };
      admin_withdraw_clinic_owner: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      apply_visit_offer: {
        Args: {
          p_clinic_reference: string;
          p_code?: string;
          p_doctor_reference: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      appointment_active: { Args: { p_status: string }; Returns: boolean };
      appointment_book_internal: {
        Args: {
          p_action: string;
          p_clinic_reference: string;
          p_doctor_reference: string;
          p_expected_fee_paise: number;
          p_idempotent: boolean;
          p_profile: string;
          p_request: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      appointment_bookable: { Args: { p_link: string }; Returns: boolean };
      appointment_correctable: {
        Args: { p_starts_at: string; p_status: string; p_target: string };
        Returns: boolean;
      };
      appointment_flag: {
        Args: { p_skip: string; p_where_link: string; p_where_partner: string };
        Returns: number;
      };
      appointment_flag_for_link: { Args: { p_link: string }; Returns: number };
      appointment_link: {
        Args: { p_clinic_reference: string; p_doctor_reference: string };
        Returns: {
          clinic_id: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          doctor_id: string;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          ended_side: string | null;
          id: string;
          requested_at: string;
          requested_by: string;
          requested_side: string;
          responded_at: string | null;
          responded_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "clinic_doctor_links";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      appointment_new_reference: { Args: Record<PropertyKey, never>; Returns: string };
      appointment_notify: { Args: { p_event: string; p_id: string }; Returns: undefined };
      appointment_partner_notice: {
        Args: {
          p_clinic: boolean;
          p_doctor: boolean;
          p_id: string;
          p_kind: Database["public"]["Enums"]["partner_notification_kind"];
        };
        Returns: undefined;
      };
      appointment_partner_row: { Args: { p_id: string }; Returns: Json };
      appointment_partner_rows: {
        Args: { p_clinic: string; p_days: number; p_doctor: string; p_from: string };
        Returns: Json;
      };
      appointment_partner_window: { Args: { p_role: string }; Returns: Record<string, unknown> };
      appointment_slot_valid: { Args: { p_id: string }; Returns: boolean };
      appointment_status_allowed: {
        Args: { p_starts_at: string; p_status: string; p_target: string };
        Returns: boolean;
      };
      appointment_transition: {
        Args: { p_code: string; p_id: string; p_side: string; p_status: string };
        Returns: undefined;
      };
      appointment_workspace_party: {
        Args: { p_workspace: string };
        Returns: Record<string, unknown>;
      };
      archive_dependent: { Args: { p_profile_id: string }; Returns: undefined };
      audit_metadata_visible: { Args: { p_metadata: Json }; Returns: Json };
      book_clinic_appointment: {
        Args: {
          p_clinic_reference: string;
          p_doctor_reference: string;
          p_expected_fee_paise: number;
          p_profile: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      book_clinic_visit: {
        Args: {
          p_clinic_reference: string;
          p_doctor_reference: string;
          p_expected_discount_paise?: number;
          p_expected_fee_paise: number;
          p_offer_reference?: string;
          p_profile: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      booking_open: { Args: Record<PropertyKey, never>; Returns: boolean };
      can_act_for: {
        Args: {
          p_capability: Database["public"]["Enums"]["profile_capability"];
          p_profile: string;
        };
        Returns: boolean;
      };
      cancel_account_deletion: { Args: Record<PropertyKey, never>; Returns: undefined };
      cancel_my_appointment: { Args: { p_id: string }; Returns: undefined };
      claim_clinic_photo_purge: {
        Args: { p_limit: number };
        Returns: {
          photo_id: string;
          storage_path: string;
        }[];
      };
      claim_doctor_photo_purge: {
        Args: { p_limit: number };
        Returns: {
          file_id: string;
          storage_path: string;
        }[];
      };
      clinic_cancel_invite: { Args: { p_member: string; p_workspace: string }; Returns: undefined };
      clinic_change_value: { Args: { p_kind: string; p_proposed: Json }; Returns: Json };
      clinic_checklist: { Args: { p_partner: string }; Returns: string[] };
      clinic_closed: { Args: { p_partner: string }; Returns: boolean };
      clinic_current_value: { Args: { p_kind: string; p_partner: string }; Returns: Json };
      clinic_doctor_link_insert: {
        Args: { p_clinic: string; p_doctor: string; p_side: string };
        Returns: string;
      };
      clinic_doctor_link_live: {
        Args: { p_clinic: string; p_doctor: string; p_state: string };
        Returns: boolean;
      };
      clinic_doctor_links_expire: {
        Args: { p_clinic: string; p_doctor: string };
        Returns: undefined;
      };
      clinic_doctor_pair_lock: { Args: { p_clinic: string; p_doctor: string }; Returns: undefined };
      clinic_flag_future: { Args: { p_clinic: string; p_skip: string }; Returns: number };
      clinic_invite_member: { Args: { p_email: string; p_workspace: string }; Returns: string };
      clinic_invite_staff: {
        Args: { p_email: string; p_role: string; p_workspace: string };
        Returns: string;
      };
      clinic_licence_json: { Args: { p_partner: string }; Returns: Json };
      clinic_lifecycle_json: { Args: { p_partner: string }; Returns: Json };
      clinic_lifecycle_notify: {
        Args: {
          p_kind: Database["public"]["Enums"]["partner_notification_kind"];
          p_partner: string;
        };
        Returns: undefined;
      };
      clinic_logo_readable: { Args: { p_name: string }; Returns: boolean };
      clinic_member_access: {
        Args: { p_roles: string[]; p_workspace: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      clinic_member_lock: { Args: { p_workspace: string }; Returns: string };
      clinic_member_role: { Args: { p_workspace: string }; Returns: string };
      clinic_owner_check_target: {
        Args: { p_partner: string; p_user: string };
        Returns: undefined;
      };
      clinic_owner_notify: {
        Args: {
          p_kind: Database["public"]["Enums"]["partner_notification_kind"];
          p_partner: string;
          p_user: string;
        };
        Returns: undefined;
      };
      clinic_owner_transfer_expire: { Args: { p_partner: string }; Returns: undefined };
      clinic_owner_transfer_json: { Args: { p_partner: string }; Returns: Json };
      clinic_photo_readable: { Args: { p_name: string }; Returns: boolean };
      clinic_photo_visible: {
        Args: {
          p_photo: Omit<
            Database["public"]["Tables"]["clinic_photos"]["Row"],
            Database["public"]["Tables"]["clinic_photos"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      clinic_photos_compact: { Args: { p_partner: string }; Returns: undefined };
      clinic_remove_member: { Args: { p_member: string; p_workspace: string }; Returns: undefined };
      clinic_set_paused: { Args: { p_paused: boolean; p_workspace: string }; Returns: Json };
      clinic_staff_record: {
        Args: { p_action: string; p_partner: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      clinic_tags_clean: { Args: { p_group: string; p_value: Json }; Returns: string[] };
      clinic_team: { Args: { p_workspace: string }; Returns: Json };
      clinic_team_rate: { Args: { p_partner: string }; Returns: undefined };
      clinic_visits_off: { Args: { p_link: string }; Returns: boolean };
      clinic_write_cap: { Args: { p_partner: string }; Returns: undefined };
      complete_clinic_photo_purge: { Args: { p_photo: string }; Returns: undefined };
      complete_doctor_photo_purge: { Args: { p_file: string }; Returns: undefined };
      complete_step_up: { Args: Record<PropertyKey, never>; Returns: undefined };
      complete_step_up_server: {
        Args: { p_session_id: string; p_user_id: string };
        Returns: undefined;
      };
      consultation_access: {
        Args: { p_id: string; p_side: string };
        Returns: {
          admitted_at: string | null;
          appointment_id: string;
          audio_seconds: number | null;
          connected_seconds: number | null;
          created_at: string;
          doctor_identity: string;
          ended_at: string | null;
          id: string;
          needs_review: boolean;
          patient_identity: string;
          patient_seen_at: string | null;
          patient_waiting_at: string | null;
          result: string | null;
          review_reasons: string[];
          room_closed_at: string | null;
          room_name: string;
          started_at: string | null;
          status: string;
          updated_at: string;
          video_seconds: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "consultations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      consultation_admit: { Args: { p_id: string }; Returns: undefined };
      consultation_blocked: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["appointments"]["Row"],
            Database["public"]["Tables"]["appointments"]["ComputedFields"]
          >;
          p_status: string;
        };
        Returns: string;
      };
      consultation_chat_allowed: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["appointments"]["Row"],
            Database["public"]["Tables"]["appointments"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      consultation_check_in: {
        Args: {
          p_camera: boolean;
          p_connection: string;
          p_id: string;
          p_mic: boolean;
          p_side: string;
        };
        Returns: Json;
      };
      consultation_closes_at: { Args: { p_ends_at: string }; Returns: string };
      consultation_doctor_ok: { Args: { p_doctor: string }; Returns: boolean };
      consultation_end: { Args: { p_id: string }; Returns: Json };
      consultation_join: { Args: { p_id: string; p_side: string }; Returns: Json };
      consultation_list_row: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["appointments"]["Row"],
            Database["public"]["Tables"]["appointments"]["ComputedFields"]
          >;
          c: Omit<
            Database["public"]["Tables"]["consultations"]["Row"],
            Database["public"]["Tables"]["consultations"]["ComputedFields"]
          >;
        };
        Returns: Json;
      };
      consultation_log: {
        Args: {
          p_camera?: boolean;
          p_connection?: string;
          p_gap: number;
          p_id: string;
          p_mic?: boolean;
          p_role: string;
          p_source: string;
          p_type: string;
        };
        Returns: undefined;
      };
      consultation_message_json: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["consultation_messages"]["Row"],
            Database["public"]["Tables"]["consultation_messages"]["ComputedFields"]
          >;
        };
        Returns: Json;
      };
      consultation_message_send: {
        Args: { p_body: string; p_client_id: string; p_id: string; p_side: string };
        Returns: Json;
      };
      consultation_messages_list: {
        Args: { p_after?: number; p_id: string; p_side: string };
        Returns: Json;
      };
      consultation_opens_at: { Args: { p_starts_at: string }; Returns: string };
      consultation_party: {
        Args: { p_id: string; p_side: string };
        Returns: {
          attention_at: string | null;
          booked_by: string;
          buffer_minutes: number;
          cancel_code: string | null;
          cancelled_side: string | null;
          clinic_id: string | null;
          created_at: string;
          doctor_id: string;
          ends_at: string;
          fee_id: string;
          fee_paise: number;
          id: string;
          link_id: string | null;
          mode: string;
          patient_name: string;
          patient_phone: string | null;
          patient_profile_id: string;
          payment_mode: string;
          reference: string;
          starts_at: string;
          status: string;
          status_changed_at: string | null;
          status_changed_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "appointments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      consultation_pings: {
        Args: { p_camera_only: boolean; p_id: string; p_role: string; p_type: string };
        Returns: unknown;
      };
      consultation_provider_ranges: { Args: { p_id: string; p_role: string }; Returns: unknown };
      consultation_rooms_to_close: { Args: { p_limit: number }; Returns: string[] };
      consultation_state: { Args: { p_id: string; p_side: string }; Returns: Json };
      consultation_tally: { Args: { p_id: string }; Returns: Json };
      consultations_tick: { Args: Record<PropertyKey, never>; Returns: Json };
      create_dependent: {
        Args: {
          p_adult_permission?: boolean;
          p_consultation_language?: string;
          p_contact_phone?: string;
          p_date_of_birth: string;
          p_full_name: string;
          p_gender?: Database["public"]["Enums"]["profile_gender"];
          p_relationship: Database["public"]["Enums"]["profile_relationship"];
        };
        Returns: string;
      };
      create_partner_application: {
        Args: { p_type: Database["public"]["Enums"]["partner_type"] };
        Returns: string;
      };
      current_session_id: { Args: Record<PropertyKey, never>; Returns: string };
      current_staff_session_id: { Args: Record<PropertyKey, never>; Returns: string };
      deactivate_staff: { Args: { p_reason: string; p_user_id: string }; Returns: undefined };
      delete_doctor_review: { Args: { p_appointment: string }; Returns: undefined };
      delete_patient_address: { Args: { p_address_id: string }; Returns: undefined };
      dependent_cap: { Args: Record<PropertyKey, never>; Returns: number };
      directory_cities: {
        Args: { p_type: Database["public"]["Enums"]["partner_type"] };
        Returns: {
          city: string;
          listings: number;
        }[];
      };
      directory_city_key: { Args: { p_city: string }; Returns: string };
      directory_clinic_photo: { Args: { p_photo: string; p_reference: string }; Returns: Json };
      directory_doctor_city_keys: { Args: { p_doctor: string }; Returns: string[] };
      directory_doctor_photo: { Args: { p_reference: string }; Returns: Json };
      directory_doctor_reviews: { Args: { p_reference: string }; Returns: Json };
      directory_entry: { Args: { p_reference: string }; Returns: Json };
      directory_free_slots: {
        Args: {
          p_clinic_reference: string;
          p_days: number;
          p_doctor_reference: string;
          p_from: string;
        };
        Returns: Json;
      };
      directory_logo: { Args: { p_reference: string }; Returns: Json };
      directory_nearest: {
        Args: {
          p_lat: number;
          p_limit?: number;
          p_lng: number;
          p_type: Database["public"]["Enums"]["partner_type"];
        };
        Returns: Json;
      };
      directory_offers: { Args: { p_doctor_reference?: string }; Returns: Json };
      directory_online_doctors: { Args: { p_limit?: number; p_query?: string }; Returns: Json };
      directory_places: { Args: { p_reference: string }; Returns: Json };
      directory_public_fee: { Args: { p_doctor: string; p_link: string }; Returns: number };
      directory_row: { Args: { p_application: string; p_detail: boolean }; Returns: Json };
      directory_search: {
        Args: {
          p_after?: Json;
          p_city?: string;
          p_limit?: number;
          p_open_now?: boolean;
          p_pincode?: string;
          p_query?: string;
          p_type: Database["public"]["Enums"]["partner_type"];
        };
        Returns: Json;
      };
      directory_similar_doctors: { Args: { p_reference: string }; Returns: Json };
      discard_clinic_logo: { Args: { p_file: string; p_workspace: string }; Returns: undefined };
      discard_clinic_photo: { Args: { p_file: string; p_workspace: string }; Returns: undefined };
      discard_doctor_file: { Args: { p_file: string; p_workspace: string }; Returns: undefined };
      discard_partner_document: { Args: { p_id: string; p_reason?: string }; Returns: undefined };
      discard_shop_file: { Args: { p_id: string }; Returns: undefined };
      doctor_change_current: { Args: { p_application: string; p_kind: string }; Returns: Json };
      doctor_change_details: { Args: { p_kind: string; p_proposed: Json }; Returns: Json };
      doctor_change_ends_verification: {
        Args: { p_kind: string; p_previous: Json; p_proposed: Json };
        Returns: boolean;
      };
      doctor_change_normalise: { Args: { p_kind: string; p_proposed: Json }; Returns: Json };
      doctor_credentials_changed_since: {
        Args: { p_partner: string; p_since: string };
        Returns: boolean;
      };
      doctor_day_states: {
        Args: { p_days: number; p_doctor: string; p_from: string; p_link: string };
        Returns: Json;
      };
      doctor_document_verified: {
        Args: { p_application: string; p_doc_type: string };
        Returns: boolean;
      };
      doctor_education_json: { Args: { p_partner: string }; Returns: Json };
      doctor_entries_clean: { Args: { p_kind: string; p_value: Json }; Returns: Json };
      doctor_experience_json: { Args: { p_partner: string }; Returns: Json };
      doctor_fee_current: { Args: { p_doctor: string; p_link: string }; Returns: number };
      doctor_fee_outside: { Args: { p_amount: number }; Returns: boolean };
      doctor_file_in_use: { Args: { p_file: string }; Returns: boolean };
      doctor_free_slots: {
        Args: { p_days: number; p_doctor: string; p_from: string; p_link: string };
        Returns: {
          ends_at: string;
          starts_at: string;
        }[];
      };
      doctor_missing_checks: { Args: { p_application: string }; Returns: string[] };
      doctor_owner_lock: {
        Args: { p_workspace: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      doctor_owner_record: {
        Args: { p_workspace: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      doctor_photo_key: { Args: { p_partner: string }; Returns: string };
      doctor_photo_purgeable: { Args: { p_file: string }; Returns: boolean };
      doctor_place_unavailable: { Args: { p_doctor: string; p_link: string }; Returns: string };
      doctor_public_text: { Args: { p_hi: number; p_value: Json }; Returns: string };
      doctor_saved: { Args: { p_reference: string }; Returns: boolean };
      doctor_slot_ok: {
        Args: { p_doctor: string; p_link: string; p_starts_at: string };
        Returns: boolean;
      };
      doctor_slots: {
        Args: { p_days: number; p_doctor: string; p_from: string; p_link: string };
        Returns: {
          ends_at: string;
          slot: unknown;
          starts_at: string;
        }[];
      };
      doctor_slots_at: {
        Args: {
          p_days: number;
          p_doctor: string;
          p_from: string;
          p_link: string;
          p_notice: string;
        };
        Returns: {
          ends_at: string;
          slot: unknown;
          starts_at: string;
        }[];
      };
      doctor_slots_json: {
        Args: { p_days: number; p_doctor: string; p_from: string; p_link: string };
        Returns: Json;
      };
      doctor_staff_record: {
        Args: { p_partner: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      doctor_verification_current: {
        Args: { p_partner: string };
        Returns: {
          agreement_file_id: string | null;
          agreement_signed_on: string;
          agreement_version: string;
          checks: NonNullable<Json>;
          id: string;
          partner_id: string;
          revoke_reason: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          valid_until: string;
          verified_at: string;
          verified_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "doctor_verifications";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      doctor_verification_state: { Args: { p_partner: string }; Returns: Json };
      doctor_write_cap: { Args: { p_partner: string }; Returns: undefined };
      dsched_activate: { Args: { p_version: string }; Returns: undefined };
      dsched_cap: { Args: Record<PropertyKey, never>; Returns: undefined };
      dsched_check_input: {
        Args: { p_from: string; p_slot: number; p_week: Json };
        Returns: undefined;
      };
      dsched_clip: { Args: { p_outer: Json; p_week: Json }; Returns: Json };
      dsched_conflict: {
        Args: { p_doctor: string; p_from: string; p_link: string; p_week: Json };
        Returns: string;
      };
      dsched_hhmm: { Args: { p_minutes: number }; Returns: string };
      dsched_json: { Args: { p_id: string; p_stale?: boolean }; Returns: Json };
      dsched_leave_json: { Args: { p_doctor: string }; Returns: Json };
      dsched_link_json: { Args: { p_link: string }; Returns: Json };
      dsched_min: { Args: { p_time: string }; Returns: number };
      dsched_mode_ok: { Args: { p_doctor: string; p_online: boolean }; Returns: boolean };
      dsched_outside: { Args: { p_outer: Json; p_week: Json }; Returns: number };
      dsched_overlaps: { Args: { p_a: Json; p_b: Json }; Returns: boolean };
      dsched_place_json: { Args: { p_doctor: string; p_link: string }; Returns: Json };
      dsched_week_ok: { Args: { p_slot: number; p_week: Json }; Returns: boolean };
      dsched_week_today: { Args: { p_doctor: string; p_link: string }; Returns: Json };
      end_clinic_doctor_link: {
        Args: { p_id: string; p_reason: string; p_workspace: string };
        Returns: undefined;
      };
      end_shop_closure: { Args: { p_partner: string }; Returns: undefined };
      ensure_self_profile: { Args: { p_account: string }; Returns: undefined };
      finalize_clinic_logo: { Args: { p_file: string; p_workspace: string }; Returns: undefined };
      finalize_clinic_photo: { Args: { p_file: string; p_workspace: string }; Returns: undefined };
      finalize_doctor_file: { Args: { p_file: string; p_workspace: string }; Returns: undefined };
      finalize_partner_document: { Args: { p_id: string }; Returns: undefined };
      finalize_shop_file: { Args: { p_id: string }; Returns: undefined };
      finish_partner_signup: {
        Args: { p_full_name: string; p_source: Database["public"]["Enums"]["consent_source"] };
        Returns: undefined;
      };
      finish_signup: {
        Args: {
          p_full_name: string;
          p_marketing: boolean;
          p_source: Database["public"]["Enums"]["consent_source"];
        };
        Returns: undefined;
      };
      grant_staff_role: { Args: { p_role_key: string; p_user_id: string }; Returns: undefined };
      gstin_checksum_valid: { Args: { p_gstin: string }; Returns: boolean };
      has_current_consent: {
        Args: { p_type: Database["public"]["Enums"]["consent_type"]; p_user_id: string };
        Returns: boolean;
      };
      has_current_terms: { Args: { p_user_id: string }; Returns: boolean };
      has_permission: { Args: { p_permission: string }; Returns: boolean };
      has_role: { Args: { p_role: Database["public"]["Enums"]["app_role"] }; Returns: boolean };
      hold_clinic_slot: {
        Args: { p_clinic_reference: string; p_doctor_reference: string; p_starts_at: string };
        Returns: Json;
      };
      invite_staff: { Args: { p_email: string; p_role_keys: string[] }; Returns: string };
      is_active_super_admin: { Args: { p_user: string }; Returns: boolean };
      is_iso_date: { Args: { p_value: string }; Returns: boolean };
      is_partner_member: { Args: { p_partner: string; p_role: string }; Returns: boolean };
      ist_today: { Args: Record<PropertyKey, never>; Returns: string };
      leave_clinic: { Args: { p_workspace: string }; Returns: undefined };
      link_count: { Args: { p_partner: string; p_side: string }; Returns: number };
      link_doctor_ready: { Args: { p_doctor: string }; Returns: boolean };
      link_for_party: {
        Args: { p_id: string; p_workspace: string };
        Returns: {
          clinic_id: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          doctor_id: string;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          ended_side: string | null;
          id: string;
          requested_at: string;
          requested_by: string;
          requested_side: string;
          responded_at: string | null;
          responded_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "clinic_doctor_links";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      link_party: {
        Args: { p_workspace: string };
        Returns: {
          partner_id: string;
          side: string;
        }[];
      };
      link_staff_lock: {
        Args: { p_id: string };
        Returns: {
          clinic_id: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          doctor_id: string;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          ended_side: string | null;
          id: string;
          requested_at: string;
          requested_by: string;
          requested_side: string;
          responded_at: string | null;
          responded_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "clinic_doctor_links";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      link_write_cap: { Args: Record<PropertyKey, never>; Returns: undefined };
      mark_consultation_room_closed: { Args: { p_room: string }; Returns: undefined };
      mark_partner_notifications_read: {
        Args: { p_ids?: string[]; p_partner: string };
        Returns: undefined;
      };
      mark_patient_notifications_read: { Args: { p_ids?: string[] }; Returns: undefined };
      mark_staff_alerts_seen: { Args: Record<PropertyKey, never>; Returns: undefined };
      mark_workspace_notifications_read: {
        Args: { p_ids?: string[]; p_workspace: string };
        Returns: undefined;
      };
      move_clinic_photo: {
        Args: { p_direction: string; p_photo: string; p_workspace: string };
        Returns: undefined;
      };
      move_my_visit: {
        Args: {
          p_expected_discount_paise: number;
          p_expected_fee_paise: number;
          p_id: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      multirange_seconds: { Args: { p: unknown }; Returns: number };
      my_appointment_detail: { Args: { p_id: string }; Returns: Json };
      my_appointments: { Args: { p_tab: string }; Returns: Json };
      my_auth_state: { Args: Record<PropertyKey, never>; Returns: Json };
      my_clinic_appointments: {
        Args: { p_days: number; p_from: string; p_workspace: string };
        Returns: Json;
      };
      my_clinic_doctor_links: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_doctor_schedules: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_doctor_slots: {
        Args: { p_days: number; p_from: string; p_link: string; p_workspace: string };
        Returns: Json;
      };
      my_clinic_hours: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_logo_files: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_offers_unmarked: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_owner_transfer: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_photo_file: { Args: { p_photo: string; p_workspace: string }; Returns: Json };
      my_clinic_photos: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_profile: { Args: { p_workspace: string }; Returns: Json };
      my_clinic_statement: { Args: { p_id: string; p_workspace: string }; Returns: Json };
      my_clinic_statements: { Args: { p_workspace: string }; Returns: Json };
      my_confirmed_email: { Args: Record<PropertyKey, never>; Returns: string };
      my_consultation_ids: { Args: Record<PropertyKey, never>; Returns: string[] };
      my_consultations: { Args: Record<PropertyKey, never>; Returns: Json };
      my_doctor_appointments: {
        Args: { p_days: number; p_from: string; p_workspace: string };
        Returns: Json;
      };
      my_doctor_earnings: { Args: { p_workspace: string }; Returns: Json };
      my_doctor_photo_file: { Args: { p_pending?: boolean; p_workspace: string }; Returns: string };
      my_doctor_profile: { Args: { p_workspace: string }; Returns: Json };
      my_doctor_reviews: { Args: { p_workspace: string }; Returns: Json };
      my_doctor_schedules: { Args: { p_workspace: string }; Returns: Json };
      my_doctor_slots: {
        Args: { p_days: number; p_from: string; p_link: string; p_workspace: string };
        Returns: Json;
      };
      my_listing_status: { Args: { p_workspace: string }; Returns: Json };
      my_location_requests: { Args: { p_application: string }; Returns: Json };
      my_partner_notifications: {
        Args: { p_partner: string };
        Returns: {
          created_at: string;
          id: string;
          kind: string;
          params: Json;
          read_at: string;
        }[];
      };
      my_partner_state: { Args: Record<PropertyKey, never>; Returns: Json };
      my_partner_workspaces: {
        Args: Record<PropertyKey, never>;
        Returns: {
          application_id: string;
          display_name: string;
          effective_state: Database["public"]["Enums"]["partner_effective_state"];
          partner_type: Database["public"]["Enums"]["partner_type"];
          reference: string;
          workspace_id: string;
        }[];
      };
      my_patient_notifications: { Args: Record<PropertyKey, never>; Returns: Json };
      my_patient_unread_count: { Args: Record<PropertyKey, never>; Returns: number };
      my_reviews: { Args: { p_appointment?: string }; Returns: Json };
      my_saved_doctors: { Args: Record<PropertyKey, never>; Returns: Json };
      my_shop_dashboard: { Args: { p_partner: string }; Returns: Json };
      my_shop_hours: { Args: { p_partner: string }; Returns: Json };
      my_shop_logo_files: { Args: { p_partner: string }; Returns: Json };
      my_shop_profile: { Args: { p_partner: string }; Returns: Json };
      my_shop_shell: { Args: { p_partner: string }; Returns: Json };
      my_slot_hold: { Args: Record<PropertyKey, never>; Returns: Json };
      my_staff_alert_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          new_count: number;
          open_count: number;
        }[];
      };
      my_staff_alerts: {
        Args: { p_limit?: number };
        Returns: {
          change_kind: Database["public"]["Enums"]["shop_change_kind"];
          is_new: boolean;
          kind: string;
          partner_id: string;
          ref_id: string;
          reference: string;
          shop_name: string;
          since: string;
        }[];
      };
      my_staff_state: { Args: Record<PropertyKey, never>; Returns: Json };
      my_team_state: { Args: Record<PropertyKey, never>; Returns: Json };
      my_workspace_appointment: {
        Args: { p_reference: string; p_workspace: string };
        Returns: Json;
      };
      my_workspace_appointment_list: {
        Args: { p_from: string; p_view: string; p_workspace: string };
        Returns: Json;
      };
      my_workspace_consultations: { Args: { p_workspace: string }; Returns: Json };
      my_workspace_notifications: { Args: { p_workspace: string }; Returns: Json };
      normalise_person_name: { Args: { p_name: string }; Returns: string };
      offer_best_automatic: {
        Args: {
          p_account: string;
          p_fee: number;
          p_link: Omit<
            Database["public"]["Tables"]["clinic_doctor_links"]["Row"],
            Database["public"]["Tables"]["clinic_doctor_links"]["ComputedFields"]
          >;
        };
        Returns: {
          activated_at: string | null;
          amount_paise: number | null;
          applies_to: string;
          approved_by: string | null;
          budget_paise: number;
          cities: string[];
          clinic_budget_paise: number;
          clinics: string[];
          code: string | null;
          created_at: string;
          created_by: string;
          doctors: string[];
          edited_by: string[];
          ended_at: string | null;
          ends_at: string;
          first_visit_only: boolean;
          funded_by: string;
          id: string;
          kind: string;
          line_en: string | null;
          line_hi: string | null;
          max_discount_paise: number | null;
          max_uses: number;
          max_uses_per_account: number;
          min_fee_paise: number;
          name: string;
          on_site: boolean;
          percent_bps: number | null;
          reference: string;
          reject_reason: string | null;
          specialities: string[];
          starts_at: string;
          state: string;
          submitted_by: string | null;
          title_en: string;
          title_hi: string;
          updated_at: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "offers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      offer_committed: {
        Args: { p_clinic: string; p_except_account: string; p_offer: string };
        Returns: Record<string, unknown>;
      };
      offer_discount: {
        Args: {
          p_fee: number;
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: number;
      };
      offer_limit_refusal: {
        Args: {
          p_account: string;
          p_clinic: string;
          p_discount: number;
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: string;
      };
      offer_lock: {
        Args: { p_offer: string };
        Returns: {
          activated_at: string | null;
          amount_paise: number | null;
          applies_to: string;
          approved_by: string | null;
          budget_paise: number;
          cities: string[];
          clinic_budget_paise: number;
          clinics: string[];
          code: string | null;
          created_at: string;
          created_by: string;
          doctors: string[];
          edited_by: string[];
          ended_at: string | null;
          ends_at: string;
          first_visit_only: boolean;
          funded_by: string;
          id: string;
          kind: string;
          line_en: string | null;
          line_hi: string | null;
          max_discount_paise: number | null;
          max_uses: number;
          max_uses_per_account: number;
          min_fee_paise: number;
          name: string;
          on_site: boolean;
          percent_bps: number | null;
          reference: string;
          reject_reason: string | null;
          specialities: string[];
          starts_at: string;
          state: string;
          submitted_by: string | null;
          title_en: string;
          title_hi: string;
          updated_at: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "offers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      offer_needs_second: {
        Args: {
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      offer_own_clinic: { Args: { p_account: string; p_clinic: string }; Returns: boolean };
      offer_partner_ids: {
        Args: {
          p_field: string;
          p_type: Database["public"]["Enums"]["partner_type"];
          p_value: Json;
        };
        Returns: string[];
      };
      offer_person_refusal: {
        Args: {
          p_account: string;
          p_fee: number;
          p_link: Omit<
            Database["public"]["Tables"]["clinic_doctor_links"]["Row"],
            Database["public"]["Tables"]["clinic_doctor_links"]["ComputedFields"]
          >;
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: string;
      };
      offer_place_ok: {
        Args: {
          p_link: Omit<
            Database["public"]["Tables"]["clinic_doctor_links"]["Row"],
            Database["public"]["Tables"]["clinic_doctor_links"]["ComputedFields"]
          >;
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      offer_public_json: {
        Args: {
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: Json;
      };
      offer_running: {
        Args: {
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      offer_share_limit: { Args: { p_fee: number }; Returns: number };
      offer_staff_json: {
        Args: {
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: Json;
      };
      offer_start_check: {
        Args: {
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
        };
        Returns: undefined;
      };
      offer_words: { Args: { p_field: string; p_value: Json }; Returns: string[] };
      partner_allowed_transitions: {
        Args: { p_status: Database["public"]["Enums"]["partner_application_status"] };
        Returns: Database["public"]["Enums"]["partner_application_status"][];
      };
      partner_backfill_shop_records: { Args: Record<PropertyKey, never>; Returns: number };
      partner_create_clinic_record: { Args: { p_application: string }; Returns: string };
      partner_create_doctor_record: { Args: { p_application: string }; Returns: string };
      partner_create_shop_record: {
        Args: { p_application: string; p_via: string };
        Returns: string;
      };
      partner_doc_type_mimes: {
        Args: { p_doc_type: string; p_type: Database["public"]["Enums"]["partner_type"] };
        Returns: string[];
      };
      partner_document_readable: { Args: { p_name: string }; Returns: boolean };
      partner_document_reviewable: {
        Args: { p_action: string; p_application: string };
        Returns: {
          address_line1: string | null;
          address_line2: string | null;
          audit_flushed_at: string;
          audit_pending_fields: string[];
          business_email: string | null;
          business_mobile: string | null;
          business_name: string | null;
          city: string | null;
          contact_designation: string | null;
          contact_name: string | null;
          created_at: string;
          decision_reason: string | null;
          description: string | null;
          gstin: string | null;
          gstin_last4: string | null;
          id: string;
          landmark: string | null;
          location_confirmed_at: string | null;
          location_confirmed_by: string | null;
          location_lat: number | null;
          location_lng: number | null;
          owner_user_id: string;
          pan: string | null;
          pan_last4: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pincode: string | null;
          requested_capabilities: string[];
          review_round: number;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state_code: string | null;
          status: Database["public"]["Enums"]["partner_application_status"];
          submitted_at: string | null;
          type_details: NonNullable<Json>;
          updated_at: string;
          website: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "partner_applications";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      partner_document_staff_readable: { Args: { p_name: string }; Returns: boolean };
      partner_document_upload_allowed: { Args: { p_name: string }; Returns: boolean };
      partner_documents_missing: { Args: { p_application_id: string }; Returns: string[] };
      partner_effective_state: {
        Args: { p_partner: string };
        Returns: Database["public"]["Enums"]["partner_effective_state"];
      };
      partner_flush_section_audit: { Args: { p_application_id: string }; Returns: undefined };
      partner_insert_with_reference: {
        Args: {
          p_application: string;
          p_owner: string;
          p_type: Database["public"]["Enums"]["partner_type"];
        };
        Returns: string;
      };
      partner_listing_address: {
        Args: { p_application: string };
        Returns: {
          city: string;
          key: string;
          line: string;
          pincode: string;
        }[];
      };
      partner_listing_cap: { Args: Record<PropertyKey, never>; Returns: undefined };
      partner_listing_ensure: { Args: { p_application: string }; Returns: undefined };
      partner_listing_lock: {
        Args: { p_application: string };
        Returns: {
          application_id: string;
          created_at: string;
          hidden_at: string | null;
          hidden_by: string | null;
          hidden_reason: string | null;
          lat: number | null;
          lng: number | null;
          partner_id: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pin_address_key: string | null;
          pin_set_at: string | null;
          pin_set_by: string | null;
          pin_state: string;
          reference: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partner_listings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      partner_listing_name: { Args: { p_application: string }; Returns: string };
      partner_listing_pin_current: { Args: { p_application: string }; Returns: boolean };
      partner_listing_reasons: { Args: { p_application: string }; Returns: string[] };
      partner_listing_staff: {
        Args: { p_action: string; p_application: string };
        Returns: {
          application_id: string;
          created_at: string;
          hidden_at: string | null;
          hidden_by: string | null;
          hidden_reason: string | null;
          lat: number | null;
          lng: number | null;
          partner_id: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pin_address_key: string | null;
          pin_set_at: string | null;
          pin_set_by: string | null;
          pin_state: string;
          reference: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partner_listings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      partner_listing_staff_row: { Args: { p_application: string }; Returns: Json };
      partner_listing_take_pin: { Args: { p_application: string }; Returns: undefined };
      partner_location_owner: {
        Args: { p_application: string };
        Returns: {
          application_id: string;
          created_at: string;
          hidden_at: string | null;
          hidden_by: string | null;
          hidden_reason: string | null;
          lat: number | null;
          lng: number | null;
          partner_id: string | null;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pin_address_key: string | null;
          pin_set_at: string | null;
          pin_set_by: string | null;
          pin_state: string;
          reference: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partner_listings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      partner_lock: {
        Args: { p_partner: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      partner_missing_sections: { Args: { p_application_id: string }; Returns: string[] };
      partner_new_reference: {
        Args: { p_type: Database["public"]["Enums"]["partner_type"] };
        Returns: string;
      };
      partner_notify: {
        Args: {
          p_kind: Database["public"]["Enums"]["partner_notification_kind"];
          p_params?: Json;
          p_partner: string;
        };
        Returns: undefined;
      };
      partner_onboarding_open: { Args: Record<PropertyKey, never>; Returns: boolean };
      partner_permission_key: {
        Args: { p_action: string; p_type: Database["public"]["Enums"]["partner_type"] };
        Returns: string;
      };
      partner_review_target_valid: {
        Args: {
          p_application_id: string;
          p_key: string;
          p_type: Database["public"]["Enums"]["partner_review_target"];
        };
        Returns: boolean;
      };
      partner_staff_visible: {
        Args: {
          p_status: Database["public"]["Enums"]["partner_application_status"];
          p_submitted_at: string;
        };
        Returns: boolean;
      };
      partner_type_details_ok: {
        Args: {
          p_details: Json;
          p_strict: boolean;
          p_type: Database["public"]["Enums"]["partner_type"];
        };
        Returns: boolean;
      };
      partner_verified_on: { Args: { p_partner: string }; Returns: string };
      propose_doctor_schedule: {
        Args: {
          p_effective_from?: string;
          p_link: string;
          p_slot_minutes: number;
          p_week: Json;
          p_workspace: string;
        };
        Returns: Json;
      };
      purge_account_saved_and_reviews: { Args: { p_account: string }; Returns: undefined };
      raise_profile_error: { Args: { p_key: string }; Returns: undefined };
      rate_limit_hit: {
        Args: { p_key_hash: string; p_max: number; p_window_seconds: number };
        Returns: boolean;
      };
      rate_limit_reset: { Args: { p_key_hash: string }; Returns: undefined };
      rate_limits_cleanup: { Args: Record<PropertyKey, never>; Returns: number };
      reactivate_staff: { Args: { p_reason: string; p_user_id: string }; Returns: undefined };
      record_consent: { Args: { p_granted: boolean }; Returns: undefined };
      record_consultation_event: {
        Args: {
          p_connection: string;
          p_identity: string;
          p_occurred_at: string;
          p_provider_event_id: string;
          p_room: string;
          p_type: string;
        };
        Returns: Json;
      };
      record_sign_out_everywhere: { Args: Record<PropertyKey, never>; Returns: undefined };
      register_staff_session: {
        Args: { p_previous_session_id?: string; p_session_id: string; p_user_id: string };
        Returns: string;
      };
      remove_clinic_photo: { Args: { p_photo: string; p_workspace: string }; Returns: undefined };
      remove_clinic_special_day: {
        Args: { p_id: string; p_workspace: string };
        Returns: undefined;
      };
      remove_doctor_leave: { Args: { p_id: string; p_workspace: string }; Returns: undefined };
      remove_doctor_photo: { Args: { p_workspace: string }; Returns: undefined };
      remove_shop_special_day: { Args: { p_id: string; p_partner: string }; Returns: undefined };
      report_doctor_review: {
        Args: { p_code: string; p_id: string; p_version: number; p_workspace: string };
        Returns: undefined;
      };
      request_account_deletion: { Args: Record<PropertyKey, never>; Returns: string };
      request_clinic_change: {
        Args: { p_kind: string; p_proposed: Json; p_workspace: string };
        Returns: string;
      };
      request_clinic_doctor_link: {
        Args: { p_doctor_reference: string; p_registration_number: string; p_workspace: string };
        Returns: Json;
      };
      request_doctor_change: {
        Args: { p_file?: string; p_kind: string; p_proposed: Json; p_workspace: string };
        Returns: string;
      };
      request_doctor_clinic_link: {
        Args: { p_clinic_reference: string; p_workspace: string };
        Returns: Json;
      };
      request_location_change: {
        Args: {
          p_address_key: string;
          p_application: string;
          p_lat: number;
          p_lng: number;
          p_reason: string;
        };
        Returns: string;
      };
      request_shop_change: {
        Args: {
          p_file: string;
          p_kind: Database["public"]["Enums"]["shop_change_kind"];
          p_partner: string;
          p_proposed: Json;
          p_reason: string;
        };
        Returns: string;
      };
      reschedule_my_appointment: {
        Args: { p_expected_fee_paise: number; p_id: string; p_new_starts_at: string };
        Returns: Json;
      };
      respond_clinic_doctor_link: {
        Args: { p_accept: boolean; p_id: string; p_workspace: string };
        Returns: undefined;
      };
      respond_clinic_invite: { Args: { p_accept: boolean; p_member: string }; Returns: string };
      respond_clinic_owner_transfer: {
        Args: {
          p_accept: boolean;
          p_agreement_version: string;
          p_id: string;
          p_listing_version: string;
          p_workspace: string;
        };
        Returns: Json;
      };
      respond_doctor_schedule: {
        Args: { p_accept: boolean; p_reason?: string; p_version: string; p_workspace: string };
        Returns: Json;
      };
      restore_dependent: { Args: { p_profile_id: string }; Returns: undefined };
      review_conflict: { Args: { p_account: string; p_doctor: string }; Returns: boolean };
      review_first_name: { Args: { p_account: string }; Returns: string };
      review_month: { Args: { p_at: string }; Returns: string };
      review_partner_application: {
        Args: {
          p_decision: Database["public"]["Enums"]["partner_application_status"];
          p_id: string;
          p_internal_note?: string;
          p_items?: Json;
          p_reason: string;
        };
        Returns: undefined;
      };
      review_text_clean: { Args: { p_body: string }; Returns: string };
      review_until: {
        Args: { p_decided_at: string; p_starts_at: string; p_status: string };
        Returns: string;
      };
      revoke_staff_invitation: { Args: { p_id: string }; Returns: undefined };
      revoke_staff_role: {
        Args: { p_reason: string; p_role_key: string; p_user_id: string };
        Returns: undefined;
      };
      save_clinic_hours: {
        Args: { p_closure: Json; p_week: Json; p_workspace: string };
        Returns: undefined;
      };
      save_clinic_profile: { Args: { p_fields: Json; p_workspace: string }; Returns: undefined };
      save_clinic_special_day: {
        Args: {
          p_closed: boolean;
          p_date: string;
          p_id: string;
          p_intervals: Json;
          p_label: string;
          p_workspace: string;
        };
        Returns: string;
      };
      save_doctor: { Args: { p_reference: string }; Returns: undefined };
      save_doctor_online_schedule: {
        Args: {
          p_effective_from?: string;
          p_slot_minutes: number;
          p_week: Json;
          p_workspace: string;
        };
        Returns: Json;
      };
      save_doctor_profile: { Args: { p_fields: Json; p_workspace: string }; Returns: undefined };
      save_doctor_review: { Args: { p_appointment: string; p_body: string }; Returns: undefined };
      save_shop_hours: {
        Args: { p_closure: Json; p_partner: string; p_week: Json };
        Returns: undefined;
      };
      save_shop_special_day: {
        Args: {
          p_closed: boolean;
          p_date: string;
          p_id: string;
          p_intervals: Json;
          p_label: string;
          p_partner: string;
        };
        Returns: string;
      };
      self_profile_id: { Args: { p_account: string }; Returns: string };
      session_is_recent: { Args: Record<PropertyKey, never>; Returns: boolean };
      set_clinic_appointment_status: {
        Args: { p_code?: string; p_id: string; p_status: string; p_workspace: string };
        Returns: undefined;
      };
      set_clinic_doctor_visits: {
        Args: { p_link: string; p_off: boolean; p_workspace: string };
        Returns: Json;
      };
      set_clinic_offers: { Args: { p_on: boolean; p_workspace: string }; Returns: undefined };
      set_default_address: { Args: { p_address_id: string }; Returns: undefined };
      set_doctor_appointment_status: {
        Args: { p_code?: string; p_id: string; p_status: string; p_workspace: string };
        Returns: undefined;
      };
      set_doctor_fee: {
        Args: { p_amount_paise: number; p_link: string; p_workspace: string };
        Returns: Json;
      };
      set_shop_closure: {
        Args: { p_ends_on: string; p_note: string; p_partner: string; p_starts_on: string };
        Returns: undefined;
      };
      settlement_can_issue: { Args: { p_week_start: string }; Returns: boolean };
      settlement_check_week: { Args: { p_week_start: string }; Returns: undefined };
      settlement_compute: {
        Args: { p_week_start: string };
        Returns: {
          adjustments_paise: number;
          fees_paise: number;
          no_shows: number;
          offers_paise: number;
          partner_id: string;
          unmarked: number;
          unmarked_offers_paise: number;
          visits: number;
        }[];
      };
      settlement_fee: { Args: { p_bps: number; p_fees: number }; Returns: number };
      settlement_statement_json: { Args: { p_id: string }; Returns: Json };
      settlement_week_range: { Args: { p_week_start: string }; Returns: unknown };
      shop_apply_change: { Args: { p_request: string }; Returns: undefined };
      shop_audit: {
        Args: { p_action: string; p_metadata?: Json; p_partner: string };
        Returns: undefined;
      };
      shop_change_current: {
        Args: { p_kind: Database["public"]["Enums"]["shop_change_kind"]; p_partner: string };
        Returns: Json;
      };
      shop_change_normalise: {
        Args: {
          p_kind: Database["public"]["Enums"]["shop_change_kind"];
          p_partner: string;
          p_proposed: Json;
        };
        Returns: Json;
      };
      shop_changes_json: { Args: { p_partner: string }; Returns: Json };
      shop_checklist: { Args: { p_partner: string }; Returns: Json };
      shop_checklist_missing: { Args: { p_partner: string }; Returns: string[] };
      shop_closure_set_internal: {
        Args: { p_ends_on: string; p_note: string; p_partner: string; p_starts_on: string };
        Returns: string;
      };
      shop_current_closure: {
        Args: { p_partner: string };
        Returns: {
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          ended_by: string | null;
          ends_on: string | null;
          id: string;
          note: string | null;
          partner_id: string;
          starts_on: string;
        };
        SetofOptions: {
          from: "*";
          to: "shop_temporary_closures";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shop_current_week: { Args: { p_partner: string }; Returns: Json };
      shop_date_ist: { Args: { p_at: string }; Returns: string };
      shop_day_intervals: {
        Args: { p_day: string; p_partner: string };
        Returns: {
          intervals: Json;
          source: string;
        }[];
      };
      shop_escalation_reason: { Args: { p_reason: string }; Returns: string };
      shop_file_intact: { Args: { p_file: string }; Returns: boolean };
      shop_file_partner: { Args: { p_file: string }; Returns: string };
      shop_file_readable: { Args: { p_name: string }; Returns: boolean };
      shop_file_staff_readable: { Args: { p_name: string }; Returns: boolean };
      shop_file_upload_allowed: { Args: { p_name: string }; Returns: boolean };
      shop_hours_json: { Args: { p_partner: string }; Returns: Json };
      shop_intervals_ok: { Args: { p_intervals: Json; p_max: number }; Returns: boolean };
      shop_is_senior: { Args: Record<PropertyKey, never>; Returns: boolean };
      shop_latest_document: {
        Args: { p_application: string; p_doc_type: string };
        Returns: {
          application_id: string;
          created_at: string;
          declared_mime: string;
          declared_size: number;
          deleted_at: string | null;
          doc_type: string;
          id: string;
          owner_user_id: string;
          pending_expires_at: string;
          review_state: Database["public"]["Enums"]["partner_document_state"];
          size_bytes: number | null;
          storage_path: string;
          updated_at: string;
          uploaded_at: string | null;
          verified_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "partner_documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shop_licence_decidable: {
        Args: {
          p_kind: Database["public"]["Enums"]["shop_licence_kind"];
          p_partner: string;
          p_reason: string;
          p_reject: boolean;
        };
        Returns: string;
      };
      shop_licence_due_item: { Args: { p_partner: string }; Returns: Json };
      shop_licence_status: { Args: { p_expires_on: string }; Returns: string };
      shop_licence_value_error: {
        Args: {
          p_authority: string;
          p_expires_on: string;
          p_issued_on: string;
          p_kind: Database["public"]["Enums"]["shop_licence_kind"];
          p_number: string;
        };
        Returns: string;
      };
      shop_licences_json: { Args: { p_partner: string }; Returns: Json };
      shop_licences_staff_json: { Args: { p_partner: string }; Returns: Json };
      shop_like_prefix: { Args: { p_text: string }; Returns: string };
      shop_logo_staff_readable: { Args: { p_name: string }; Returns: boolean };
      shop_norm: { Args: { p_value: string }; Returns: string };
      shop_open_state: {
        Args: { p_at: string; p_partner: string };
        Returns: {
          is_open: boolean;
          source: string;
        }[];
      };
      shop_optional_reason: { Args: { p_reason: string }; Returns: string };
      shop_owner_access: {
        Args: { p_partner: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shop_owner_lock: {
        Args: { p_partner: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shop_owner_write_actions: { Args: Record<PropertyKey, never>; Returns: string[] };
      shop_owner_write_cap: { Args: { p_partner: string }; Returns: undefined };
      shop_parse_date: { Args: { p_field: string; p_value: Json }; Returns: string };
      shop_profile_json: { Args: { p_partner: string }; Returns: Json };
      shop_profile_value_error: {
        Args: {
          p_address_line1: string;
          p_address_line2: string;
          p_alternate_phone: string;
          p_business_email: string;
          p_city: string;
          p_description: string;
          p_display_name: string;
          p_landmark: string;
          p_pincode: string;
          p_primary_phone: string;
          p_state_code: string;
        };
        Returns: string;
      };
      shop_required_reason: { Args: { p_reason: string }; Returns: string };
      shop_senior_available: { Args: { p_except: string; p_partner: string }; Returns: boolean };
      shop_setting: { Args: { p_default: number; p_key: string }; Returns: number };
      shop_staff_decisions_cap: { Args: Record<PropertyKey, never>; Returns: undefined };
      shop_staff_name: { Args: { p_actor: string; p_owner: string }; Returns: Json };
      shop_staff_record: {
        Args: { p_partner: string; p_verb: string };
        Returns: {
          application_id: string;
          close_reason: string | null;
          closed_at: string | null;
          created_at: string;
          escalated_at: string | null;
          escalated_by: string | null;
          id: string;
          last_verified_at: string | null;
          owner_user_id: string;
          partner_type: Database["public"]["Enums"]["partner_type"];
          pause_reason: string | null;
          paused_at: string | null;
          paused_side: string | null;
          profile_state: Database["public"]["Enums"]["partner_profile_state"];
          reference: string;
          state_before_pause: Database["public"]["Enums"]["partner_profile_state"] | null;
          state_changed_at: string;
          state_reason: string | null;
          submitted_at: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "partners";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shop_time_ok: { Args: { p_is_close: boolean; p_value: string }; Returns: boolean };
      shop_week_ok: { Args: { p_max: number; p_week: Json }; Returns: boolean };
      slot_holds_cleanup: { Args: Record<PropertyKey, never>; Returns: number };
      staff_action_cap: {
        Args: { p_actions: string[]; p_default: number; p_setting: string };
        Returns: undefined;
      };
      staff_actions_last_hour: { Args: { p_actions: string[]; p_actor: string }; Returns: number };
      staff_authorised: { Args: Record<PropertyKey, never>; Returns: boolean };
      staff_cap_lock: { Args: Record<PropertyKey, never>; Returns: undefined };
      staff_change_actions: { Args: Record<PropertyKey, never>; Returns: string[] };
      staff_change_prelude: {
        Args: { p_actions: string[]; p_cap_default: number; p_cap_key: string };
        Returns: string;
      };
      staff_holds_powerful_role: { Args: { p_user: string }; Returns: boolean };
      staff_lock: { Args: Record<PropertyKey, never>; Returns: undefined };
      staff_login_allowed: { Args: { p_email: string }; Returns: boolean };
      staff_opened_file: { Args: { p_file: string }; Returns: boolean };
      staff_reason_ok: { Args: { p_reason: string }; Returns: boolean };
      staff_record_usable: { Args: { p_user: string }; Returns: boolean };
      staff_require: { Args: { p_permission: string }; Returns: undefined };
      staff_role_is_powerful: { Args: { p_role: string }; Returns: boolean };
      staff_roles_json: { Args: { p_user: string }; Returns: Json };
      staff_setting: { Args: { p_default: number; p_key: string }; Returns: number };
      staff_would_remove_last_super_admin: { Args: { p_target: string }; Returns: boolean };
      start_clinic_logo: {
        Args: { p_mime: string; p_size: number; p_workspace: string };
        Returns: Json;
      };
      start_clinic_photo: {
        Args: { p_confirmed: boolean; p_size: number; p_workspace: string };
        Returns: Json;
      };
      start_doctor_file: {
        Args: { p_mime: string; p_purpose: string; p_size: number; p_workspace: string };
        Returns: Json;
      };
      start_partner_document: {
        Args: { p_application: string; p_doc_type: string; p_mime: string; p_size: number };
        Returns: Json;
      };
      start_shop_file: {
        Args: {
          p_mime: string;
          p_partner: string;
          p_purpose: Database["public"]["Enums"]["shop_file_purpose"];
          p_size: number;
        };
        Returns: Json;
      };
      step_up_needed: {
        Args: { p_cleared: string; p_last_seen_at: string; p_session: string };
        Returns: boolean;
      };
      submit_clinic_profile: { Args: { p_workspace: string }; Returns: undefined };
      submit_doctor_agreement: {
        Args: { p_file: string; p_workspace: string };
        Returns: undefined;
      };
      submit_partner_application: {
        Args: { p_agreement_version: string; p_id: string; p_listing_version: string };
        Returns: undefined;
      };
      submit_shop_profile: { Args: { p_partner: string }; Returns: undefined };
      touch_last_seen: { Args: Record<PropertyKey, never>; Returns: string };
      unconfirmed_users_older_than: { Args: { p_age: string }; Returns: string[] };
      unsave_doctor: { Args: { p_reference: string }; Returns: undefined };
      update_patient_profile: {
        Args: {
          p_adult_permission?: boolean;
          p_clear?: string[];
          p_consultation_language?: string;
          p_contact_phone?: string;
          p_date_of_birth?: string;
          p_full_name?: string;
          p_gender?: Database["public"]["Enums"]["profile_gender"];
          p_profile_id: string;
        };
        Returns: undefined;
      };
      update_shop_details: {
        Args: {
          p_alternate_phone: string;
          p_business_email: string;
          p_description: string;
          p_partner: string;
        };
        Returns: undefined;
      };
      upsert_patient_address: {
        Args: {
          p_address_id?: string;
          p_city: string;
          p_clear?: string[];
          p_label: string;
          p_landmark?: string;
          p_latitude?: number;
          p_line1: string;
          p_line2?: string;
          p_longitude?: number;
          p_pincode: string;
          p_profile_id: string;
          p_state: string;
        };
        Returns: string;
      };
      verified_email: { Args: Record<PropertyKey, never>; Returns: string };
      visit_lines: {
        Args: {
          p_fee: number;
          p_offer: Omit<
            Database["public"]["Tables"]["offers"]["Row"],
            Database["public"]["Tables"]["offers"]["ComputedFields"]
          >;
          p_refused: string;
          p_reserved: boolean;
        };
        Returns: Json;
      };
      visit_move_internal: {
        Args: {
          p_expected_discount: number;
          p_expected_fee_paise: number;
          p_id: string;
          p_new_starts_at: string;
        };
        Returns: Json;
      };
      visit_offers: {
        Args: { p_clinic_reference: string; p_doctor_reference: string };
        Returns: Json;
      };
      visit_price_json: { Args: { p_appointment: string }; Returns: Json };
      withdraw_clinic_change: { Args: { p_id: string; p_workspace: string }; Returns: undefined };
      withdraw_clinic_doctor_link: {
        Args: { p_id: string; p_workspace: string };
        Returns: undefined;
      };
      withdraw_doctor_change: { Args: { p_id: string; p_workspace: string }; Returns: undefined };
      withdraw_doctor_schedule: {
        Args: { p_version: string; p_workspace: string };
        Returns: undefined;
      };
      withdraw_location_request: { Args: { p_id: string }; Returns: undefined };
      withdraw_partner_application: { Args: { p_id: string }; Returns: undefined };
      withdraw_shop_change: { Args: { p_id: string }; Returns: undefined };
      write_audit: {
        Args: {
          p_action: string;
          p_actor_id: string;
          p_metadata?: Json;
          p_subject_id: string;
          p_subject_type: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      app_role:
        | "patient"
        | "clinic_admin"
        | "clinic_staff"
        | "doctor"
        | "pharmacy_staff"
        | "shop_partner"
        | "delivery_partner"
        | "support"
        | "admin"
        | "partner"
        | "partner_reviewer";
      consent_source: "phone" | "email" | "google" | "profile" | "partner_onboarding";
      consent_type: "terms_privacy" | "marketing" | "partner_agreement" | "partner_listing";
      partner_application_status:
        | "draft"
        | "submitted"
        | "under_review"
        | "needs_changes"
        | "approved"
        | "rejected"
        | "suspended";
      partner_document_state: "pending_check" | "uploaded" | "needs_replacement";
      partner_effective_state:
        "draft" | "in_review" | "changes_requested" | "approved" | "paused" | "suspended";
      partner_notification_kind:
        | "profile_approved"
        | "profile_changes_requested"
        | "profile_paused"
        | "profile_resumed"
        | "change_approved"
        | "change_rejected"
        | "change_escalated"
        | "profile_escalated"
        | "licence_verified"
        | "licence_rejected"
        | "location_approved"
        | "location_rejected"
        | "appointment_booked"
        | "appointment_moved"
        | "appointment_cancelled"
        | "appointment_attention"
        | "clinic_paused"
        | "clinic_resumed"
        | "clinic_closed"
        | "clinic_reopened"
        | "owner_transfer_proposed"
        | "owner_transfer_done"
        | "owner_transfer_declined"
        | "clinic_photo_hidden"
        | "clinic_custom_tag_removed";
      partner_profile_state: "draft" | "in_review" | "changes_requested" | "approved" | "paused";
      partner_review_target: "section" | "document";
      partner_type: "shop" | "clinic" | "independent_doctor";
      profile_access_role: "owner";
      profile_capability: "read" | "manage" | "book" | "view_records";
      profile_gender: "female" | "male" | "other" | "prefer_not_to_say";
      profile_relationship:
        "self" | "child" | "parent" | "spouse" | "sibling" | "grandparent" | "other";
      shop_change_kind:
        | "display_name"
        | "primary_phone"
        | "logo"
        | "address"
        | "drug_licence"
        | "shop_registration";
      shop_change_status: "pending" | "approved" | "rejected" | "withdrawn";
      shop_file_purpose:
        | "logo"
        | "licence"
        | "address_proof"
        | "credential_proof"
        | "agreement"
        | "clinic_photo"
        | "doctor_photo";
      shop_licence_kind: "drug_licence" | "shop_registration";
      staff_status: "active" | "deactivated";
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
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: [
        "patient",
        "clinic_admin",
        "clinic_staff",
        "doctor",
        "pharmacy_staff",
        "shop_partner",
        "delivery_partner",
        "support",
        "admin",
        "partner",
        "partner_reviewer",
      ],
      consent_source: ["phone", "email", "google", "profile", "partner_onboarding"],
      consent_type: ["terms_privacy", "marketing", "partner_agreement", "partner_listing"],
      partner_application_status: [
        "draft",
        "submitted",
        "under_review",
        "needs_changes",
        "approved",
        "rejected",
        "suspended",
      ],
      partner_document_state: ["pending_check", "uploaded", "needs_replacement"],
      partner_effective_state: [
        "draft",
        "in_review",
        "changes_requested",
        "approved",
        "paused",
        "suspended",
      ],
      partner_notification_kind: [
        "profile_approved",
        "profile_changes_requested",
        "profile_paused",
        "profile_resumed",
        "change_approved",
        "change_rejected",
        "change_escalated",
        "profile_escalated",
        "licence_verified",
        "licence_rejected",
        "location_approved",
        "location_rejected",
        "appointment_booked",
        "appointment_moved",
        "appointment_cancelled",
        "appointment_attention",
        "clinic_paused",
        "clinic_resumed",
        "clinic_closed",
        "clinic_reopened",
        "owner_transfer_proposed",
        "owner_transfer_done",
        "owner_transfer_declined",
        "clinic_photo_hidden",
        "clinic_custom_tag_removed",
      ],
      partner_profile_state: ["draft", "in_review", "changes_requested", "approved", "paused"],
      partner_review_target: ["section", "document"],
      partner_type: ["shop", "clinic", "independent_doctor"],
      profile_access_role: ["owner"],
      profile_capability: ["read", "manage", "book", "view_records"],
      profile_gender: ["female", "male", "other", "prefer_not_to_say"],
      profile_relationship: [
        "self",
        "child",
        "parent",
        "spouse",
        "sibling",
        "grandparent",
        "other",
      ],
      shop_change_kind: [
        "display_name",
        "primary_phone",
        "logo",
        "address",
        "drug_licence",
        "shop_registration",
      ],
      shop_change_status: ["pending", "approved", "rejected", "withdrawn"],
      shop_file_purpose: [
        "logo",
        "licence",
        "address_proof",
        "credential_proof",
        "agreement",
        "clinic_photo",
        "doctor_photo",
      ],
      shop_licence_kind: ["drug_licence", "shop_registration"],
      staff_status: ["active", "deactivated"],
    },
  },
} as const;
