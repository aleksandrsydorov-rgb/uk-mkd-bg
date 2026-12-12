export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      announcements: {
        Row: {
          id: number;
          created_at: string;
          title: string | null;
          body: string | null;
          created_by: string | null;
          attachment_path: string | null;
          attachment_name: string | null;
          attachment_mime: string | null;
          attachment_size: number | null;
          guest_visible: boolean;
          archived_at: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          title?: string | null;
          body?: string | null;
          created_by?: string | null;
          attachment_path?: string | null;
          attachment_name?: string | null;
          attachment_mime?: string | null;
          attachment_size?: number | null;
          guest_visible?: boolean;
          archived_at?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          title?: string | null;
          body?: string | null;
          created_by?: string | null;
          attachment_path?: string | null;
          attachment_name?: string | null;
          attachment_mime?: string | null;
          attachment_size?: number | null;
          guest_visible?: boolean;
          archived_at?: string | null;
        };
        Relationships: [];
      };
      announcement_reads: {
        Row: {
          announcement_id: number;
          user_id: string;
          read_at: string;
        };
        Insert: {
          announcement_id: number;
          user_id: string;
          read_at?: string;
        };
        Update: {
          announcement_id?: number;
          user_id?: string;
          read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'announcement_reads_announcement_id_fkey';
            columns: ['announcement_id'];
            isOneToOne: false;
            referencedRelation: 'announcements';
            referencedColumns: ['id'];
          },
        ];
      };
      apartment_guests: {
        Row: {
          id: number;
          created_at?: string;
          property_id: number;
          first_name: string;
          last_name: string;
          middle_name: string | null;
          birth_year: number | null;
          is_child: boolean;
          check_in: string | null;
          check_out: string | null;
          is_permanent: boolean | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id: number;
          first_name: string;
          last_name: string;
          middle_name?: string | null;
          birth_year?: number | null;
          is_child?: boolean;
          check_in?: string | null;
          check_out?: string | null;
          is_permanent?: boolean | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number;
          first_name?: string;
          last_name?: string;
          middle_name?: string | null;
          birth_year?: number | null;
          is_child?: boolean;
          check_in?: string | null;
          check_out?: string | null;
          is_permanent?: boolean | null;
        };
        Relationships: [];
      };
      chat_messages: {
        Row: {
          id: number;
          created_at: string;
          property_id: number;
          sender: string;
          message: string;
          read_by_uk: boolean;
          read_by_owner: boolean;
          photo_url: string | null;
          file_name: string | null;
          guest_access_id: string | null;
          sender_email: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id: number;
          sender: string;
          message: string;
          read_by_uk?: boolean;
          read_by_owner?: boolean;
          photo_url?: string | null;
          file_name?: string | null;
          guest_access_id?: string | null;
          sender_email?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number;
          sender?: string;
          message?: string;
          read_by_uk?: boolean;
          read_by_owner?: boolean;
          photo_url?: string | null;
          file_name?: string | null;
          guest_access_id?: string | null;
          sender_email?: string | null;
        };
        Relationships: [];
      };
      meter_readings: {
        Row: {
          id: number;
          created_at: string;
          property_id: number | null;
          meter_type: string | null;
          value: number | null;
          reading_date: string | null;
          submitted_by: string | null;
          meter_serial_number: string | null;
          submitted_source: string | null;
          idempotency_key: string | null;
          electricity_meter_id: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id?: number | null;
          meter_type?: string | null;
          value?: number | null;
          reading_date?: string | null;
          submitted_by?: string | null;
          meter_serial_number?: string | null;
          submitted_source?: string | null;
          idempotency_key?: string | null;
          electricity_meter_id?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number | null;
          meter_type?: string | null;
          value?: number | null;
          reading_date?: string | null;
          submitted_by?: string | null;
          meter_serial_number?: string | null;
          submitted_source?: string | null;
          idempotency_key?: string | null;
          electricity_meter_id?: string | null;
        };
        Relationships: [];
      };
      n525_commands: {
        Row: {
          id: number;
          created_at: string;
          status: string | null;
          user_id: string | null;
          command_text: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          status?: string | null;
          user_id?: string | null;
          command_text?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          status?: string | null;
          user_id?: string | null;
          command_text?: string | null;
        };
        Relationships: [];
      };
      ownership_tariff_transitions: {
        Row: {
          id: number;
          property_id: number;
          transfer_id: number | null;
          subject_before: string;
          subject_after: string;
          legal_effective_date: string | null;
          system_approval_at: string;
          support_tariff_version_before: string | null;
          support_tariff_version_after: string | null;
          capital_tariff_version_before: string | null;
          capital_tariff_version_after: string | null;
          historic_assessments_untouched: boolean;
          note: string | null;
          created_at: string;
          created_by_email: string | null;
        };
        Insert: {
          id?: number;
          property_id: number;
          transfer_id?: number | null;
          subject_before: string;
          subject_after: string;
          legal_effective_date?: string | null;
          system_approval_at?: string;
          support_tariff_version_before?: string | null;
          support_tariff_version_after?: string | null;
          capital_tariff_version_before?: string | null;
          capital_tariff_version_after?: string | null;
          historic_assessments_untouched?: boolean;
          note?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Update: {
          id?: number;
          property_id?: number;
          transfer_id?: number | null;
          subject_before?: string;
          subject_after?: string;
          legal_effective_date?: string | null;
          system_approval_at?: string;
          support_tariff_version_before?: string | null;
          support_tariff_version_after?: string | null;
          capital_tariff_version_before?: string | null;
          capital_tariff_version_after?: string | null;
          historic_assessments_untouched?: boolean;
          note?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Relationships: [];
      };
      owner_transfers: {
        Row: {
          id: number;
          created_at: string;
          property_id: number;
          from_owner_name: string | null;
          from_owner_email: string | null;
          from_owner_phone: string | null;
          to_owner_name: string;
          to_owner_email: string;
          to_owner_phone: string | null;
          note: string | null;
          status: string;
          decided_at: string | null;
          decided_by: string | null;
          reject_reason: string | null;
          change_kind: string;
          change_reason: string | null;
          initiated_by: string;
          document_type: string | null;
          document_number: string | null;
          document_date: string | null;
          supporting_document_path: string | null;
          supporting_document_mime: string | null;
          legal_effective_date: string | null;
          baseline_owners: Json | null;
          baseline_roster_hash: string | null;
          target_owners: Json | null;
          submitted_by_email: string | null;
          cancelled_at: string | null;
          cancelled_by_email: string | null;
          corrects_transfer_id: number | null;
          debt_check_result: Json | null;
          debt_gate_applied: boolean;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id: number;
          from_owner_name?: string | null;
          from_owner_email?: string | null;
          from_owner_phone?: string | null;
          to_owner_name: string;
          to_owner_email: string;
          to_owner_phone?: string | null;
          note?: string | null;
          status?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          reject_reason?: string | null;
          change_kind?: string;
          change_reason?: string | null;
          initiated_by?: string;
          document_type?: string | null;
          document_number?: string | null;
          document_date?: string | null;
          supporting_document_path?: string | null;
          supporting_document_mime?: string | null;
          legal_effective_date?: string | null;
          baseline_owners?: Json | null;
          baseline_roster_hash?: string | null;
          target_owners?: Json | null;
          submitted_by_email?: string | null;
          cancelled_at?: string | null;
          cancelled_by_email?: string | null;
          corrects_transfer_id?: number | null;
          debt_check_result?: Json | null;
          debt_gate_applied?: boolean;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number;
          from_owner_name?: string | null;
          from_owner_email?: string | null;
          from_owner_phone?: string | null;
          to_owner_name?: string;
          to_owner_email?: string;
          to_owner_phone?: string | null;
          note?: string | null;
          status?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          reject_reason?: string | null;
          change_kind?: string;
          change_reason?: string | null;
          initiated_by?: string;
          document_type?: string | null;
          document_number?: string | null;
          document_date?: string | null;
          supporting_document_path?: string | null;
          supporting_document_mime?: string | null;
          legal_effective_date?: string | null;
          baseline_owners?: Json | null;
          baseline_roster_hash?: string | null;
          target_owners?: Json | null;
          submitted_by_email?: string | null;
          cancelled_at?: string | null;
          cancelled_by_email?: string | null;
          corrects_transfer_id?: number | null;
          debt_check_result?: Json | null;
          debt_gate_applied?: boolean;
        };
        Relationships: [];
      };
      ownership_change_settings: {
        Row: {
          id: number;
          ordinary_debt_gate_enabled: boolean;
          email_provider_configured: boolean;
          updated_at: string;
          updated_by_email: string | null;
        };
        Insert: {
          id?: number;
          ordinary_debt_gate_enabled?: boolean;
          email_provider_configured?: boolean;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Update: {
          id?: number;
          ordinary_debt_gate_enabled?: boolean;
          email_provider_configured?: boolean;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Relationships: [];
      };
      ownership_change_notifications: {
        Row: {
          id: number;
          transfer_id: number | null;
          property_id: number;
          event_kind: string;
          recipient_email: string;
          recipient_role: string;
          in_app_delivered: boolean;
          email_attempted: boolean;
          email_delivered: boolean;
          email_skip_reason: string | null;
          payload: Json;
          created_at: string;
        };
        Insert: {
          id?: number;
          transfer_id?: number | null;
          property_id: number;
          event_kind: string;
          recipient_email: string;
          recipient_role?: string;
          in_app_delivered?: boolean;
          email_attempted?: boolean;
          email_delivered?: boolean;
          email_skip_reason?: string | null;
          payload?: Json;
          created_at?: string;
        };
        Update: {
          id?: number;
          transfer_id?: number | null;
          property_id?: number;
          event_kind?: string;
          recipient_email?: string;
          recipient_role?: string;
          in_app_delivered?: boolean;
          email_attempted?: boolean;
          email_delivered?: boolean;
          email_skip_reason?: string | null;
          payload?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      ownership_admin_corrections: {
        Row: {
          id: number;
          property_id: number;
          reason: string;
          evidence_document_path: string | null;
          evidence_note: string | null;
          before_owners: Json;
          after_owners: Json;
          created_at: string;
          created_by_email: string;
          book_result: Json | null;
        };
        Insert: {
          id?: number;
          property_id: number;
          reason: string;
          evidence_document_path?: string | null;
          evidence_note?: string | null;
          before_owners: Json;
          after_owners: Json;
          created_at?: string;
          created_by_email: string;
          book_result?: Json | null;
        };
        Update: {
          id?: number;
          property_id?: number;
          reason?: string;
          evidence_document_path?: string | null;
          evidence_note?: string | null;
          before_owners?: Json;
          after_owners?: Json;
          created_at?: string;
          created_by_email?: string;
          book_result?: Json | null;
        };
        Relationships: [];
      };
      ownership_inherited_liabilities: {
        Row: {
          id: number;
          property_id: number;
          transfer_id: number | null;
          heir_email: string | null;
          heir_name: string | null;
          amount_eur: number;
          basis_document_type: string;
          basis_document_number: string;
          basis_document_date: string;
          note: string | null;
          created_at: string;
          created_by_email: string;
          obligation_ref: string | null;
          accepted_status: string;
          inventory_limited: boolean;
          decision_document_ref: string | null;
          confirmed_at: string | null;
          confirmed_by_email: string | null;
        };
        Insert: {
          id?: number;
          property_id: number;
          transfer_id?: number | null;
          heir_email?: string | null;
          heir_name?: string | null;
          amount_eur: number;
          basis_document_type: string;
          basis_document_number: string;
          basis_document_date: string;
          note?: string | null;
          created_at?: string;
          created_by_email: string;
          obligation_ref?: string | null;
          accepted_status?: string;
          inventory_limited?: boolean;
          decision_document_ref?: string | null;
          confirmed_at?: string | null;
          confirmed_by_email?: string | null;
        };
        Update: {
          id?: number;
          property_id?: number;
          transfer_id?: number | null;
          heir_email?: string | null;
          heir_name?: string | null;
          amount_eur?: number;
          basis_document_type?: string;
          basis_document_number?: string;
          basis_document_date?: string;
          note?: string | null;
          created_at?: string;
          created_by_email?: string;
          obligation_ref?: string | null;
          accepted_status?: string;
          inventory_limited?: boolean;
          decision_document_ref?: string | null;
          confirmed_at?: string | null;
          confirmed_by_email?: string | null;
        };
        Relationships: [];
      };
      legal_entity_representatives: {
        Row: {
          id: number;
          property_id: number;
          registry_people_id: number;
          representative_name: string;
          representative_email: string;
          document_type: string | null;
          document_number: string | null;
          document_date: string | null;
          supporting_document_path: string | null;
          valid_from: string;
          valid_until: string | null;
          created_at: string;
          created_by_email: string | null;
          note: string | null;
        };
        Insert: {
          id?: number;
          property_id: number;
          registry_people_id: number;
          representative_name: string;
          representative_email: string;
          document_type?: string | null;
          document_number?: string | null;
          document_date?: string | null;
          supporting_document_path?: string | null;
          valid_from?: string;
          valid_until?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          note?: string | null;
        };
        Update: {
          id?: number;
          property_id?: number;
          registry_people_id?: number;
          representative_name?: string;
          representative_email?: string;
          document_type?: string | null;
          document_number?: string | null;
          document_date?: string | null;
          supporting_document_path?: string | null;
          valid_from?: string;
          valid_until?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          note?: string | null;
        };
        Relationships: [];
      };
      property_book_extracts: {
        Row: {
          id: number;
          extract_number: string;
          property_id: number;
          generated_at: string;
          generated_by_email: string;
          locale: string;
          extract_kind: string;
          is_signed: boolean;
          is_informational: boolean;
          content_sha256: string;
          content_html: string;
          storage_path: string | null;
          linked_group_id: string;
          excludes_restricted_personal_data: boolean;
          book_snapshot: Json;
          certified_request_status: string | null;
          note: string | null;
          pdf_sha256: string | null;
          building_document_id: string | null;
          has_pdf: boolean;
          pdf_attached_at: string | null;
        };
        Insert: {
          id?: number;
          extract_number: string;
          property_id: number;
          generated_at?: string;
          generated_by_email: string;
          locale?: string;
          extract_kind?: string;
          is_signed?: boolean;
          is_informational?: boolean;
          content_sha256: string;
          content_html: string;
          storage_path?: string | null;
          linked_group_id?: string;
          excludes_restricted_personal_data?: boolean;
          book_snapshot: Json;
          certified_request_status?: string | null;
          note?: string | null;
          pdf_sha256?: string | null;
          building_document_id?: string | null;
          has_pdf?: boolean;
          pdf_attached_at?: string | null;
        };
        Update: {
          id?: number;
          extract_number?: string;
          property_id?: number;
          generated_at?: string;
          generated_by_email?: string;
          locale?: string;
          extract_kind?: string;
          is_signed?: boolean;
          is_informational?: boolean;
          content_sha256?: string;
          content_html?: string;
          storage_path?: string | null;
          linked_group_id?: string;
          excludes_restricted_personal_data?: boolean;
          book_snapshot?: Json;
          certified_request_status?: string | null;
          note?: string | null;
          pdf_sha256?: string | null;
          building_document_id?: string | null;
          has_pdf?: boolean;
          pdf_attached_at?: string | null;
        };
        Relationships: [];
      };
      poll_options: {
        Row: {
          id: number;
          poll_id: number;
          label: string;
          sort_order: number;
        };
        Insert: {
          id?: number;
          poll_id: number;
          label: string;
          sort_order?: number;
        };
        Update: {
          id?: number;
          poll_id?: number;
          label?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      poll_suggestions: {
        Row: {
          id: number;
          created_at: string;
          property_id: number;
          category: string;
          title: string;
          body: string | null;
          status: string;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id: number;
          category?: string;
          title: string;
          body?: string | null;
          status?: string;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number;
          category?: string;
          title?: string;
          body?: string | null;
          status?: string;
        };
        Relationships: [];
      };
      poll_vote_history: {
        Row: {
          id: number;
          created_at: string;
          poll_id: number;
          option_id: number;
          property_id: number;
          weight: number | null;
          registry_people_id: number | null;
          exclusion_reason: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          poll_id: number;
          option_id: number;
          property_id: number;
          weight?: number | null;
          registry_people_id?: number | null;
          exclusion_reason?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          poll_id?: number;
          option_id?: number;
          property_id?: number;
          weight?: number | null;
          registry_people_id?: number | null;
          exclusion_reason?: string | null;
        };
        Relationships: [];
      };
      poll_votes: {
        Row: {
          id: number;
          created_at: string;
          poll_id: number;
          option_id: number;
          property_id: number;
          registry_people_id: number | null;
          weight: number | null;
          exclusion_reason: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          poll_id: number;
          option_id: number;
          property_id: number;
          registry_people_id?: number | null;
          weight?: number | null;
          exclusion_reason?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          poll_id?: number;
          option_id?: number;
          property_id?: number;
          registry_people_id?: number | null;
          weight?: number | null;
          exclusion_reason?: string | null;
        };
        Relationships: [];
      };
      polls: {
        Row: {
          id: number;
          created_at: string;
          title: string;
          body: string | null;
          category: string;
          status: string;
          deadline: string | null;
          created_by: string | null;
          photo_url: string | null;
          attachments: Json;
          budget_eur: number | null;
          voting_starts: string | null;
          result: string;
          result_option_id: number | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          title: string;
          body?: string | null;
          category?: string;
          status?: string;
          deadline?: string | null;
          created_by?: string | null;
          photo_url?: string | null;
          attachments?: Json;
          budget_eur?: number | null;
          voting_starts?: string | null;
          result?: string;
          result_option_id?: number | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          title?: string;
          body?: string | null;
          category?: string;
          status?: string;
          deadline?: string | null;
          created_by?: string | null;
          photo_url?: string | null;
          attachments?: Json;
          budget_eur?: number | null;
          voting_starts?: string | null;
          result?: string;
          result_option_id?: number | null;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          id: number;
          created_at: string;
          apartment_number: string;
          floor: number | null;
          section_code: string | null;
          block_code: string | null;
          area_sqm: number | null;
          living_area_sqm: number | null;
          status: string | null;
          owner_name: string | null;
          owner_phone: string | null;
          owner_email: string | null;
          debt: number | null;
          overpayment: number | null;
          electricity_meter_number: string | null;
          occupancy_status: string | null;
          pet_info: string | null;
          owner_type: string | null;
          company_name: string | null;
          occupant_kind: string | null;
          occupant_name: string | null;
          occupant_phone: string | null;
          occupant_email: string | null;
          occupant_from: string | null;
          occupant_until: string | null;
          purpose: string | null;
          ideal_parts_percent: number | null;
          ideal_parts_source: string | null;
          ideal_parts_note: string | null;
          ideal_parts_meeting_ref: string | null;
          owner_user_management_agreement: string | null;
          ownership_type: string | null;
          archived_at: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          apartment_number?: string;
          floor?: number | null;
          section_code?: string | null;
          block_code?: string | null;
          area_sqm?: number | null;
          living_area_sqm?: number | null;
          status?: string | null;
          owner_name?: string | null;
          owner_phone?: string | null;
          owner_email?: string | null;
          debt?: number | null;
          overpayment?: number | null;
          electricity_meter_number?: string | null;
          occupancy_status?: string | null;
          pet_info?: string | null;
          owner_type?: string | null;
          company_name?: string | null;
          occupant_kind?: string | null;
          occupant_name?: string | null;
          occupant_phone?: string | null;
          occupant_email?: string | null;
          occupant_from?: string | null;
          occupant_until?: string | null;
          purpose?: string | null;
          ideal_parts_percent?: number | null;
          ideal_parts_source?: string | null;
          ideal_parts_note?: string | null;
          ideal_parts_meeting_ref?: string | null;
          owner_user_management_agreement?: string | null;
          ownership_type?: string | null;
          archived_at?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          apartment_number?: string;
          floor?: number | null;
          section_code?: string | null;
          block_code?: string | null;
          area_sqm?: number | null;
          living_area_sqm?: number | null;
          status?: string | null;
          owner_name?: string | null;
          owner_phone?: string | null;
          owner_email?: string | null;
          debt?: number | null;
          overpayment?: number | null;
          electricity_meter_number?: string | null;
          occupancy_status?: string | null;
          pet_info?: string | null;
          owner_type?: string | null;
          company_name?: string | null;
          occupant_kind?: string | null;
          occupant_name?: string | null;
          occupant_phone?: string | null;
          occupant_email?: string | null;
          occupant_from?: string | null;
          occupant_until?: string | null;
          purpose?: string | null;
          ideal_parts_percent?: number | null;
          ideal_parts_source?: string | null;
          ideal_parts_note?: string | null;
          ideal_parts_meeting_ref?: string | null;
          owner_user_management_agreement?: string | null;
          ownership_type?: string | null;
          archived_at?: string | null;
        };
        Relationships: [];
      };
      requests: {
        Row: {
          id: number;
          created_at: string;
          property_id: number | null;
          subject: string | null;
          description: string | null;
          status: string | null;
          priority: string | null;
          owner_name: string | null;
          owner_phone: string | null;
          category: string | null;
          photo_url: string | null;
          created_by_role: string | null;
          created_by_email: string | null;
          guest_access_id: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id?: number | null;
          subject?: string | null;
          description?: string | null;
          status?: string | null;
          priority?: string | null;
          owner_name?: string | null;
          owner_phone?: string | null;
          category?: string | null;
          photo_url?: string | null;
          created_by_role?: string | null;
          created_by_email?: string | null;
          guest_access_id?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number | null;
          subject?: string | null;
          description?: string | null;
          status?: string | null;
          priority?: string | null;
          owner_name?: string | null;
          owner_phone?: string | null;
          category?: string | null;
          photo_url?: string | null;
          created_by_role?: string | null;
          created_by_email?: string | null;
          guest_access_id?: string | null;
        };
        Relationships: [];
      };
      staff: {
        Row: {
          id: number;
          created_at: string;
          name: string;
          email: string | null;
          phone: string | null;
          role: string;
          secondary_roles: string[];
          salary_eur: number | null;
          active: boolean | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          name: string;
          email?: string | null;
          phone?: string | null;
          role: string;
          secondary_roles?: string[];
          salary_eur?: number | null;
          active?: boolean | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          name?: string;
          email?: string | null;
          phone?: string | null;
          role?: string;
          secondary_roles?: string[];
          salary_eur?: number | null;
          active?: boolean | null;
        };
        Relationships: [];
      };
      staff_work_capabilities: {
        Row: {
          staff_id: number;
          can_self_claim_requests: boolean;
          can_receive_work_orders: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          staff_id: number;
          can_self_claim_requests?: boolean;
          can_receive_work_orders?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          staff_id?: number;
          can_self_claim_requests?: boolean;
          can_receive_work_orders?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      staff_request_category_scope: {
        Row: {
          staff_id: number;
          category: string;
        };
        Insert: {
          staff_id: number;
          category: string;
        };
        Update: {
          staff_id?: number;
          category?: string;
        };
        Relationships: [];
      };
      cleaning_orders: {
        Row: {
          id: string;
          property_id: number;
          service_kind: string;
          status: string;
          preferred_date: string | null;
          time_slot: string;
          note: string | null;
          admin_note: string | null;
          created_by_role: string;
          created_by_email: string;
          work_order_id: string | null;
          confirmed_by: number | null;
          confirmed_at: string | null;
          completed_at: string | null;
          cancelled_at: string | null;
          owner_completed_seen_at: string | null;
          assigned_staff_id: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          service_kind: string;
          status?: string;
          preferred_date?: string | null;
          time_slot?: string;
          note?: string | null;
          admin_note?: string | null;
          created_by_role: string;
          created_by_email: string;
          work_order_id?: string | null;
          confirmed_by?: number | null;
          confirmed_at?: string | null;
          completed_at?: string | null;
          cancelled_at?: string | null;
          owner_completed_seen_at?: string | null;
          assigned_staff_id?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          service_kind?: string;
          status?: string;
          preferred_date?: string | null;
          time_slot?: string;
          note?: string | null;
          admin_note?: string | null;
          created_by_role?: string;
          created_by_email?: string;
          work_order_id?: string | null;
          confirmed_by?: number | null;
          confirmed_at?: string | null;
          completed_at?: string | null;
          cancelled_at?: string | null;
          owner_completed_seen_at?: string | null;
          assigned_staff_id?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_orders: {
        Row: {
          id: string;
          title: string;
          instructions: string | null;
          status: string;
          priority: string;
          assigned_staff_id: number | null;
          scheduled_for: string | null;
          target_property_id: number | null;
          location_description: string | null;
          source_type: string;
          request_id: number | null;
          created_by: string;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
          completion_note: string | null;
          labor_cost_eur: number | null;
          idempotency_key: string | null;
          internet_action: string | null;
          internet_subscription_id: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          instructions?: string | null;
          status?: string;
          priority?: string;
          assigned_staff_id?: number | null;
          scheduled_for?: string | null;
          target_property_id?: number | null;
          location_description?: string | null;
          source_type: string;
          request_id?: number | null;
          created_by: string;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
          completed_at?: string | null;
          completion_note?: string | null;
          labor_cost_eur?: number | null;
          idempotency_key?: string | null;
          internet_action?: string | null;
          internet_subscription_id?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          instructions?: string | null;
          status?: string;
          priority?: string;
          assigned_staff_id?: number | null;
          scheduled_for?: string | null;
          target_property_id?: number | null;
          location_description?: string | null;
          source_type?: string;
          request_id?: number | null;
          created_by?: string;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
          completed_at?: string | null;
          completion_note?: string | null;
          labor_cost_eur?: number | null;
          idempotency_key?: string | null;
          internet_action?: string | null;
          internet_subscription_id?: string | null;
        };
        Relationships: [];
      };
      uk_expenses: {
        Row: {
          id: number;
          created_at: string;
          expense_date: string;
          amount: number;
          title: string | null;
          created_by: string | null;
          status: string | null;
          photo_urls: string[] | null;
          approved_by: string | null;
          approved_at: string | null;
          budget_category_id: string | null;
          opening_import: boolean;
          opening_transition_date: string | null;
          source_ref: string | null;
          opening_source_document: string | null;
          opening_notes: string | null;
          opening_import_batch_id: string | null;
          opening_imported_at: string | null;
          opening_imported_by: string | null;
          receipt_enforced: boolean;
          work_order_id: string | null;
          description: string | null;
          review_note: string | null;
          approval_note: string | null;
          property_id: number | null;
          common_area: boolean;
          receipt_absent: boolean;
          created_as_role: string | null;
          resubmitted_at: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          expense_date: string;
          amount: number;
          title?: string | null;
          created_by?: string | null;
          status?: string | null;
          photo_urls?: string[] | null;
          approved_by?: string | null;
          approved_at?: string | null;
          budget_category_id?: string | null;
          opening_import?: boolean;
          opening_transition_date?: string | null;
          source_ref?: string | null;
          opening_source_document?: string | null;
          opening_notes?: string | null;
          opening_import_batch_id?: string | null;
          opening_imported_at?: string | null;
          opening_imported_by?: string | null;
          receipt_enforced?: boolean;
          work_order_id?: string | null;
          description?: string | null;
          review_note?: string | null;
          approval_note?: string | null;
          property_id?: number | null;
          common_area?: boolean;
          receipt_absent?: boolean;
          created_as_role?: string | null;
          resubmitted_at?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          expense_date?: string;
          amount?: number;
          title?: string | null;
          created_by?: string | null;
          status?: string | null;
          photo_urls?: string[] | null;
          approved_by?: string | null;
          approved_at?: string | null;
          budget_category_id?: string | null;
          opening_import?: boolean;
          opening_transition_date?: string | null;
          source_ref?: string | null;
          opening_source_document?: string | null;
          opening_notes?: string | null;
          opening_import_batch_id?: string | null;
          opening_imported_at?: string | null;
          opening_imported_by?: string | null;
          receipt_enforced?: boolean;
          work_order_id?: string | null;
          description?: string | null;
          review_note?: string | null;
          approval_note?: string | null;
          property_id?: number | null;
          common_area?: boolean;
          receipt_absent?: boolean;
          created_as_role?: string | null;
          resubmitted_at?: string | null;
        };
        Relationships: [];
      };
      uk_expense_opening_imports: {
        Row: {
          id: string;
          expense_id: number;
          source_ref: string;
          title: string;
          expense_date: string;
          amount: number;
          transition_date: string;
          budget_category_id: string | null;
          category_code: string | null;
          source_document: string | null;
          notes: string | null;
          idempotency_key: string;
          batch_id: string | null;
          created_at: string;
          created_by_email: string | null;
        };
        Insert: {
          id?: string;
          expense_id: number;
          source_ref: string;
          title: string;
          expense_date: string;
          amount: number;
          transition_date: string;
          budget_category_id?: string | null;
          category_code?: string | null;
          source_document?: string | null;
          notes?: string | null;
          idempotency_key: string;
          batch_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Update: {
          id?: string;
          expense_id?: number;
          source_ref?: string;
          title?: string;
          expense_date?: string;
          amount?: number;
          transition_date?: string;
          budget_category_id?: string | null;
          category_code?: string | null;
          source_document?: string | null;
          notes?: string | null;
          idempotency_key?: string;
          batch_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Relationships: [];
      };
      budget_categories: {
        Row: {
          id: string;
          code: string;
          name_ru: string;
          name_en: string;
          name_bg: string;
          sort_order: number;
          active: boolean;
          created_at: string;
          counts_in_complex_budget: boolean;
          group_code: string | null;
          group_name_ru: string | null;
          group_name_en: string | null;
          group_name_bg: string | null;
          subgroup_code: string | null;
          subgroup_name_ru: string | null;
          subgroup_name_en: string | null;
          subgroup_name_bg: string | null;
        };
        Insert: {
          id?: string;
          code: string;
          name_ru: string;
          name_en: string;
          name_bg: string;
          sort_order?: number;
          active?: boolean;
          created_at?: string;
          counts_in_complex_budget?: boolean;
          group_code?: string | null;
          group_name_ru?: string | null;
          group_name_en?: string | null;
          group_name_bg?: string | null;
          subgroup_code?: string | null;
          subgroup_name_ru?: string | null;
          subgroup_name_en?: string | null;
          subgroup_name_bg?: string | null;
        };
        Update: {
          id?: string;
          code?: string;
          name_ru?: string;
          name_en?: string;
          name_bg?: string;
          sort_order?: number;
          active?: boolean;
          created_at?: string;
          counts_in_complex_budget?: boolean;
          group_code?: string | null;
          group_name_ru?: string | null;
          group_name_en?: string | null;
          group_name_bg?: string | null;
          subgroup_code?: string | null;
          subgroup_name_ru?: string | null;
          subgroup_name_en?: string | null;
          subgroup_name_bg?: string | null;
        };
        Relationships: [];
      };
      budget_years: {
        Row: {
          id: string;
          calendar_year: number;
          status: string;
          title: string | null;
          decision_note: string | null;
          decision_id: string | null;
          published_at: string | null;
          adopted_at: string | null;
          closed_at: string | null;
          created_by_email: string | null;
          created_at: string;
          updated_at: string;
          closing_result_eur: number | null;
          carryover_applied_to_year_id: string | null;
          carryover_from_prior_eur: number;
          carryover_from_year_id: string | null;
        };
        Insert: {
          id?: string;
          calendar_year: number;
          status?: string;
          title?: string | null;
          decision_note?: string | null;
          decision_id?: string | null;
          published_at?: string | null;
          adopted_at?: string | null;
          closed_at?: string | null;
          created_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
          closing_result_eur?: number | null;
          carryover_applied_to_year_id?: string | null;
          carryover_from_prior_eur?: number;
          carryover_from_year_id?: string | null;
        };
        Update: {
          id?: string;
          calendar_year?: number;
          status?: string;
          title?: string | null;
          decision_note?: string | null;
          decision_id?: string | null;
          published_at?: string | null;
          adopted_at?: string | null;
          closed_at?: string | null;
          created_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
          closing_result_eur?: number | null;
          carryover_applied_to_year_id?: string | null;
          carryover_from_prior_eur?: number;
          carryover_from_year_id?: string | null;
        };
        Relationships: [];
      };
      budget_lines: {
        Row: {
          id: string;
          year_id: string;
          category_id: string;
          planned_amount_eur: number;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          year_id: string;
          category_id: string;
          planned_amount_eur?: number;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          year_id?: string;
          category_id?: string;
          planned_amount_eur?: number;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      budget_adjustments: {
        Row: {
          id: string;
          year_id: string;
          category_id: string;
          amount_eur: number;
          reason: string;
          created_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          year_id: string;
          category_id: string;
          amount_eur: number;
          reason: string;
          created_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          year_id?: string;
          category_id?: string;
          amount_eur?: number;
          reason?: string;
          created_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      property_guest_accesses: {
        Row: {
          id: string;
          property_id: number;
          email: string;
          relation_type: string;
          valid_from: string;
          valid_until: string | null;
          status: string;
          created_by_email: string;
          created_at: string;
          permissions: Json;
        };
        Insert: {
          id?: string;
          property_id: number;
          email: string;
          relation_type: string;
          valid_from?: string;
          valid_until?: string | null;
          status?: string;
          created_by_email: string;
          created_at?: string;
          permissions?: Json;
        };
        Update: {
          id?: string;
          property_id?: number;
          email?: string;
          relation_type?: string;
          valid_from?: string;
          valid_until?: string | null;
          status?: string;
          created_by_email?: string;
          created_at?: string;
          permissions?: Json;
        };
        Relationships: [];
      };
      apartment_pets: {
        Row: {
          id: number;
          created_at: string;
          property_id: number;
          species: string;
          name: string | null;
          chip_no: string | null;
          passport_no: string | null;
          notes: string | null;
          is_taken_to_public_places: boolean | null;
          updated_at?: string;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id: number;
          species?: string;
          name?: string | null;
          chip_no?: string | null;
          passport_no?: string | null;
          notes?: string | null;
          is_taken_to_public_places?: boolean | null;
          updated_at?: string;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number;
          species?: string;
          name?: string | null;
          chip_no?: string | null;
          passport_no?: string | null;
          notes?: string | null;
          is_taken_to_public_places?: boolean | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      property_registry_people: {
        Row: {
          id: number;
          property_id: number;
          relation_type: string;
          entity_kind: string;
          first_name: string | null;
          middle_name: string | null;
          last_name: string | null;
          entity_name: string | null;
          eik_bulstat: string | null;
          email: string | null;
          registered_at: string | null;
          deregistered_at: string | null;
          lives_on_property: boolean | null;
          note: string | null;
          ownership_share_percent: number | null;
          ideal_parts_percent: number | null;
          admin_status: string;
          voting_eligible: boolean;
          death_document_type: string | null;
          death_document_number: string | null;
          death_document_date: string | null;
          death_document_path: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          property_id: number;
          relation_type: string;
          entity_kind?: string;
          first_name?: string | null;
          middle_name?: string | null;
          last_name?: string | null;
          entity_name?: string | null;
          eik_bulstat?: string | null;
          email?: string | null;
          registered_at?: string | null;
          deregistered_at?: string | null;
          lives_on_property?: boolean | null;
          note?: string | null;
          ownership_share_percent?: number | null;
          ideal_parts_percent?: number | null;
          admin_status?: string;
          voting_eligible?: boolean;
          death_document_type?: string | null;
          death_document_number?: string | null;
          death_document_date?: string | null;
          death_document_path?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: number;
          property_id?: number;
          relation_type?: string;
          entity_kind?: string;
          first_name?: string | null;
          middle_name?: string | null;
          last_name?: string | null;
          entity_name?: string | null;
          eik_bulstat?: string | null;
          email?: string | null;
          registered_at?: string | null;
          deregistered_at?: string | null;
          lives_on_property?: boolean | null;
          note?: string | null;
          ownership_share_percent?: number | null;
          ideal_parts_percent?: number | null;
          admin_status?: string;
          voting_eligible?: boolean;
          death_document_type?: string | null;
          death_document_number?: string | null;
          death_document_date?: string | null;
          death_document_path?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      property_owner_access_email_changes: {
        Row: {
          id: number;
          property_id: number;
          registry_people_id: number;
          old_email: string | null;
          new_email: string;
          status: string;
          initiated_by_email: string;
          note: string | null;
          confirmation_token_hash: string | null;
          confirmation_expires_at: string | null;
          confirmed_at: string | null;
          confirmed_by: string | null;
          confirmation_method: string | null;
          access_switched_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          property_id: number;
          registry_people_id: number;
          old_email?: string | null;
          new_email: string;
          status?: string;
          initiated_by_email: string;
          note?: string | null;
          confirmation_token_hash?: string | null;
          confirmation_expires_at?: string | null;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          confirmation_method?: string | null;
          access_switched_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          property_id?: number;
          registry_people_id?: number;
          old_email?: string | null;
          new_email?: string;
          status?: string;
          initiated_by_email?: string;
          note?: string | null;
          confirmation_token_hash?: string | null;
          confirmation_expires_at?: string | null;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          confirmation_method?: string | null;
          access_switched_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      property_absence_periods: {
        Row: {
          id: number;
          property_id: number;
          person_id: number | null;
          from_date: string;
          to_date: string | null;
          note: string | null;
          source: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          property_id: number;
          person_id?: number | null;
          from_date: string;
          to_date?: string | null;
          note?: string | null;
          source?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          property_id?: number;
          person_id?: number | null;
          from_date?: string;
          to_date?: string | null;
          note?: string | null;
          source?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      building_settings: {
        Row: {
          id: number;
          support_rate_eur_per_sqm_year: number;
          updated_at: string;
          updated_by: string | null;
          electricity_mode: string | null;
          water_mode: string | null;
          logo_storage_path: string | null;
        };
        Insert: {
          id?: number;
          support_rate_eur_per_sqm_year?: number;
          updated_at?: string;
          updated_by?: string | null;
          electricity_mode?: string | null;
          water_mode?: string | null;
          logo_storage_path?: string | null;
        };
        Update: {
          id?: number;
          support_rate_eur_per_sqm_year?: number;
          updated_at?: string;
          updated_by?: string | null;
          electricity_mode?: string | null;
          water_mode?: string | null;
          logo_storage_path?: string | null;
        };
        Relationships: [];
      };
      complex_email_settings: {
        Row: {
          id: number;
          mail_provider: string;
          sender_name: string;
          sender_email: string | null;
          reply_to_email: string | null;
          verified_domain: string | null;
          provider_domain_id: string | null;
          domain_status: string;
          email_enabled: boolean;
          template_locale: string;
          platform_disabled: boolean;
          updated_at: string;
          updated_by_email: string | null;
        };
        Insert: {
          id?: number;
          mail_provider?: string;
          sender_name?: string;
          sender_email?: string | null;
          reply_to_email?: string | null;
          verified_domain?: string | null;
          provider_domain_id?: string | null;
          domain_status?: string;
          email_enabled?: boolean;
          template_locale?: string;
          platform_disabled?: boolean;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Update: {
          id?: number;
          mail_provider?: string;
          sender_name?: string;
          sender_email?: string | null;
          reply_to_email?: string | null;
          verified_domain?: string | null;
          provider_domain_id?: string | null;
          domain_status?: string;
          email_enabled?: boolean;
          template_locale?: string;
          platform_disabled?: boolean;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Relationships: [];
      };
      email_verified_senders: {
        Row: {
          id: number;
          email: string;
          domain: string;
          status: string;
          provider_sender_id: string | null;
          verified_at: string | null;
          created_at: string;
          created_by: string;
        };
        Insert: {
          id?: number;
          email: string;
          domain: string;
          status?: string;
          provider_sender_id?: string | null;
          verified_at?: string | null;
          created_at?: string;
          created_by?: string;
        };
        Update: {
          id?: number;
          email?: string;
          domain?: string;
          status?: string;
          provider_sender_id?: string | null;
          verified_at?: string | null;
          created_at?: string;
          created_by?: string;
        };
        Relationships: [];
      };
      email_outbox: {
        Row: {
          id: number;
          idempotency_key: string;
          module_key: string;
          template_key: string;
          locale: string;
          to_email: string;
          to_email_hash: string;
          subject: string | null;
          payload: Json;
          status: string;
          attempts: number;
          next_attempt_at: string | null;
          last_error_code: string | null;
          provider_message_id: string | null;
          created_at: string;
          created_by_email: string | null;
          updated_at: string;
        };
        Insert: {
          id?: number;
          idempotency_key: string;
          module_key: string;
          template_key: string;
          locale?: string;
          to_email: string;
          to_email_hash: string;
          subject?: string | null;
          payload?: Json;
          status?: string;
          attempts?: number;
          next_attempt_at?: string | null;
          last_error_code?: string | null;
          provider_message_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: number;
          idempotency_key?: string;
          module_key?: string;
          template_key?: string;
          locale?: string;
          to_email?: string;
          to_email_hash?: string;
          subject?: string | null;
          payload?: Json;
          status?: string;
          attempts?: number;
          next_attempt_at?: string | null;
          last_error_code?: string | null;
          provider_message_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      email_delivery_attempts: {
        Row: {
          id: number;
          outbox_id: number;
          attempt_no: number;
          started_at: string;
          finished_at: string | null;
          result: string;
          error_code: string | null;
          provider_response_class: string | null;
        };
        Insert: {
          id?: number;
          outbox_id: number;
          attempt_no: number;
          started_at?: string;
          finished_at?: string | null;
          result?: string;
          error_code?: string | null;
          provider_response_class?: string | null;
        };
        Update: {
          id?: number;
          outbox_id?: number;
          attempt_no?: number;
          started_at?: string;
          finished_at?: string | null;
          result?: string;
          error_code?: string | null;
          provider_response_class?: string | null;
        };
        Relationships: [];
      };
      email_delivery_events: {
        Row: {
          id: number;
          outbox_id: number | null;
          provider_message_id: string | null;
          event_type: string;
          event_at: string;
          payload_redacted: Json;
          created_at: string;
        };
        Insert: {
          id?: number;
          outbox_id?: number | null;
          provider_message_id?: string | null;
          event_type: string;
          event_at?: string;
          payload_redacted?: Json;
          created_at?: string;
        };
        Update: {
          id?: number;
          outbox_id?: number | null;
          provider_message_id?: string | null;
          event_type?: string;
          event_at?: string;
          payload_redacted?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      building_modules: {
        Row: {
          module_key: string;
          enabled: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          module_key: string;
          enabled: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          module_key?: string;
          enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      module_catalog: {
        Row: {
          module_key: string;
          default_name: string;
          category: string;
          implemented: boolean;
          sort_order: number;
        };
        Insert: {
          module_key: string;
          default_name: string;
          category: string;
          implemented?: boolean;
          sort_order?: number;
        };
        Update: {
          module_key?: string;
          default_name?: string;
          category?: string;
          implemented?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      support_fee_ledger: {
        Row: {
          id: number;
          created_at: string;
          property_id: number;
          kind: string;
          amount: number;
          period: string | null;
          note: string | null;
          recorded_by: string | null;
          debt_after: number | null;
          overpayment_after: number | null;
          idempotency_key: string | null;
          reverses_ledger_id: number | null;
          reversal_reason: string | null;
        };
        Insert: {
          id?: number;
          created_at?: string;
          property_id: number;
          kind: string;
          amount: number;
          period?: string | null;
          note?: string | null;
          recorded_by?: string | null;
          debt_after?: number | null;
          overpayment_after?: number | null;
          idempotency_key?: string | null;
          reverses_ledger_id?: number | null;
          reversal_reason?: string | null;
        };
        Update: {
          id?: number;
          created_at?: string;
          property_id?: number;
          kind?: string;
          amount?: number;
          period?: string | null;
          note?: string | null;
          recorded_by?: string | null;
          debt_after?: number | null;
          overpayment_after?: number | null;
          idempotency_key?: string | null;
          reverses_ledger_id?: number | null;
          reversal_reason?: string | null;
        };
        Relationships: [];
      };
      support_fee_annual_policies: {
        Row: {
          id: string;
          billing_year: number;
          enabled: boolean;
          status: string;
          early_discount_percent: number;
          late_increase_percent: number;
          early_payment_deadline: string;
          created_at: string;
          created_by_email: string | null;
          updated_at: string;
          updated_by_email: string | null;
        };
        Insert: {
          id?: string;
          billing_year: number;
          enabled?: boolean;
          status?: string;
          early_discount_percent?: number;
          late_increase_percent?: number;
          early_payment_deadline: string;
          created_at?: string;
          created_by_email?: string | null;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Update: {
          id?: string;
          billing_year?: number;
          enabled?: boolean;
          status?: string;
          early_discount_percent?: number;
          late_increase_percent?: number;
          early_payment_deadline?: string;
          created_at?: string;
          created_by_email?: string | null;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Relationships: [];
      };
      support_fee_assessments: {
        Row: {
          id: string;
          property_id: number;
          billing_year: number;
          policy_id: string | null;
          charge_ledger_id: number | null;
          base_amount: number;
          discount_percent: number;
          increase_percent: number;
          early_amount: number;
          late_amount: number;
          early_deadline_at: string | null;
          pricing_rule: string;
          pricing_reason_code: string | null;
          qualification_status: string;
          qualification_checked_at: string | null;
          available_credit_at_check: number;
          amount_covered_at_check: number;
          dedicated_payment_at_check: number;
          applied_credit_amount: number;
          applied_payment_amount: number;
          final_amount: number;
          remaining_due: number;
          balance_before: number | null;
          balance_after: number | null;
          status: string;
          created_at: string;
          created_by_email: string | null;
          finalized_at: string | null;
          finalized_by_email: string | null;
          correction_reason: string | null;
          correction_at: string | null;
          correction_by_email: string | null;
          void_reason: string | null;
          voided_at: string | null;
          voided_by_email: string | null;
          restore_reason: string | null;
          restored_at: string | null;
          restored_by_email: string | null;
          restore_ledger_id: number | null;
          tariff_version_id: string | null;
          area_sqm_snapshot: number | null;
          rate_eur_per_sqm_year_snapshot: number | null;
          /** IS-4 opening inventarisation marker */
          opening_import: boolean;
          opening_historically_paid_amount: number | null;
          opening_transition_date: string | null;
          opening_source_reference: string | null;
          opening_obligation_type: string | null;
          opening_notes: string | null;
          early_discount_ledger_id?: number | null;
          late_penalty_ledger_id?: number | null;
          penalty_waived_at?: string | null;
          surcharge_mode?: string;
          individual_discount_percent?: number;
          individual_discount_ledger_id?: number | null;
          individual_surcharge_percent?: number;
          individual_surcharge_ledger_id?: number | null;
          surcharge_unpaid_principal_snapshot?: number | null;
          terms_updated_at?: string | null;
          terms_updated_by_email?: string | null;
          terms_reason?: string | null;
        };
        Insert: {
          id?: string;
          property_id: number;
          billing_year: number;
          policy_id?: string | null;
          charge_ledger_id?: number | null;
          base_amount: number;
          discount_percent?: number;
          increase_percent?: number;
          early_amount: number;
          late_amount: number;
          early_deadline_at?: string | null;
          pricing_rule: string;
          pricing_reason_code?: string | null;
          qualification_status: string;
          qualification_checked_at?: string | null;
          available_credit_at_check?: number;
          amount_covered_at_check?: number;
          dedicated_payment_at_check?: number;
          applied_credit_amount?: number;
          applied_payment_amount?: number;
          final_amount: number;
          remaining_due?: number;
          balance_before?: number | null;
          balance_after?: number | null;
          status?: string;
          created_at?: string;
          created_by_email?: string | null;
          finalized_at?: string | null;
          finalized_by_email?: string | null;
          correction_reason?: string | null;
          correction_at?: string | null;
          correction_by_email?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by_email?: string | null;
          restore_reason?: string | null;
          restored_at?: string | null;
          restored_by_email?: string | null;
          restore_ledger_id?: number | null;
          tariff_version_id?: string | null;
          area_sqm_snapshot?: number | null;
          rate_eur_per_sqm_year_snapshot?: number | null;
          opening_import?: boolean;
          opening_historically_paid_amount?: number | null;
          opening_transition_date?: string | null;
          opening_source_reference?: string | null;
          opening_obligation_type?: string | null;
          opening_notes?: string | null;
        };
        Update: {
          id?: string;
          property_id?: number;
          billing_year?: number;
          policy_id?: string | null;
          charge_ledger_id?: number | null;
          base_amount?: number;
          discount_percent?: number;
          increase_percent?: number;
          early_amount?: number;
          late_amount?: number;
          early_deadline_at?: string | null;
          pricing_rule?: string;
          pricing_reason_code?: string | null;
          qualification_status?: string;
          qualification_checked_at?: string | null;
          available_credit_at_check?: number;
          amount_covered_at_check?: number;
          dedicated_payment_at_check?: number;
          applied_credit_amount?: number;
          applied_payment_amount?: number;
          final_amount?: number;
          remaining_due?: number;
          balance_before?: number | null;
          balance_after?: number | null;
          status?: string;
          created_at?: string;
          created_by_email?: string | null;
          finalized_at?: string | null;
          finalized_by_email?: string | null;
          correction_reason?: string | null;
          correction_at?: string | null;
          correction_by_email?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by_email?: string | null;
          restore_reason?: string | null;
          restored_at?: string | null;
          restored_by_email?: string | null;
          restore_ledger_id?: number | null;
          tariff_version_id?: string | null;
          area_sqm_snapshot?: number | null;
          rate_eur_per_sqm_year_snapshot?: number | null;
          opening_import?: boolean;
          opening_historically_paid_amount?: number | null;
          opening_transition_date?: string | null;
          opening_source_reference?: string | null;
          opening_obligation_type?: string | null;
          opening_notes?: string | null;
        };
        Relationships: [];
      };
      support_fee_opening_imports: {
        Row: {
          id: string;
          property_id: number;
          billing_year: number;
          obligation_type: string;
          assessment_id: string;
          assessed_amount: number;
          historically_paid_amount: number;
          remaining_debt: number;
          opening_overpayment: number;
          transition_date: string;
          source_reference: string | null;
          notes: string | null;
          idempotency_key: string;
          batch_id: string | null;
          created_at: string;
          created_by_email: string | null;
        };
        Insert: {
          id?: string;
          property_id: number;
          billing_year: number;
          obligation_type?: string;
          assessment_id: string;
          assessed_amount: number;
          historically_paid_amount: number;
          remaining_debt: number;
          opening_overpayment?: number;
          transition_date: string;
          source_reference?: string | null;
          notes?: string | null;
          idempotency_key: string;
          batch_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Update: {
          id?: string;
          notes?: string | null;
        };
        Relationships: [];
      };
      support_fee_allocations: {
        Row: {
          id: string;
          assessment_id: string;
          ledger_entry_id: number | null;
          amount: number;
          allocation_type: string;
          created_at: string;
          created_by_email: string | null;
        };
        Insert: {
          id?: string;
          assessment_id: string;
          ledger_entry_id?: number | null;
          amount: number;
          allocation_type: string;
          created_at?: string;
          created_by_email?: string | null;
        };
        Update: {
          id?: string;
          amount?: number;
        };
        Relationships: [];
      };
      water_meters: {
        Row: {
          id: string;
          property_id: number;
          meter_number: string;
          initial_reading: number;
          installed_at: string;
          retired_at: string | null;
          replacement_reason: string | null;
          assigned_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          meter_number: string;
          initial_reading: number;
          installed_at?: string;
          retired_at?: string | null;
          replacement_reason?: string | null;
          assigned_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          meter_number?: string;
          initial_reading?: number;
          installed_at?: string;
          retired_at?: string | null;
          replacement_reason?: string | null;
          assigned_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      electricity_meters: {
        Row: {
          id: string;
          property_id: number;
          meter_number: string;
          initial_day_reading: number;
          initial_night_reading: number;
          installed_at: string;
          retired_at: string | null;
          replacement_reason: string | null;
          assigned_by_email: string;
          created_at: string;
          billing_subject: string;
          billing_subject_confirmed_at: string | null;
        };
        Insert: {
          id?: string;
          property_id: number;
          meter_number: string;
          initial_day_reading: number;
          initial_night_reading: number;
          installed_at: string;
          retired_at?: string | null;
          replacement_reason?: string | null;
          assigned_by_email: string;
          created_at?: string;
          billing_subject?: string;
          billing_subject_confirmed_at?: string | null;
        };
        Update: {
          id?: string;
          property_id?: number;
          meter_number?: string;
          initial_day_reading?: number;
          initial_night_reading?: number;
          installed_at?: string;
          retired_at?: string | null;
          replacement_reason?: string | null;
          assigned_by_email?: string;
          created_at?: string;
          billing_subject?: string;
          billing_subject_confirmed_at?: string | null;
        };
        Relationships: [];
      };
      electricity_tariffs: {
        Row: {
          id: string;
          day_price_eur_per_kwh: number;
          night_price_eur_per_kwh: number;
          valid_from: string;
          note: string | null;
          created_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          day_price_eur_per_kwh: number;
          night_price_eur_per_kwh: number;
          valid_from: string;
          note?: string | null;
          created_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          day_price_eur_per_kwh?: number;
          night_price_eur_per_kwh?: number;
          valid_from?: string;
          note?: string | null;
          created_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      electricity_charges: {
        Row: {
          id: string;
          property_id: number;
          day_reading_id: number;
          night_reading_id: number;
          reading_date: string;
          previous_day: number;
          current_day: number;
          previous_night: number;
          current_night: number;
          tariff_id: string | null;
          tariff_version_id: string | null;
          day_tariff_eur_per_kwh: number;
          night_tariff_eur_per_kwh: number;
          consumption_day: number;
          consumption_night: number;
          day_amount_eur: number;
          night_amount_eur: number;
          total_amount_eur: number;
          recorded_by_email: string;
          idempotency_key: string;
          created_at: string;
          calculation_basis: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          day_reading_id: number;
          night_reading_id: number;
          reading_date: string;
          previous_day: number;
          current_day: number;
          previous_night: number;
          current_night: number;
          tariff_id?: string | null;
          tariff_version_id?: string | null;
          day_tariff_eur_per_kwh: number;
          night_tariff_eur_per_kwh: number;
          recorded_by_email: string;
          idempotency_key: string;
          created_at?: string;
          calculation_basis?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          day_reading_id?: number;
          night_reading_id?: number;
          reading_date?: string;
          previous_day?: number;
          current_day?: number;
          previous_night?: number;
          current_night?: number;
          tariff_id?: string | null;
          tariff_version_id?: string | null;
          day_tariff_eur_per_kwh?: number;
          night_tariff_eur_per_kwh?: number;
          recorded_by_email?: string;
          idempotency_key?: string;
          created_at?: string;
          calculation_basis?: string;
        };
        Relationships: [];
      };
      electricity_ledger: {
        Row: {
          id: string;
          property_id: number;
          charge_id: string | null;
          kind: string;
          amount_eur: number;
          note: string | null;
          recorded_by_email: string | null;
          idempotency_key: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          charge_id?: string | null;
          kind: string;
          amount_eur: number;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          charge_id?: string | null;
          kind?: string;
          amount_eur?: number;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      tariff_catalog: {
        Row: {
          id: string;
          tariff_key: string;
          module_key: string;
          default_name: string;
          unit_code: string;
          currency: string;
          calculation_type: string;
          billing_period: string | null;
          application_basis: string;
          governance_type: string;
          component_keys: string[];
          active: boolean;
          created_at: string;
          created_by: string | null;
        };
        Insert: {
          id?: string;
          tariff_key: string;
          module_key: string;
          default_name: string;
          unit_code: string;
          currency?: string;
          calculation_type: string;
          billing_period?: string | null;
          application_basis: string;
          governance_type: string;
          component_keys: string[];
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
        };
        Update: {
          id?: string;
          tariff_key?: string;
          module_key?: string;
          default_name?: string;
          unit_code?: string;
          currency?: string;
          calculation_type?: string;
          billing_period?: string | null;
          application_basis?: string;
          governance_type?: string;
          component_keys?: string[];
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
        };
        Relationships: [];
      };
      tariff_versions: {
        Row: {
          id: string;
          tariff_id: string;
          valid_from: string;
          status: string;
          basis_type: string;
          basis_reference: string | null;
          basis_date: string | null;
          basis_note: string;
          decision_id: string | null;
          published_at: string;
          published_by: string | null;
          legacy_author: string | null;
          idempotency_key: string;
          payload_fingerprint: string;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancellation_reason: string | null;
          cancellation_idempotency_key: string | null;
        };
        Insert: {
          id?: string;
          tariff_id: string;
          valid_from: string;
          status: string;
          basis_type: string;
          basis_reference?: string | null;
          basis_date?: string | null;
          basis_note: string;
          decision_id?: string | null;
          published_at?: string;
          published_by?: string | null;
          legacy_author?: string | null;
          idempotency_key: string;
          payload_fingerprint: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancellation_reason?: string | null;
          cancellation_idempotency_key?: string | null;
        };
        Update: {
          id?: string;
          tariff_id?: string;
          valid_from?: string;
          status?: string;
          basis_type?: string;
          basis_reference?: string | null;
          basis_date?: string | null;
          basis_note?: string;
          decision_id?: string | null;
          published_at?: string;
          published_by?: string | null;
          legacy_author?: string | null;
          idempotency_key?: string;
          payload_fingerprint?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancellation_reason?: string | null;
          cancellation_idempotency_key?: string | null;
        };
        Relationships: [];
      };
      tariff_rate_items: {
        Row: {
          version_id: string;
          component_key: string;
          rate: number;
          subject_kind: string;
        };
        Insert: {
          version_id: string;
          component_key: string;
          rate: number;
          subject_kind?: string;
        };
        Update: {
          version_id?: string;
          component_key?: string;
          rate?: number;
          subject_kind?: string;
        };
        Relationships: [];
      };
      tariff_legacy_links: {
        Row: {
          id: string;
          tariff_key: string;
          legacy_source: string;
          legacy_row_id: string | null;
          legacy_key: string | null;
          version_id: string | null;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tariff_key: string;
          legacy_source: string;
          legacy_row_id?: string | null;
          legacy_key?: string | null;
          version_id?: string | null;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tariff_key?: string;
          legacy_source?: string;
          legacy_row_id?: string | null;
          legacy_key?: string | null;
          version_id?: string | null;
          note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      water_tariffs: {
        Row: {
          id: string;
          price_eur_per_m3: number;
          valid_from: string;
          note: string | null;
          created_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          price_eur_per_m3: number;
          valid_from: string;
          note?: string | null;
          created_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          price_eur_per_m3?: number;
          valid_from?: string;
          note?: string | null;
          created_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      water_readings: {
        Row: {
          id: string;
          property_id: number;
          meter_id: string;
          reading_date: string;
          previous_value: number;
          current_value: number;
          tariff_id: string | null;
          tariff_version_id: string | null;
          tariff_eur_per_m3: number;
          consumption_m3: number;
          charge_amount_eur: number;
          submitted_by_email: string | null;
          submitted_via: string;
          idempotency_key: string;
          status: string;
          reversed_at: string | null;
          reversed_by_email: string | null;
          reversal_reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          meter_id: string;
          reading_date: string;
          previous_value: number;
          current_value: number;
          tariff_id?: string | null;
          tariff_version_id?: string | null;
          tariff_eur_per_m3: number;
          submitted_by_email?: string | null;
          submitted_via: string;
          idempotency_key: string;
          status?: string;
          reversed_at?: string | null;
          reversed_by_email?: string | null;
          reversal_reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          meter_id?: string;
          reading_date?: string;
          previous_value?: number;
          current_value?: number;
          tariff_id?: string | null;
          tariff_version_id?: string | null;
          tariff_eur_per_m3?: number;
          submitted_by_email?: string | null;
          submitted_via?: string;
          idempotency_key?: string;
          status?: string;
          reversed_at?: string | null;
          reversed_by_email?: string | null;
          reversal_reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      water_ledger: {
        Row: {
          id: string;
          property_id: number;
          reading_id: string | null;
          kind: string;
          amount_eur: number;
          note: string | null;
          recorded_by_email: string | null;
          idempotency_key: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          reading_id?: string | null;
          kind: string;
          amount_eur: number;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          reading_id?: string | null;
          kind?: string;
          amount_eur?: number;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      capital_repair_assessments: {
        Row: {
          id: string;
          title: string;
          description: string | null;
          decision_date: string | null;
          due_date: string | null;
          status: string;
          created_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string | null;
          decision_date?: string | null;
          due_date?: string | null;
          status?: string;
          created_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string | null;
          decision_date?: string | null;
          due_date?: string | null;
          status?: string;
          created_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      capital_repair_ledger: {
        Row: {
          id: string;
          property_id: number;
          assessment_id: string | null;
          kind: string;
          amount_eur: number;
          note: string | null;
          recorded_by_email: string | null;
          idempotency_key: string;
          created_at: string;
          area_sqm_snapshot: number | null;
          rate_eur_per_sqm_year_snapshot: number | null;
          tariff_version_id: string | null;
          subject_kind: string | null;
        };
        Insert: {
          id?: string;
          property_id: number;
          assessment_id?: string | null;
          kind: string;
          amount_eur: number;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key: string;
          created_at?: string;
          area_sqm_snapshot?: number | null;
          rate_eur_per_sqm_year_snapshot?: number | null;
          tariff_version_id?: string | null;
          subject_kind?: string | null;
        };
        Update: {
          id?: string;
          property_id?: number;
          assessment_id?: string | null;
          kind?: string;
          amount_eur?: number;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key?: string;
          created_at?: string;
          area_sqm_snapshot?: number | null;
          rate_eur_per_sqm_year_snapshot?: number | null;
          tariff_version_id?: string | null;
          subject_kind?: string | null;
        };
        Relationships: [];
      };
      /** IS-8: audited Capital Repair opening inventarisation rows. */
      capital_repair_opening_imports: {
        Row: {
          id: string;
          property_id: number;
          billing_year: number;
          assessment_id: string;
          assessed_amount: number;
          historically_paid_amount: number;
          remaining_debt: number;
          opening_overpayment: number;
          transition_date: string;
          source_reference: string | null;
          notes: string | null;
          imported_by_email: string;
          idempotency_key: string;
          batch_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          billing_year: number;
          assessment_id: string;
          assessed_amount: number;
          historically_paid_amount: number;
          remaining_debt: number;
          opening_overpayment?: number;
          transition_date: string;
          source_reference?: string | null;
          notes?: string | null;
          imported_by_email: string;
          idempotency_key: string;
          batch_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          notes?: string | null;
        };
        Relationships: [];
      };
      internet_subscriptions: {
        Row: {
          id: string;
          property_id: number;
          status: string;
          period_start: string | null;
          period_end: string | null;
          pending_days: number | null;
          disable_reason: string | null;
          enable_work_order_id: string | null;
          disable_work_order_id: string | null;
          billing_day: number | null;
          billing_anchor_date: string | null;
          next_charge_on: string | null;
          billing_mode: string;
          opening_import: boolean;
          opening_transition_date: string | null;
          opening_paid_through: string | null;
          opening_source_reference: string | null;
          opening_notes: string | null;
          prepaid_pause_days: number;
          billing_paused_on: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          status?: string;
          period_start?: string | null;
          period_end?: string | null;
          pending_days?: number | null;
          disable_reason?: string | null;
          enable_work_order_id?: string | null;
          disable_work_order_id?: string | null;
          billing_day?: number | null;
          billing_anchor_date?: string | null;
          next_charge_on?: string | null;
          billing_mode?: string;
          opening_import?: boolean;
          opening_transition_date?: string | null;
          opening_paid_through?: string | null;
          opening_source_reference?: string | null;
          opening_notes?: string | null;
          prepaid_pause_days?: number;
          billing_paused_on?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          status?: string;
          period_start?: string | null;
          period_end?: string | null;
          pending_days?: number | null;
          disable_reason?: string | null;
          enable_work_order_id?: string | null;
          disable_work_order_id?: string | null;
          billing_day?: number | null;
          billing_anchor_date?: string | null;
          next_charge_on?: string | null;
          billing_mode?: string;
          opening_import?: boolean;
          opening_transition_date?: string | null;
          opening_paid_through?: string | null;
          opening_source_reference?: string | null;
          opening_notes?: string | null;
          prepaid_pause_days?: number;
          billing_paused_on?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      internet_paid_periods: {
        Row: {
          id: string;
          property_id: number;
          subscription_id: string;
          period_start: string;
          period_end: string;
          billing_method: string;
          calendar_days: number;
          package_count: number;
          extra_days: number;
          package_rate_eur: number;
          day_rate_eur: number;
          amount_eur: number;
          tariff_version_id: string | null;
          ledger_id: string | null;
          opening_import: boolean;
          recorded_by_email: string | null;
          idempotency_key: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          subscription_id: string;
          period_start: string;
          period_end: string;
          billing_method: string;
          calendar_days: number;
          package_count: number;
          extra_days: number;
          package_rate_eur: number;
          day_rate_eur: number;
          amount_eur: number;
          tariff_version_id?: string | null;
          ledger_id?: string | null;
          opening_import?: boolean;
          recorded_by_email?: string | null;
          idempotency_key: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          subscription_id?: string;
          period_start?: string;
          period_end?: string;
          billing_method?: string;
          calendar_days?: number;
          package_count?: number;
          extra_days?: number;
          package_rate_eur?: number;
          day_rate_eur?: number;
          amount_eur?: number;
          tariff_version_id?: string | null;
          ledger_id?: string | null;
          opening_import?: boolean;
          recorded_by_email?: string | null;
          idempotency_key?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      internet_ledger: {
        Row: {
          id: string;
          property_id: number;
          kind: string;
          amount_eur: number;
          period_days: number | null;
          tariff_version_id: string | null;
          note: string | null;
          recorded_by_email: string | null;
          idempotency_key: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: number;
          kind: string;
          amount_eur: number;
          period_days?: number | null;
          tariff_version_id?: string | null;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: number;
          kind?: string;
          amount_eur?: number;
          period_days?: number | null;
          tariff_version_id?: string | null;
          note?: string | null;
          recorded_by_email?: string | null;
          idempotency_key?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      internet_opening_imports: {
        Row: {
          id: string;
          property_id: number;
          subscription_id: string;
          status: string;
          tariff_key: string;
          tariff_version_id: string | null;
          connection_date: string | null;
          transition_date: string;
          paid_through: string | null;
          next_charge_on: string | null;
          billing_day: number | null;
          opening_debt: number;
          opening_credit: number;
          source_reference: string | null;
          notes: string | null;
          idempotency_key: string;
          batch_id: string | null;
          created_at: string;
          created_by_email: string | null;
        };
        Insert: {
          id?: string;
          property_id: number;
          subscription_id: string;
          status: string;
          tariff_key?: string;
          tariff_version_id?: string | null;
          connection_date?: string | null;
          transition_date: string;
          paid_through?: string | null;
          next_charge_on?: string | null;
          billing_day?: number | null;
          opening_debt?: number;
          opening_credit?: number;
          source_reference?: string | null;
          notes?: string | null;
          idempotency_key: string;
          batch_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Update: {
          id?: string;
          property_id?: number;
          subscription_id?: string;
          status?: string;
          tariff_key?: string;
          tariff_version_id?: string | null;
          connection_date?: string | null;
          transition_date?: string;
          paid_through?: string | null;
          next_charge_on?: string | null;
          billing_day?: number | null;
          opening_debt?: number;
          opening_credit?: number;
          source_reference?: string | null;
          notes?: string | null;
          idempotency_key?: string;
          batch_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
        };
        Relationships: [];
      };
      building_documents: {
        Row: {
          id: string;
          category: string;
          title: string;
          description: string | null;
          document_date: string | null;
          storage_path: string;
          mime_type: string | null;
          file_size: number | null;
          status: string;
          version: number;
          supersedes_document_id: string | null;
          created_by_email: string | null;
          created_at: string;
          published_at: string | null;
          published_by_email: string | null;
        };
        Insert: {
          id?: string;
          category: string;
          title: string;
          description?: string | null;
          document_date?: string | null;
          storage_path: string;
          mime_type?: string | null;
          file_size?: number | null;
          status?: string;
          version?: number;
          supersedes_document_id?: string | null;
          created_by_email?: string | null;
          created_at?: string;
          published_at?: string | null;
          published_by_email?: string | null;
        };
        Update: {
          id?: string;
          category?: string;
          title?: string;
          description?: string | null;
          document_date?: string | null;
          storage_path?: string;
          mime_type?: string | null;
          file_size?: number | null;
          status?: string;
          version?: number;
          supersedes_document_id?: string | null;
          created_by_email?: string | null;
          created_at?: string;
          published_at?: string | null;
          published_by_email?: string | null;
        };
        Relationships: [];
      };
      general_meetings: {
        Row: {
          id: string;
          title: string;
          description: string | null;
          meeting_date: string;
          meeting_time: string | null;
          location: string | null;
          meeting_mode: string;
          is_urgent: boolean;
          status: string;
          convoked_by: string | null;
          invitation_posted_at: string | null;
          minutes_completed_at: string | null;
          minutes_notice_posted_at: string | null;
          absentee_voting_enabled: boolean;
          absentee_voting_deadline: string | null;
          online_meeting_url: string | null;
          represented_ideal_parts_percent: number | null;
          quorum_stage: string | null;
          signed_document_uploaded: boolean;
          external_registry_ref: string | null;
          created_by_email: string | null;
          created_at: string;
          updated_at: string;
          published_at: string | null;
          published_by_email: string | null;
          cancelled_at: string | null;
          cancelled_by_email: string | null;
          cancellation_reason: string | null;
          reschedule_reason: string | null;
          rescheduled_from_meeting_id: string | null;
          operational_phase: string;
          registration_opened_at: string | null;
          meeting_started_at: string | null;
          meeting_ended_at: string | null;
          meeting_can_proceed: boolean;
          quorum_rule: string;
          quorum_rule_note: string | null;
          ruleset_id: string | null;
          legal_state: string | null;
          meeting_type: string | null;
          legal_convener_kind: string | null;
          legal_convener_note: string | null;
          invitation_locked_at: string | null;
          ownership_drift_alert: boolean;
          ownership_drift_detail: string | null;
          check_in_blocked_reason: string | null;
          show_live_results: boolean;
          filing_regime: string | null;
          filing_status: string | null;
          hybrid_house_rules_ok: boolean;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string | null;
          meeting_date: string;
          meeting_time?: string | null;
          location?: string | null;
          meeting_mode?: string;
          is_urgent?: boolean;
          status?: string;
          convoked_by?: string | null;
          invitation_posted_at?: string | null;
          minutes_completed_at?: string | null;
          minutes_notice_posted_at?: string | null;
          absentee_voting_enabled?: boolean;
          absentee_voting_deadline?: string | null;
          online_meeting_url?: string | null;
          represented_ideal_parts_percent?: number | null;
          quorum_stage?: string | null;
          signed_document_uploaded?: boolean;
          external_registry_ref?: string | null;
          created_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
          published_at?: string | null;
          published_by_email?: string | null;
          cancelled_at?: string | null;
          cancelled_by_email?: string | null;
          cancellation_reason?: string | null;
          reschedule_reason?: string | null;
          rescheduled_from_meeting_id?: string | null;
          operational_phase?: string;
          registration_opened_at?: string | null;
          meeting_started_at?: string | null;
          meeting_ended_at?: string | null;
          meeting_can_proceed?: boolean;
          quorum_rule?: string;
          quorum_rule_note?: string | null;
          ruleset_id?: string | null;
          legal_state?: string | null;
          meeting_type?: string | null;
          legal_convener_kind?: string | null;
          legal_convener_note?: string | null;
          invitation_locked_at?: string | null;
          ownership_drift_alert?: boolean;
          ownership_drift_detail?: string | null;
          check_in_blocked_reason?: string | null;
          show_live_results?: boolean;
          filing_regime?: string | null;
          filing_status?: string | null;
          hybrid_house_rules_ok?: boolean;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string | null;
          meeting_date?: string;
          meeting_time?: string | null;
          location?: string | null;
          meeting_mode?: string;
          is_urgent?: boolean;
          status?: string;
          convoked_by?: string | null;
          invitation_posted_at?: string | null;
          minutes_completed_at?: string | null;
          minutes_notice_posted_at?: string | null;
          absentee_voting_enabled?: boolean;
          absentee_voting_deadline?: string | null;
          online_meeting_url?: string | null;
          represented_ideal_parts_percent?: number | null;
          quorum_stage?: string | null;
          signed_document_uploaded?: boolean;
          external_registry_ref?: string | null;
          created_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
          published_at?: string | null;
          published_by_email?: string | null;
          cancelled_at?: string | null;
          cancelled_by_email?: string | null;
          cancellation_reason?: string | null;
          reschedule_reason?: string | null;
          rescheduled_from_meeting_id?: string | null;
          operational_phase?: string;
          registration_opened_at?: string | null;
          meeting_started_at?: string | null;
          meeting_ended_at?: string | null;
          meeting_can_proceed?: boolean;
          quorum_rule?: string;
          quorum_rule_note?: string | null;
          ruleset_id?: string | null;
          legal_state?: string | null;
          meeting_type?: string | null;
          legal_convener_kind?: string | null;
          legal_convener_note?: string | null;
          invitation_locked_at?: string | null;
          ownership_drift_alert?: boolean;
          ownership_drift_detail?: string | null;
          check_in_blocked_reason?: string | null;
          show_live_results?: boolean;
          filing_regime?: string | null;
          filing_status?: string | null;
          hybrid_house_rules_ok?: boolean;
        };
        Relationships: [];
      };
      general_meeting_agenda_items: {
        Row: {
          id: string;
          meeting_id: string;
          position: number;
          title: string;
          description: string | null;
          proposed_decision_text: string | null;
          created_at: string;
          decision_category: string | null;
          majority_rule: string;
          threshold_comparator: string;
          required_percent: number | null;
          denominator_basis: string;
          legal_basis: string | null;
          voting_status: string;
          voting_opened_at: string | null;
          voting_closed_at: string | null;
          for_percent: number | null;
          against_percent: number | null;
          abstain_percent: number | null;
          computed_threshold_status: string | null;
          source_poll_id: number | null;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          position: number;
          title: string;
          description?: string | null;
          proposed_decision_text?: string | null;
          created_at?: string;
          majority_rule?: string;
          decision_category?: string | null;
          source_poll_id?: number | null;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          position?: number;
          title?: string;
          description?: string | null;
          proposed_decision_text?: string | null;
          created_at?: string;
          majority_rule?: string;
          decision_category?: string | null;
          source_poll_id?: number | null;
        };
        Relationships: [];
      };
      meeting_candidates: {
        Row: {
          id: string;
          meeting_id: string;
          election_type: string;
          display_name: string;
          registry_people_id: number | null;
          staff_id: number | null;
          status: string;
          agenda_item_id: string | null;
          locked_at: string | null;
          created_at: string;
          seat_index: number | null;
          sort_order: number;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          election_type: string;
          display_name: string;
          registry_people_id?: number | null;
          staff_id?: number | null;
          status?: string;
          agenda_item_id?: string | null;
          locked_at?: string | null;
          created_at?: string;
          seat_index?: number | null;
          sort_order?: number;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          election_type?: string;
          display_name?: string;
          registry_people_id?: number | null;
          staff_id?: number | null;
          status?: string;
          agenda_item_id?: string | null;
          locked_at?: string | null;
          created_at?: string;
          seat_index?: number | null;
          sort_order?: number;
        };
        Relationships: [];
      };
      meeting_election_seats: {
        Row: {
          id: string;
          meeting_id: string;
          election_type: string;
          seat_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          election_type: string;
          seat_count: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          election_type?: string;
          seat_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      general_meeting_decisions: {
        Row: {
          id: string;
          meeting_id: string;
          agenda_item_id: string | null;
          decision_number: string;
          title: string;
          decision_text: string;
          protocol_result: string;
          execution_status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          agenda_item_id?: string | null;
          decision_number: string;
          title: string;
          decision_text: string;
          protocol_result: string;
          execution_status?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          agenda_item_id?: string | null;
          decision_number?: string;
          title?: string;
          decision_text?: string;
          protocol_result?: string;
          execution_status?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      general_meeting_participants: {
        Row: {
          id: string;
          meeting_id: string;
          property_id: number;
          participant_name: string;
          representation_type: string;
          representative_name: string | null;
          property_number_snapshot: string | null;
          ideal_parts_percent_snapshot: number | null;
          attendance_mode: string;
          proxy_document_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          property_id: number;
          participant_name: string;
          representation_type: string;
          representative_name?: string | null;
          property_number_snapshot?: string | null;
          ideal_parts_percent_snapshot?: number | null;
          attendance_mode: string;
          proxy_document_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          property_id?: number;
          participant_name?: string;
          representation_type?: string;
          representative_name?: string | null;
          property_number_snapshot?: string | null;
          ideal_parts_percent_snapshot?: number | null;
          attendance_mode?: string;
          proxy_document_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      general_meeting_votes: {
        Row: {
          id: string;
          meeting_id: string;
          decision_id: string;
          property_id: number;
          registry_people_id: number | null;
          participant_id: string | null;
          vote: string;
          ideal_parts_percent_snapshot: number | null;
          vote_method: string;
          vote_source: string | null;
          recorded_at: string;
          recorded_by_email: string | null;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          decision_id: string;
          property_id: number;
          registry_people_id?: number | null;
          participant_id?: string | null;
          vote: string;
          ideal_parts_percent_snapshot?: number | null;
          vote_method: string;
          vote_source?: string | null;
          recorded_at?: string;
          recorded_by_email?: string | null;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          decision_id?: string;
          property_id?: number;
          registry_people_id?: number | null;
          participant_id?: string | null;
          vote?: string;
          ideal_parts_percent_snapshot?: number | null;
          vote_method?: string;
          vote_source?: string | null;
          recorded_at?: string;
          recorded_by_email?: string | null;
        };
        Relationships: [];
      };
      general_meeting_files: {
        Row: {
          id: string;
          meeting_id: string;
          document_id: string;
          file_type: string;
          title: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          document_id: string;
          file_type: string;
          title?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          document_id?: string;
          file_type?: string;
          title?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      platform_installations: {
        Row: {
          id: string;
          installation_id: string;
          complex_name: string;
          deployment_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          installation_id?: string;
          complex_name?: string;
          deployment_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          installation_id?: string;
          complex_name?: string;
          deployment_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_account_state: {
        Row: {
          id: string;
          installation_id: string;
          status: string;
          fixed_service_price: number | null;
          currency: string;
          next_payment_date: string | null;
          amount_due: number | null;
          debt_amount: number | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          installation_id: string;
          status?: string;
          fixed_service_price?: number | null;
          currency?: string;
          next_payment_date?: string | null;
          amount_due?: number | null;
          debt_amount?: number | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          installation_id?: string;
          status?: string;
          fixed_service_price?: number | null;
          currency?: string;
          next_payment_date?: string | null;
          amount_due?: number | null;
          debt_amount?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_support_threads: {
        Row: {
          id: string;
          installation_id: string;
          subject: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          installation_id: string;
          subject?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          installation_id?: string;
          subject?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_support_messages: {
        Row: {
          id: string;
          thread_id: string;
          sender_role: string;
          body: string;
          tech_context: Json;
          attachment_url: string | null;
          attachment_name: string | null;
          read_by_complex_admin: boolean;
          read_by_platform_operator: boolean;
          created_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          thread_id: string;
          sender_role: string;
          body: string;
          tech_context?: Json;
          attachment_url?: string | null;
          attachment_name?: string | null;
          read_by_complex_admin?: boolean;
          read_by_platform_operator?: boolean;
          created_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          thread_id?: string;
          sender_role?: string;
          body?: string;
          tech_context?: Json;
          attachment_url?: string | null;
          attachment_name?: string | null;
          read_by_complex_admin?: boolean;
          read_by_platform_operator?: boolean;
          created_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      platform_billing_invoices: {
        Row: {
          id: string;
          installation_id: string;
          invoice_number: string;
          billing_period_start: string | null;
          billing_period_end: string | null;
          issue_date: string;
          due_date: string | null;
          amount: number;
          currency: string;
          status: string;
          paid_at: string | null;
          payment_reference: string | null;
          document_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          installation_id: string;
          invoice_number: string;
          billing_period_start?: string | null;
          billing_period_end?: string | null;
          issue_date: string;
          due_date?: string | null;
          amount: number;
          currency?: string;
          status: string;
          paid_at?: string | null;
          payment_reference?: string | null;
          document_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          installation_id?: string;
          invoice_number?: string;
          billing_period_start?: string | null;
          billing_period_end?: string | null;
          issue_date?: string;
          due_date?: string | null;
          amount?: number;
          currency?: string;
          status?: string;
          paid_at?: string | null;
          payment_reference?: string | null;
          document_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_support_audit: {
        Row: {
          id: number;
          installation_id: string | null;
          action: string;
          actor_email: string | null;
          detail: Json;
          created_at: string;
        };
        Insert: {
          id?: number;
          installation_id?: string | null;
          action: string;
          actor_email?: string | null;
          detail?: Json;
          created_at?: string;
        };
        Update: {
          id?: number;
          installation_id?: string | null;
          action?: string;
          actor_email?: string | null;
          detail?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      inventory_asset_events: {
        Row: {
          actor_email: string | null;
          actor_uid: string | null;
          asset_id: string;
          event_at: string;
          event_kind: string;
          id: number;
          note: string | null;
          payload: NonNullable<Json>;
        };
        Insert: {
          actor_email?: string | null;
          actor_uid?: string | null;
          asset_id: string;
          event_at?: string;
          event_kind: string;
          id?: never;
          note?: string | null;
          payload?: NonNullable<Json>;
        };
        Update: {
          actor_email?: string | null;
          actor_uid?: string | null;
          asset_id?: string;
          event_at?: string;
          event_kind?: string;
          id?: never;
          note?: string | null;
          payload?: NonNullable<Json>;
        };
        Relationships: [];
      };
      inventory_asset_expense_links: {
        Row: {
          asset_id: string;
          created_at: string;
          created_by_email: string | null;
          id: string;
          link_kind: string;
          note: string | null;
          uk_expense_id: number;
        };
        Insert: {
          asset_id: string;
          created_at?: string;
          created_by_email?: string | null;
          id?: string;
          link_kind?: string;
          note?: string | null;
          uk_expense_id: number;
        };
        Update: {
          asset_id?: string;
          created_at?: string;
          created_by_email?: string | null;
          id?: string;
          link_kind?: string;
          note?: string | null;
          uk_expense_id?: number;
        };
        Relationships: [];
      };
      inventory_assets: {
        Row: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        };
        Insert: {
          acquired_on?: string | null;
          acquisition_cost_eur?: number | null;
          acquisition_method?: string | null;
          category_id?: string | null;
          condition?: string;
          created_at?: string;
          created_by_email?: string | null;
          description?: string | null;
          estimated_value_eur?: number | null;
          id?: string;
          idempotency_key?: string | null;
          inventory_number: string;
          location_id?: string | null;
          location_note?: string | null;
          manufacturer?: string | null;
          model?: string | null;
          name: string;
          opening_import?: boolean;
          operational_status?: string;
          ownership_kind: string;
          ownership_note?: string | null;
          responsible_staff_id?: number | null;
          serial_number?: string | null;
          tracking_type?: string;
          updated_at?: string;
          updated_by_email?: string | null;
          write_off_by_email?: string | null;
          write_off_reason?: string | null;
          written_off_at?: string | null;
        };
        Update: {
          acquired_on?: string | null;
          acquisition_cost_eur?: number | null;
          acquisition_method?: string | null;
          category_id?: string | null;
          condition?: string;
          created_at?: string;
          created_by_email?: string | null;
          description?: string | null;
          estimated_value_eur?: number | null;
          id?: string;
          idempotency_key?: string | null;
          inventory_number?: string;
          location_id?: string | null;
          location_note?: string | null;
          manufacturer?: string | null;
          model?: string | null;
          name?: string;
          opening_import?: boolean;
          operational_status?: string;
          ownership_kind?: string;
          ownership_note?: string | null;
          responsible_staff_id?: number | null;
          serial_number?: string | null;
          tracking_type?: string;
          updated_at?: string;
          updated_by_email?: string | null;
          write_off_by_email?: string | null;
          write_off_reason?: string | null;
          written_off_at?: string | null;
        };
        Relationships: [];
      };
      inventory_assignments: {
        Row: {
          asset_id: string;
          assigned_at: string;
          assigned_by_email: string | null;
          assigned_to_staff_id: number;
          from_location_id: string | null;
          id: string;
          note: string | null;
          release_reason: string | null;
          released_at: string | null;
          to_location_id: string | null;
        };
        Insert: {
          asset_id: string;
          assigned_at?: string;
          assigned_by_email?: string | null;
          assigned_to_staff_id: number;
          from_location_id?: string | null;
          id?: string;
          note?: string | null;
          release_reason?: string | null;
          released_at?: string | null;
          to_location_id?: string | null;
        };
        Update: {
          asset_id?: string;
          assigned_at?: string;
          assigned_by_email?: string | null;
          assigned_to_staff_id?: number;
          from_location_id?: string | null;
          id?: string;
          note?: string | null;
          release_reason?: string | null;
          released_at?: string | null;
          to_location_id?: string | null;
        };
        Relationships: [];
      };
      inventory_categories: {
        Row: {
          active: boolean;
          allowed_tracking_type: string | null;
          archived_at: string | null;
          code: string;
          created_at: string;
          description: string | null;
          id: string;
          name_bg: string;
          name_en: string;
          name_ru: string;
          parent_id: string | null;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          allowed_tracking_type?: string | null;
          archived_at?: string | null;
          code: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          name_bg: string;
          name_en: string;
          name_ru: string;
          parent_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          allowed_tracking_type?: string | null;
          archived_at?: string | null;
          code?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          name_bg?: string;
          name_en?: string;
          name_ru?: string;
          parent_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      inventory_documents: {
        Row: {
          archived_at: string | null;
          archived_by_email: string | null;
          asset_id: string | null;
          byte_size: number | null;
          created_at: string;
          doc_kind: string;
          id: string;
          maintenance_event_id: string | null;
          mime_type: string | null;
          note: string | null;
          original_filename: string | null;
          row_version: number;
          session_item_id: string | null;
          stock_item_id: string | null;
          storage_path: string;
          superseded_by_id: string | null;
          title: string;
          uploaded_by_email: string | null;
          uploaded_by_staff_id: number | null;
          uploaded_by_uid: string | null;
        };
        Insert: {
          archived_at?: string | null;
          archived_by_email?: string | null;
          asset_id?: string | null;
          byte_size?: number | null;
          created_at?: string;
          doc_kind?: string;
          id?: string;
          maintenance_event_id?: string | null;
          mime_type?: string | null;
          note?: string | null;
          original_filename?: string | null;
          row_version?: number;
          session_item_id?: string | null;
          stock_item_id?: string | null;
          storage_path: string;
          superseded_by_id?: string | null;
          title: string;
          uploaded_by_email?: string | null;
          uploaded_by_staff_id?: number | null;
          uploaded_by_uid?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by_email?: string | null;
          asset_id?: string | null;
          byte_size?: number | null;
          created_at?: string;
          doc_kind?: string;
          id?: string;
          maintenance_event_id?: string | null;
          mime_type?: string | null;
          note?: string | null;
          original_filename?: string | null;
          row_version?: number;
          session_item_id?: string | null;
          stock_item_id?: string | null;
          storage_path?: string;
          superseded_by_id?: string | null;
          title?: string;
          uploaded_by_email?: string | null;
          uploaded_by_staff_id?: number | null;
          uploaded_by_uid?: string | null;
        };
        Relationships: [];
      };
      inventory_locations: {
        Row: {
          active: boolean;
          code: string;
          created_at: string;
          id: string;
          location_kind: string;
          name: string;
          note: string | null;
          property_id: number | null;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          code: string;
          created_at?: string;
          id?: string;
          location_kind: string;
          name: string;
          note?: string | null;
          property_id?: number | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          created_at?: string;
          id?: string;
          location_kind?: string;
          name?: string;
          note?: string | null;
          property_id?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      inventory_maintenance_events: {
        Row: {
          asset_id: string;
          cost_eur: number | null;
          created_at: string;
          event_kind: string;
          id: string;
          performed_by_email: string | null;
          performed_by_staff_id: number | null;
          performed_on: string;
          summary: string;
          uk_expense_id: number | null;
          work_order_id: string | null;
        };
        Insert: {
          asset_id: string;
          cost_eur?: number | null;
          created_at?: string;
          event_kind: string;
          id?: string;
          performed_by_email?: string | null;
          performed_by_staff_id?: number | null;
          performed_on?: string;
          summary: string;
          uk_expense_id?: number | null;
          work_order_id?: string | null;
        };
        Update: {
          asset_id?: string;
          cost_eur?: number | null;
          created_at?: string;
          event_kind?: string;
          id?: string;
          performed_by_email?: string | null;
          performed_by_staff_id?: number | null;
          performed_on?: string;
          summary?: string;
          uk_expense_id?: number | null;
          work_order_id?: string | null;
        };
        Relationships: [];
      };
      inventory_session_events: {
        Row: {
          actor_email: string | null;
          actor_uid: string | null;
          event_at: string;
          event_kind: string;
          id: number;
          note: string | null;
          payload: NonNullable<Json>;
          session_id: string;
        };
        Insert: {
          actor_email?: string | null;
          actor_uid?: string | null;
          event_at?: string;
          event_kind: string;
          id?: never;
          note?: string | null;
          payload?: NonNullable<Json>;
          session_id: string;
        };
        Update: {
          actor_email?: string | null;
          actor_uid?: string | null;
          event_at?: string;
          event_kind?: string;
          id?: never;
          note?: string | null;
          payload?: NonNullable<Json>;
          session_id?: string;
        };
        Relationships: [];
      };
      inventory_session_items: {
        Row: {
          asset_id: string | null;
          counted_qty: number | null;
          created_at: string;
          discrepancy_note: string | null;
          draft_category_id: string | null;
          draft_condition: string | null;
          draft_inventory_number: string | null;
          draft_location_id: string | null;
          draft_name: string;
          draft_ownership_kind: string | null;
          draft_sku_code: string | null;
          entered_by_email: string | null;
          entered_by_staff_id: number | null;
          expected_qty: number | null;
          finding_status: string;
          id: string;
          posted_asset_id: string | null;
          posted_at: string | null;
          posted_stock_item_id: string | null;
          row_version: number;
          session_id: string;
          stock_item_id: string | null;
          tracking_type: string;
          unit_code: string | null;
          updated_at: string;
        };
        Insert: {
          asset_id?: string | null;
          counted_qty?: number | null;
          created_at?: string;
          discrepancy_note?: string | null;
          draft_category_id?: string | null;
          draft_condition?: string | null;
          draft_inventory_number?: string | null;
          draft_location_id?: string | null;
          draft_name: string;
          draft_ownership_kind?: string | null;
          draft_sku_code?: string | null;
          entered_by_email?: string | null;
          entered_by_staff_id?: number | null;
          expected_qty?: number | null;
          finding_status?: string;
          id?: string;
          posted_asset_id?: string | null;
          posted_at?: string | null;
          posted_stock_item_id?: string | null;
          row_version?: number;
          session_id: string;
          stock_item_id?: string | null;
          tracking_type: string;
          unit_code?: string | null;
          updated_at?: string;
        };
        Update: {
          asset_id?: string | null;
          counted_qty?: number | null;
          created_at?: string;
          discrepancy_note?: string | null;
          draft_category_id?: string | null;
          draft_condition?: string | null;
          draft_inventory_number?: string | null;
          draft_location_id?: string | null;
          draft_name?: string;
          draft_ownership_kind?: string | null;
          draft_sku_code?: string | null;
          entered_by_email?: string | null;
          entered_by_staff_id?: number | null;
          expected_qty?: number | null;
          finding_status?: string;
          id?: string;
          posted_asset_id?: string | null;
          posted_at?: string | null;
          posted_stock_item_id?: string | null;
          row_version?: number;
          session_id?: string;
          stock_item_id?: string | null;
          tracking_type?: string;
          unit_code?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      inventory_session_participants: {
        Row: {
          active: boolean;
          assigned_category_id: string | null;
          assigned_zone_location_id: string | null;
          id: string;
          joined_at: string;
          role_in_session: string;
          session_id: string;
          staff_id: number;
        };
        Insert: {
          active?: boolean;
          assigned_category_id?: string | null;
          assigned_zone_location_id?: string | null;
          id?: string;
          joined_at?: string;
          role_in_session?: string;
          session_id: string;
          staff_id: number;
        };
        Update: {
          active?: boolean;
          assigned_category_id?: string | null;
          assigned_zone_location_id?: string | null;
          id?: string;
          joined_at?: string;
          role_in_session?: string;
          session_id?: string;
          staff_id?: number;
        };
        Relationships: [];
      };
      inventory_sessions: {
        Row: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        };
        Insert: {
          approval_note?: string | null;
          approved_at?: string | null;
          approved_by_email?: string | null;
          category_id?: string | null;
          closed_at?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          id?: string;
          row_version?: number;
          scope_note?: string | null;
          started_at?: string | null;
          status?: string;
          target_end_at?: string | null;
          title: string;
          updated_at?: string;
          updated_by_email?: string | null;
          zone_location_id?: string | null;
        };
        Update: {
          approval_note?: string | null;
          approved_at?: string | null;
          approved_by_email?: string | null;
          category_id?: string | null;
          closed_at?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          id?: string;
          row_version?: number;
          scope_note?: string | null;
          started_at?: string | null;
          status?: string;
          target_end_at?: string | null;
          title?: string;
          updated_at?: string;
          updated_by_email?: string | null;
          zone_location_id?: string | null;
        };
        Relationships: [];
      };
      inventory_stock_items: {
        Row: {
          active: boolean;
          category_id: string | null;
          created_at: string;
          created_by_email: string | null;
          default_location_id: string | null;
          description: string | null;
          estimated_unit_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          min_qty: number | null;
          name: string;
          opening_import: boolean;
          ownership_kind: string;
          ownership_note: string | null;
          sku_code: string;
          tracking_type: string;
          unit_code: string;
          updated_at: string;
          updated_by_email: string | null;
        };
        Insert: {
          active?: boolean;
          category_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          default_location_id?: string | null;
          description?: string | null;
          estimated_unit_value_eur?: number | null;
          id?: string;
          idempotency_key?: string | null;
          min_qty?: number | null;
          name: string;
          opening_import?: boolean;
          ownership_kind: string;
          ownership_note?: string | null;
          sku_code: string;
          tracking_type?: string;
          unit_code: string;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Update: {
          active?: boolean;
          category_id?: string | null;
          created_at?: string;
          created_by_email?: string | null;
          default_location_id?: string | null;
          description?: string | null;
          estimated_unit_value_eur?: number | null;
          id?: string;
          idempotency_key?: string | null;
          min_qty?: number | null;
          name?: string;
          opening_import?: boolean;
          ownership_kind?: string;
          ownership_note?: string | null;
          sku_code?: string;
          tracking_type?: string;
          unit_code?: string;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Relationships: [];
      };
      inventory_stock_movements: {
        Row: {
          created_at: string;
          created_by_email: string | null;
          created_by_staff_id: number | null;
          from_location_id: string | null;
          id: number;
          idempotency_key: string | null;
          location_id: string | null;
          movement_type: string;
          qty_delta: number;
          reason: string | null;
          session_item_id: string | null;
          stock_item_id: string;
          to_location_id: string | null;
          uk_expense_id: number | null;
          unit_code: string;
        };
        Insert: {
          created_at?: string;
          created_by_email?: string | null;
          created_by_staff_id?: number | null;
          from_location_id?: string | null;
          id?: never;
          idempotency_key?: string | null;
          location_id?: string | null;
          movement_type: string;
          qty_delta: number;
          reason?: string | null;
          session_item_id?: string | null;
          stock_item_id: string;
          to_location_id?: string | null;
          uk_expense_id?: number | null;
          unit_code: string;
        };
        Update: {
          created_at?: string;
          created_by_email?: string | null;
          created_by_staff_id?: number | null;
          from_location_id?: string | null;
          id?: never;
          idempotency_key?: string | null;
          location_id?: string | null;
          movement_type?: string;
          qty_delta?: number;
          reason?: string | null;
          session_item_id?: string | null;
          stock_item_id?: string;
          to_location_id?: string | null;
          uk_expense_id?: number | null;
          unit_code?: string;
        };
        Relationships: [];
      };
      inventory_units: {
        Row: {
          code: string;
          name_bg: string;
          name_en: string;
          name_ru: string;
        };
        Insert: {
          code: string;
          name_bg: string;
          name_en: string;
          name_ru: string;
        };
        Update: {
          code?: string;
          name_bg?: string;
          name_en?: string;
          name_ru?: string;
        };
        Relationships: [];
      };
      staff_inventory_capabilities: {
        Row: {
          can_approve_sessions: boolean;
          can_edit_assets: boolean;
          can_manage_categories: boolean;
          can_session_participate: boolean;
          can_session_review: boolean;
          can_stock_move: boolean;
          can_view: boolean;
          can_write_off: boolean;
          staff_id: number;
          updated_at: string;
          updated_by_email: string | null;
        };
        Insert: {
          can_approve_sessions?: boolean;
          can_edit_assets?: boolean;
          can_manage_categories?: boolean;
          can_session_participate?: boolean;
          can_session_review?: boolean;
          can_stock_move?: boolean;
          can_view?: boolean;
          can_write_off?: boolean;
          staff_id: number;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Update: {
          can_approve_sessions?: boolean;
          can_edit_assets?: boolean;
          can_manage_categories?: boolean;
          can_session_participate?: boolean;
          can_session_review?: boolean;
          can_stock_move?: boolean;
          can_view?: boolean;
          can_write_off?: boolean;
          staff_id?: number;
          updated_at?: string;
          updated_by_email?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_staff_salaries: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: number;
          salary_eur: number | null;
        }[];
      };
      publish_building_document: {
        Args: { p_document_id: string };
        Returns: Database['public']['Tables']['building_documents']['Row'];
      };
      archive_building_document: {
        Args: { p_document_id: string };
        Returns: Database['public']['Tables']['building_documents']['Row'];
      };
      admin_cleanup_unlinked_building_document_attempt: {
        Args: { p_document_id: string; p_storage_path: string };
        Returns: Json;
      };
      publish_general_meeting: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      publish_general_meeting_minutes: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      refresh_meeting_represented_parts: {
        Args: { p_meeting_id: string };
        Returns: number;
      };
      cancel_general_meeting: {
        Args: { p_meeting_id: string; p_reason: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      reschedule_general_meeting: {
        Args: {
          p_meeting_id: string;
          p_meeting_date: string;
          p_meeting_time: string | null;
          p_location: string | null;
          p_meeting_mode: string;
          p_reason: string;
        };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      calculate_general_meeting_quorum: {
        Args: { p_meeting_id: string };
        Returns: Json;
      };
      record_general_meeting_quorum_check: {
        Args: { p_meeting_id: string; p_review_note?: string | null };
        Returns: Json;
      };
      open_general_meeting_registration: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      gm_ensure_registration_open: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      advance_general_meeting_quorum_stage: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      declare_general_meeting_attendance: {
        Args: { p_meeting_id: string; p_property_id: number; p_attendance_mode: string };
        Returns: Database['public']['Tables']['general_meeting_participants']['Row'];
      };
      confirm_general_meeting_attendance: {
        Args: { p_participant_id: string };
        Returns: Database['public']['Tables']['general_meeting_participants']['Row'];
      };
      reject_general_meeting_attendance: {
        Args: { p_participant_id: string; p_reason: string };
        Returns: Database['public']['Tables']['general_meeting_participants']['Row'];
      };
      register_general_meeting_participant: {
        Args: {
          p_meeting_id: string;
          p_property_id: number;
          p_attendance_mode: string;
          p_representation_type: string;
          p_representative_name?: string | null;
          p_confirm?: boolean;
        };
        Returns: Database['public']['Tables']['general_meeting_participants']['Row'];
      };
      mark_general_meeting_participant_left: {
        Args: { p_participant_id: string; p_reason?: string | null };
        Returns: Database['public']['Tables']['general_meeting_participants']['Row'];
      };
      start_general_meeting: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      open_general_meeting_vote: {
        Args: { p_agenda_item_id: string };
        Returns: Database['public']['Tables']['general_meeting_agenda_items']['Row'];
      };
      cast_general_meeting_vote: {
        Args: { p_agenda_item_id: string; p_property_id: number; p_vote: string };
        Returns: Database['public']['Tables']['general_meeting_votes']['Row'];
      };
      record_general_meeting_vote: {
        Args: { p_agenda_item_id: string; p_property_id: number; p_vote: string };
        Returns: Database['public']['Tables']['general_meeting_votes']['Row'];
      };
      close_general_meeting_vote: {
        Args: { p_agenda_item_id: string };
        Returns: Database['public']['Tables']['general_meeting_agenda_items']['Row'];
      };
      set_general_meeting_protocol_result: {
        Args: { p_decision_id: string; p_protocol_result: string; p_override_reason?: string | null };
        Returns: Database['public']['Tables']['general_meeting_decisions']['Row'];
      };
      finish_general_meeting: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      mark_general_meeting_held: {
        Args: { p_meeting_id: string };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      set_general_meeting_online_url: {
        Args: { p_meeting_id: string; p_url: string };
        Returns: undefined;
      };
      get_general_meeting_online_join_url: {
        Args: { p_meeting_id: string };
        Returns: string;
      };
      can_manage_building_governance: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      update_apartment_guest: {
        Args: {
          p_guest_id: number;
          p_first_name: string;
          p_last_name: string;
          p_birth_year?: number | null;
          p_is_child?: boolean;
          p_is_permanent?: boolean;
          p_check_in?: string | null;
          p_check_out?: string | null;
        };
        Returns: Database['public']['Tables']['apartment_guests']['Row'];
      };
      cast_poll_vote: {
        Args: { p_poll_id: number; p_option_id: number; p_property_id: number };
        Returns: {
          poll_id: number;
          status: string;
          result: string | null;
          result_option_id: number | null;
          winner_option_id: number | null;
          winner_weight: number;
          total_building_weight: number;
          accepted: boolean;
        }[];
      };
      list_staff_property_directory: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['properties']['Row'][];
      };
      read_building_settings: {
        Args: Record<string, never>;
        Returns: {
          id: number;
          electricity_mode: string | null;
          water_mode: string | null;
          updated_at: string;
          updated_by: string | null;
          support_rate_eur_per_sqm_year: number | null;
        }[];
      };
      get_building_modules: {
        Args: Record<string, never>;
        Returns: {
          module_key: string;
          enabled: boolean;
        }[];
      };
      get_building_modules_v2: {
        Args: Record<string, never>;
        Returns: {
          module_key: string;
          enabled: boolean;
          default_name: string;
          category: string;
          sort_order: number;
          implemented: boolean;
        }[];
      };
      set_building_module_enabled: {
        Args: { p_module_key: string; p_enabled: boolean };
        Returns: {
          module_key: string;
          enabled: boolean;
        }[];
      };
      install_bootstrap_claim_first_admin: {
        Args: {
          p_approval_token: string;
          p_display_name: string;
        };
        Returns: number;
      };
      install_bootstrap_set_approval: {
        Args: {
          p_approval_token: string;
          p_note?: string | null;
        };
        Returns: undefined;
      };
      install_bootstrap_status: {
        Args: Record<string, never>;
        Returns: Json;
      };
      install_bootstrap_acquire_provision: {
        Args: {
          p_email: string;
        };
        Returns: Json;
      };
      install_bootstrap_record_invite: {
        Args: {
          p_email: string;
          p_auth_user_id?: string | null;
        };
        Returns: undefined;
      };
      admin_list_module_lifecycle: {
        Args: Record<string, never>;
        Returns: {
          installation_key: string;
          module_key: string;
          state: string;
          setup_schema_version: string | null;
          catalog_implemented: boolean;
          building_enabled: boolean;
          last_transition_at: string;
          has_setup_draft: boolean;
        }[];
      };
      list_staff_module_workplace_ready: {
        Args: { p_module_keys?: string[] | null };
        Returns: {
          module_key: string;
          workplace_ready: boolean;
          building_enabled: boolean;
        }[];
      };
      list_work_order_messages: {
        Args: { p_work_order_id: string };
        Returns: {
          id: string;
          work_order_id: string;
          author_staff_id: number | null;
          author_email: string;
          author_name: string;
          body: string;
          created_at: string;
          is_mine: boolean;
        }[];
      };
      post_work_order_message: {
        Args: { p_work_order_id: string; p_body: string };
        Returns: {
          id: string;
          work_order_id: string;
          author_staff_id: number | null;
          author_email: string;
          body: string;
          created_at: string;
        };
      };
      engineer_submit_work_order_expense: {
        Args: {
          p_work_order_id: string;
          p_expense_date: string;
          p_amount: number;
          p_title: string;
          p_photo_urls?: string[] | null;
          p_receipt_absent?: boolean | null;
          p_expense_kind?: string | null;
          p_created_as_role?: string | null;
        };
        Returns: Database['public']['Tables']['uk_expenses']['Row'];
      };
      engineer_submit_expense: {
        Args: {
          p_expense_date: string;
          p_amount: number;
          p_title: string;
          p_budget_category_id: string;
          p_photo_urls?: string[] | null;
          p_description?: string | null;
          p_work_order_id?: string | null;
          p_property_id?: number | null;
          p_common_area?: boolean | null;
          p_receipt_absent?: boolean | null;
          p_created_as_role?: string | null;
        };
        Returns: Database['public']['Tables']['uk_expenses']['Row'];
      };
      engineer_resubmit_expense: {
        Args: {
          p_expense_id: number;
          p_expense_date: string;
          p_amount: number;
          p_title: string;
          p_budget_category_id: string;
          p_photo_urls?: string[] | null;
          p_description?: string | null;
          p_work_order_id?: string | null;
          p_property_id?: number | null;
          p_common_area?: boolean | null;
          p_receipt_absent?: boolean | null;
        };
        Returns: Database['public']['Tables']['uk_expenses']['Row'];
      };
      has_staff_role: { Args: { p_role: string }; Returns: boolean };
      list_staff_with_activation: {
        Args: Record<string, never>;
        Returns: {
          id: number;
          name: string;
          role: string;
          secondary_roles: string[];
          email: string | null;
          phone: string | null;
          active: boolean | null;
          activation_status: string;
        }[];
      };
      lookup_staff_display_names: {
        Args: { p_emails: string[] };
        Returns: {
          email: string;
          name: string;
        }[];
      };
      admin_create_staff_invite: {
        Args: { p_staff_id: number; p_ttl_hours?: number };
        Returns: Json;
      };
      admin_resend_staff_invite: {
        Args: { p_staff_id: number };
        Returns: Json;
      };
      admin_revoke_staff_invites: {
        Args: { p_staff_id: number };
        Returns: number;
      };
      admin_deactivate_staff: {
        Args: { p_staff_id: number };
        Returns: undefined;
      };
      admin_set_staff_invite_delivery: {
        Args: {
          p_invite_id: string;
          p_delivery_status: string;
          p_delivery_error?: string | null;
        };
        Returns: undefined;
      };
      accept_staff_invite: {
        Args: { p_token: string; p_mark_accepted?: boolean };
        Returns: Json;
      };
      admin_return_uk_expense: {
        Args: { p_expense_id: number; p_review_note: string };
        Returns: Database['public']['Tables']['uk_expenses']['Row'];
      };
      staff_can_access_work_order: {
        Args: { p_work_order_id: string };
        Returns: boolean;
      };
      admin_transition_module_lifecycle: {
        Args: {
          p_module_key: string;
          p_to_state: string;
          p_reason?: string | null;
        };
        Returns: {
          module_key: string;
          state: string;
          last_transition_at: string;
        }[];
      };
      admin_save_module_setup_progress: {
        Args: {
          p_module_key: string;
          p_current_step: string | null;
          p_draft: Json;
          p_validation_errors?: Json;
          p_setup_schema_version?: string;
        };
        Returns: Json;
      };
      admin_get_module_setup_progress: {
        Args: { p_module_key: string };
        Returns: Json;
      };
      admin_create_module_import_batch: {
        Args: {
          p_module_key: string;
          p_schema_version: string;
          p_source: string;
          p_file_name: string | null;
          p_preview: Json;
          p_row_count: number;
          p_create_count: number;
          p_update_count: number;
          p_skip_count: number;
          p_error_count: number;
          p_error_report?: Json;
        };
        Returns: Json;
      };
      admin_commit_module_import_batch: {
        Args: { p_batch_id: string };
        Returns: Json;
      };
      admin_list_module_import_batches: {
        Args: { p_module_key?: string | null; p_limit?: number };
        Returns: Json;
      };
      module_lifecycle_transition_allowed: {
        Args: { p_from: string; p_to: string };
        Returns: boolean;
      };
      current_staff_id: {
        Args: Record<string, never>;
        Returns: number;
      };
      list_tariffs: {
        Args: {
          p_module_key?: string | null;
          p_active_only?: boolean;
          p_limit?: number;
        };
        Returns: {
          tariff_id: string;
          tariff_key: string;
          module_key: string;
          default_name: string;
          unit_code: string;
          currency: string;
          calculation_type: string;
          billing_period: string | null;
          application_basis: string;
          governance_type: string;
          component_keys: string[];
          active: boolean;
          current_version_id: string | null;
          current_valid_from: string | null;
          current_rates: Record<string, number> | null;
          current_basis_type: string | null;
          current_basis_note: string | null;
          current_basis_date: string | null;
          current_published_at: string | null;
          current_legacy_author: string | null;
          nearest_future_version_id: string | null;
          nearest_future_valid_from: string | null;
          nearest_future_rates: Record<string, number> | null;
          nearest_future_basis_type: string | null;
          nearest_future_basis_note: string | null;
          nearest_future_basis_date: string | null;
          nearest_future_published_at: string | null;
          current_rates_legal: Record<string, number> | null;
          nearest_future_rates_legal: Record<string, number> | null;
        }[];
      };
      list_tariff_history: {
        Args: {
          p_tariff_id: string;
          p_status?: string | null;
          p_valid_from_from?: string | null;
          p_valid_from_to?: string | null;
          p_cursor_valid_from?: string | null;
          p_cursor_id?: string | null;
          p_limit?: number;
        };
        Returns: {
          version_id: string;
          tariff_id: string;
          valid_from: string;
          status: string;
          rates: Record<string, number> | null;
          basis_type: string;
          basis_reference: string | null;
          basis_date: string | null;
          basis_note: string;
          decision_id: string | null;
          published_at: string;
          published_by: string | null;
          legacy_author: string | null;
          cancelled_at: string | null;
          cancellation_reason: string | null;
        }[];
      };
      publish_tariff_version: {
        Args: {
          p_tariff_id: string;
          p_rates: Record<string, number> | {
            natural?: Record<string, number>;
            legal?: Record<string, number>;
          };
          p_basis_type: string;
          p_basis_note: string;
          p_idempotency_key: string;
          p_application_year?: number | null;
          p_valid_from?: string | null;
          p_basis_reference?: string | null;
          p_basis_date?: string | null;
          p_decision_id?: string | null;
          /** support_fee only: gross_area | ideal_parts_area */
          p_quantity_basis?: string | null;
        };
        Returns: {
          version_id: string;
          tariff_id: string;
          valid_from: string;
          status: string;
          rates: Record<string, number> | null;
          published_at: string;
        }[];
      };
      cancel_future_tariff_version: {
        Args: {
          p_version_id: string;
          p_reason: string;
          p_cancellation_idempotency_key: string;
        };
        Returns: {
          version_id: string;
          status: string;
          cancelled_at: string | null;
        }[];
      };
      get_applicable_utility_tariff: {
        Args: {
          p_tariff_key: string;
          p_on_date?: string | null;
        };
        Returns: {
          tariff_version_id: string;
          tariff_key: string;
          valid_from: string;
          rates: Record<string, number> | null;
        }[];
      };
      get_applicable_support_tariff: {
        Args: {
          p_billing_year?: number | null;
        };
        Returns: {
          tariff_version_id: string;
          valid_from: string;
          rate_eur_per_sqm_year: number;
          billing_year: number;
        }[];
      };
      support_fee_base_amount_for_year: {
        Args: {
          p_property_id: number;
          p_billing_year: number;
        };
        Returns: number;
      };
      list_work_orders_admin: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          title: string;
          instructions: string | null;
          status: string;
          priority: string;
          assigned_staff_id: number | null;
          assignee_name: string | null;
          assignee_role: string | null;
          scheduled_for: string | null;
          target_property_id: number | null;
          apartment_number: string | null;
          location_description: string | null;
          source_type: string;
          request_id: number | null;
          request_subject: string | null;
          requester_name: string | null;
          requester_phone: string | null;
          internet_action: string | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
          completion_note: string | null;
        }[];
      };
      list_my_work_orders: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          title: string;
          instructions: string | null;
          status: string;
          priority: string;
          scheduled_for: string | null;
          target_property_id: number | null;
          apartment_number: string | null;
          location_description: string | null;
          request_id: number | null;
          request_subject: string | null;
          requester_name: string | null;
          requester_phone: string | null;
          completed_at: string | null;
          completion_note: string | null;
          labor_cost_eur: number | null;
          created_at: string;
          internet_action: string | null;
          request_photo_url: string | null;
        }[];
      };
      list_engineer_internet_workplace: {
        Args: Record<string, never>;
        Returns: {
          work_order_id: string;
          title: string;
          instructions: string | null;
          wo_status: string;
          priority: string;
          internet_action: string | null;
          apartment_number: string | null;
          property_id: number | null;
          section_code: string | null;
          block_code: string | null;
          subscription_id: string | null;
          subscription_status: string | null;
          disable_reason: string | null;
          period_end: string | null;
          claimable: boolean;
          assigned_to_me: boolean;
          created_at: string;
          completed_at: string | null;
        }[];
      };
      list_claimable_requests: {
        Args: Record<string, never>;
        Returns: {
          request_id: number;
          subject: string | null;
          description: string | null;
          category: string | null;
          priority: string | null;
          owner_name: string | null;
          owner_phone: string | null;
          property_id: number | null;
          apartment_number: string | null;
          created_at: string;
          photo_url: string | null;
        }[];
      };
      claim_request_as_work_order: {
        Args: { p_request_id: number };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      get_request_work_order_context: {
        Args: { p_request_id: number };
        Returns: {
          request_id: number;
          subject: string | null;
          description: string | null;
          category: string | null;
          priority: string | null;
          status: string | null;
          owner_name: string | null;
          owner_phone: string | null;
          property_id: number | null;
          apartment_number: string | null;
          created_at: string;
          work_priority: string;
        }[];
      };
      get_staff_work_profile: {
        Args: { p_staff_id: number };
        Returns: {
          staff_id: number;
          can_self_claim_requests: boolean;
          can_receive_work_orders: boolean;
          categories: string[];
        }[];
      };
      set_staff_work_profile: {
        Args: {
          p_staff_id: number;
          p_can_self_claim_requests: boolean;
          p_can_receive_work_orders: boolean;
          p_categories: string[];
        };
        Returns: undefined;
      };
      get_my_work_claim_profile: {
        Args: Record<string, never>;
        Returns: {
          staff_id: number;
          can_self_claim_requests: boolean;
          can_receive_work_orders: boolean;
          can_see_my_tasks: boolean;
          categories: string[];
        }[];
      };
      list_work_order_assignees: {
        Args: Record<string, never>;
        Returns: {
          id: number;
          name: string;
          role: string;
        }[];
      };
      create_work_order: {
        Args: {
          p_title: string;
          p_instructions?: string | null;
          p_priority?: string;
          p_assigned_staff_id?: number | null;
          p_scheduled_for?: string | null;
          p_target_property_id?: number | null;
          p_location_description?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      create_work_order_from_request: {
        Args: {
          p_request_id: number;
          p_title?: string | null;
          p_instructions?: string | null;
          p_priority?: string;
          p_assigned_staff_id?: number | null;
          p_scheduled_for?: string | null;
          p_location_description?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      assign_work_order: {
        Args: { p_work_order_id: string; p_assigned_staff_id: number | null };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      cancel_work_order: {
        Args: { p_work_order_id: string };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      start_work_order: {
        Args: { p_work_order_id: string };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      return_request_to_work: {
        Args: { p_request_id: number };
        Returns: Database['public']['Tables']['requests']['Row'];
      };
      list_request_work_orders: {
        Args: { p_request_id: number };
        Returns: {
          id: string;
          title: string;
          status: string;
          assigned_staff_id: number | null;
          assignee_name: string | null;
          completed_at: string | null;
          completion_note: string | null;
          created_at: string;
        }[];
      };
      complete_work_order: {
        Args: {
          p_work_order_id: string;
          p_completion_note?: string | null;
          p_labor_cost_eur?: number | null;
        };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      owner_list_request_work_finance: {
        Args: { p_request_ids: number[] };
        Returns: {
          request_id: number;
          labor_cost_eur: number | null;
          work_order_id: string | null;
          work_order_status: string | null;
          expense_id: number | null;
          expense_title: string | null;
          expense_amount: number | null;
          expense_status: string | null;
          receipt_absent: boolean;
          photo_urls: string[];
        }[];
      };
      set_utility_information_mode: {
        Args: { p_utility: string; p_mode: string };
        Returns: {
          id: number;
          electricity_mode: string | null;
          water_mode: string | null;
          updated_at: string;
          updated_by: string | null;
        }[];
      };
      set_support_rate_eur_per_sqm_year: {
        Args: { p_rate: number };
        Returns: {
          id: number;
          support_rate_eur_per_sqm_year: number;
          updated_at: string;
          updated_by: string | null;
        }[];
      };
      set_poll_lifecycle: {
        Args: { p_poll_id: number; p_close: boolean };
        Returns: Database['public']['Tables']['polls']['Row'];
      };
      get_poll_tallies: {
        Args: Record<string, never>;
        Returns: {
          poll_id: number;
          option_id: number;
          option_weight: number;
          apartment_count: number;
          total_building_weight: number;
          percentage: number;
        }[];
      };
      owner_poll_ballot_preview: {
        Args: Record<string, never>;
        Returns: {
          property_id: number;
          registry_people_id: number | null;
          vote_weight: number;
          exclusion_reason: string | null;
        }[];
      };
      can_manage_support_fees: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      record_support_payment: {
        Args: {
          p_property_id: number;
          p_amount: number;
          p_note: string | null;
          p_idempotency_key: string;
          p_effective_at?: string | null;
          p_waive_assessment_id?: string | null;
          p_waive_reason?: string | null;
          p_waive_idempotency_key?: string | null;
          p_billing_year?: number | null;
        };
        Returns: Json;
      };
      quote_support_fee_year_payment: {
        Args: {
          p_property_id: number;
          p_billing_year: number;
          p_effective_at?: string | null;
        };
        Returns: Json;
      };
      charge_support_fee: {
        Args: { p_property_id: number; p_period: string };
        Returns: Json;
      };
      charge_support_fee_bulk: {
        Args: { p_period: string };
        Returns: Json;
      };
      support_fee_launch_context: {
        Args: Record<string, never>;
        Returns: Json;
      };
      support_fee_year_charge_context: {
        Args: { p_billing_year: number };
        Returns: Json;
      };
      upsert_support_fee_annual_policy: {
        Args: {
          p_billing_year: number;
          p_enabled: boolean;
          p_early_discount_percent: number;
          p_late_increase_percent: number;
          p_early_payment_deadline: string | null;
        };
        Returns: Database['public']['Tables']['support_fee_annual_policies']['Row'];
      };
      publish_support_fee_annual_policy: {
        Args: { p_billing_year: number };
        Returns: Database['public']['Tables']['support_fee_annual_policies']['Row'];
      };
      close_support_fee_annual_policy: {
        Args: { p_billing_year: number };
        Returns: Database['public']['Tables']['support_fee_annual_policies']['Row'];
      };
      preview_support_fee_year: {
        Args: { p_property_id: number; p_billing_year: number };
        Returns: Json;
      };
      finalize_support_fee_assessment: {
        Args: { p_property_id: number; p_billing_year: number };
        Returns: Json;
      };
      finalize_support_fee_year: {
        Args: { p_billing_year: number };
        Returns: Json;
      };
      record_support_fee_assessment_correction: {
        Args: { p_assessment_id: string; p_amount: number; p_reason: string };
        Returns: Json;
      };
      waive_support_fee_late_increase: {
        Args: {
          p_assessment_id: string;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      set_support_fee_assessment_terms: {
        Args: {
          p_assessment_id: string;
          p_surcharge_mode: string;
          p_individual_discount_percent: number;
          p_reason: string;
          p_idempotency_key?: string;
          p_individual_surcharge_percent?: number;
        };
        Returns: Json;
      };
      reverse_support_payment: {
        Args: {
          p_ledger_id: number;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      void_support_fee_assessment: {
        Args: {
          p_assessment_id: string;
          p_reason: string;
          p_idempotency_key: string;
          /** E2.3-D: required; must match assessment.property_id (migration 20261019120000). */
          p_expected_property_id: number;
        };
        Returns: Json;
      };
      restore_support_fee_assessment: {
        Args: {
          p_assessment_id: string;
          p_reason: string;
          p_idempotency_key: string;
          /** E2.3-D: required; must match assessment.property_id. */
          p_expected_property_id: number;
        };
        Returns: Json;
      };
      /** IS-4: inventarise opening SF state (no synthetic payments). Admin only. */
      import_support_fee_opening_state: {
        Args: {
          p_property_id: number;
          p_billing_year: number;
          p_obligation_type: string;
          p_assessed_amount: number;
          p_historically_paid_amount: number;
          p_remaining_debt: number;
          p_opening_overpayment: number;
          p_transition_date: string;
          p_source_reference: string | null;
          p_notes: string | null;
          p_idempotency_key: string;
          p_batch_id?: string | null;
        };
        Returns: Json;
      };
      /** IS-8: inventarise Capital Repair opening state (no synthetic payments/charges). Admin only. */
      import_capital_repair_opening_state: {
        Args: {
          p_property_id: number;
          p_billing_year: number;
          p_obligation_type: string;
          p_assessed_amount: number;
          p_historically_paid_amount: number;
          p_remaining_debt: number;
          p_opening_overpayment: number;
          p_transition_date: string;
          p_source_reference: string | null;
          p_notes: string | null;
          p_idempotency_key: string;
          p_assessment_title?: string | null;
          p_batch_id?: string | null;
        };
        Returns: Json;
      };
      import_internet_opening_state: {
        Args: {
          p_property_id: number;
          p_status: string;
          p_tariff_key: string;
          p_connection_date: string | null;
          p_transition_date: string;
          p_paid_through: string | null;
          p_opening_debt: number;
          p_opening_credit: number;
          p_source_reference: string | null;
          p_notes: string | null;
          p_idempotency_key: string;
          p_batch_id?: string | null;
        };
        Returns: Json;
      };
      import_uk_expense_opening_row: {
        Args: {
          p_source_ref: string;
          p_title: string;
          p_expense_date: string;
          p_amount: number;
          p_transition_date: string;
          p_category_code?: string | null;
          p_source_document?: string | null;
          p_notes?: string | null;
          p_idempotency_key: string;
          p_batch_id?: string | null;
        };
        Returns: Json;
      };
      record_support_payment_for_year: {
        Args: {
          p_property_id: number;
          p_amount: number;
          p_billing_year: number;
          p_note: string | null;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      support_fee_base_amount: {
        Args: { p_property_id: number };
        Returns: number;
      };
      support_fee_early_deadline: {
        Args: { p_billing_year: number };
        Returns: string;
      };
      support_fee_year_start: {
        Args: { p_billing_year: number };
        Returns: string;
      };
      assign_water_meter: {
        Args: {
          p_property_id: number;
          p_meter_number: string;
          p_initial_reading: number;
          p_installed_at: string;
        };
        Returns: Database['public']['Tables']['water_meters']['Row'][];
      };
      assign_electricity_meter: {
        Args: {
          p_property_id: number;
          p_meter_number: string;
          p_initial_day_reading: number;
          p_initial_night_reading: number;
          p_installed_at: string;
        };
        Returns: Database['public']['Tables']['electricity_meters']['Row'][];
      };
      replace_electricity_meter: {
        Args: {
          p_property_id: number;
          p_new_meter_number: string;
          p_initial_day_reading: number;
          p_initial_night_reading: number;
          p_installed_at: string;
          p_replacement_reason: string;
        };
        Returns: Database['public']['Tables']['electricity_meters']['Row'][];
      };
      register_water_opening_reading: {
        Args: {
          p_property_id: number;
          p_current_value: number;
          p_reading_date: string;
          p_source_reference: string;
          p_idempotency_key: string;
        };
        Returns: Database['public']['Tables']['water_readings']['Row'][];
      };
      register_electricity_opening_reading: {
        Args: {
          p_property_id: number;
          p_day_reading: number;
          p_night_reading: number;
          p_reading_date: string;
          p_source_reference: string;
          p_idempotency_key: string;
        };
        Returns: {
          day_reading_id: number;
          night_reading_id: number;
          property_id: number;
          meter_id: string;
          reading_date: string;
          day_value: number;
          night_value: number;
        }[];
      };
      correct_water_reading: {
        Args: {
          p_reading_id: string;
          p_corrected_value: number;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: Database['public']['Tables']['water_readings']['Row'][];
      };
      correct_electricity_reading: {
        Args: {
          p_day_reading_id: number;
          p_night_reading_id: number;
          p_corrected_day: number;
          p_corrected_night: number;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: {
          day_reading_id: number;
          night_reading_id: number;
          property_id: number;
          reading_date: string;
          day_value: number;
          night_value: number;
        }[];
      };
      replace_water_meter: {
        Args: {
          p_property_id: number;
          p_new_meter_number: string;
          p_new_initial_reading: number;
          p_reason: string;
          p_installed_at: string;
        };
        Returns: Database['public']['Tables']['water_meters']['Row'][];
      };
      set_water_tariff: {
        Args: {
          p_price_eur_per_m3: number;
          p_valid_from: string;
          p_note: string | null;
        };
        Returns: Database['public']['Tables']['water_tariffs']['Row'][];
      };
      record_water_payment: {
        Args: {
          p_property_id: number;
          p_amount_eur: number;
          p_note: string | null;
          p_idempotency_key: string;
        };
        Returns: {
          ledger_id: string;
          property_id: number;
          amount_eur: number;
          note: string | null;
          created_at: string;
        }[];
      };
      submit_water_reading: {
        Args: {
          p_property_id: number;
          p_current_value: number;
          p_reading_date: string;
          p_idempotency_key: string;
          p_meter_id?: string | null;
        };
        Returns: {
          reading_id: string;
          property_id: number;
          meter_id: string;
          meter_number: string;
          reading_date: string;
          previous_value: number;
          current_value: number;
          consumption_m3: number;
          tariff_eur_per_m3: number;
          charge_amount_eur: number;
          charge_created: boolean;
        }[];
      };
      property_ownership_composition: {
        Args: {
          p_property_id: number;
          p_as_of?: string | null;
        };
        Returns: string;
      };
      submit_electricity_reading: {
        Args: {
          p_property_id: number;
          p_day_reading: number;
          p_night_reading: number;
          p_reading_date: string;
          p_idempotency_key: string;
          p_meter_id?: string | null;
        };
        Returns: {
          day_reading_id: number;
          night_reading_id: number;
          property_id: number;
          reading_date: string;
          previous_day: number;
          current_day: number;
          consumption_day: number;
          previous_night: number;
          current_night: number;
          consumption_night: number;
          submitted_source: string;
          day_tariff_eur_per_kwh: number;
          night_tariff_eur_per_kwh: number;
          day_amount_eur: number;
          night_amount_eur: number;
          total_amount_eur: number;
          charge_created: boolean;
        }[];
      };
      quote_electricity_legal_charge: {
        Args: {
          p_day_reading_id: number;
          p_night_reading_id: number;
          p_day_rate: number;
          p_night_rate: number;
        };
        Returns: {
          consumption_day: number;
          consumption_night: number;
          day_amount_eur: number;
          night_amount_eur: number;
          total_amount_eur: number;
        }[];
      };
      confirm_electricity_legal_charge: {
        Args: {
          p_day_reading_id: number;
          p_night_reading_id: number;
          p_day_rate: number;
          p_night_rate: number;
          p_idempotency_key: string;
        };
        Returns: {
          charge_id: string;
          property_id: number;
          day_reading_id: number;
          night_reading_id: number;
          day_tariff_eur_per_kwh: number;
          night_tariff_eur_per_kwh: number;
          day_amount_eur: number;
          night_amount_eur: number;
          total_amount_eur: number;
          charge_created: boolean;
          recorded_by_email: string;
          confirmed_at: string;
        }[];
      };
      admin_get_electricity_legal_month_rate: {
        Args: {
          p_year?: number | null;
          p_month?: number | null;
        };
        Returns: {
          billing_year: number;
          billing_month: number;
          day_rate_eur_per_kwh: number | null;
          night_rate_eur_per_kwh: number | null;
          approved_at: string | null;
          approved_by_email: string | null;
          pending_count: number;
        }[];
      };
      admin_list_electricity_legal_month_rates: {
        Args: {
          p_limit?: number;
        };
        Returns: {
          id: string;
          billing_year: number;
          billing_month: number;
          day_rate_eur_per_kwh: number;
          night_rate_eur_per_kwh: number;
          approved_at: string;
          approved_by_email: string;
          event_kind: string;
          reason: string | null;
        }[];
      };
      admin_correct_electricity_legal_month_rate: {
        Args: {
          p_day_rate: number;
          p_night_rate: number;
          p_reason: string;
          p_year?: number | null;
          p_month?: number | null;
        };
        Returns: {
          billing_year: number;
          billing_month: number;
          day_rate_eur_per_kwh: number;
          night_rate_eur_per_kwh: number;
          approved_at: string;
          charged_count: number;
          pending_remaining: number;
        }[];
      };
      admin_approve_electricity_legal_month_rate: {
        Args: {
          p_day_rate: number;
          p_night_rate: number;
          p_year?: number | null;
          p_month?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: {
          billing_year: number;
          billing_month: number;
          day_rate_eur_per_kwh: number;
          night_rate_eur_per_kwh: number;
          approved_at: string;
          charged_count: number;
          pending_remaining: number;
        }[];
      };
      admin_set_electricity_meter_billing_subject: {
        Args: {
          p_meter_id: string;
          p_subject: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      admin_list_electricity_meter_billing_subject_history: {
        Args: {
          p_meter_id: string;
          p_limit?: number;
        };
        Returns: {
          id: number;
          meter_id: string;
          property_id: number;
          from_subject: string | null;
          to_subject: string;
          reason: string;
          changed_by_email: string;
          changed_at: string;
        }[];
      };
      admin_list_pending_electricity_readings: {
        Args: Record<string, never>;
        Returns: {
          day_reading_id: number;
          night_reading_id: number;
          property_id: number;
          apartment_number: string;
          meter_number: string | null;
          reading_date: string;
          previous_day: number;
          previous_day_date: string | null;
          current_day: number;
          previous_night: number;
          previous_night_date: string | null;
          current_night: number;
          consumption_day: number;
          consumption_night: number;
          composition: string;
          block_reason: string | null;
        }[];
      };
      set_electricity_tariff: {
        Args: {
          p_day_price_eur_per_kwh: number;
          p_night_price_eur_per_kwh: number;
          p_valid_from: string;
          p_note: string | null;
        };
        Returns: Database['public']['Tables']['electricity_tariffs']['Row'][];
      };
      record_electricity_payment: {
        Args: {
          p_property_id: number;
          p_amount_eur: number;
          p_note: string | null;
          p_idempotency_key: string;
        };
        Returns: {
          ledger_id: string;
          property_id: number;
          amount_eur: number;
          note: string | null;
          created_at: string;
        }[];
      };
      get_electricity_balance: {
        Args: { p_property_id: number };
        Returns: {
          charged_eur: number;
          paid_eur: number;
          adjustments_debit_eur: number;
          adjustments_credit_eur: number;
          balance_eur: number;
          debt_eur: number;
          overpayment_eur: number;
        }[];
      };
      create_capital_repair_assessment: {
        Args: {
          p_title: string;
          p_description: string | null;
          p_decision_date: string;
          p_due_date: string | null;
        };
        Returns: Database['public']['Tables']['capital_repair_assessments']['Row'][];
      };
      charge_capital_repair_year_bulk: {
        Args: {
          p_billing_year: number;
          p_note?: string | null;
        };
        Returns: Json;
      };
      charge_capital_repair_bulk: {
        Args: {
          p_assessment_id: string;
          p_billing_year: number;
          p_note: string | null;
        };
        Returns: Json;
      };
      get_capital_repair_fund_totals: {
        Args: Record<string, never>;
        Returns: {
          charged_eur: number;
          paid_eur: number;
          balance_eur: number;
          apartments_with_debt: number;
        }[];
      };
      ensure_capital_repair_year_assessment: {
        Args: {
          p_billing_year: number;
        };
        Returns: string;
      };
      capital_repair_launch_context: {
        Args: Record<string, never>;
        Returns: Json;
      };
      capital_repair_year_charge_context: {
        Args: { p_billing_year: number };
        Returns: Json;
      };
      capital_repair_min_charge_year: {
        Args: Record<string, never>;
        Returns: number;
      };
      capital_repair_launch_year_blocks: {
        Args: { p_billing_year: number };
        Returns: boolean;
      };
      charge_capital_repair: {
        Args: {
          p_property_id: number;
          p_assessment_id: string;
          p_billing_year: number;
          p_note: string | null;
          p_idempotency_key: string;
        };
        Returns: {
          ledger_id: string;
          property_id: number;
          assessment_id: string;
          amount_eur: number;
          note: string | null;
          created_at: string;
        }[];
      };
      capital_repair_charge_amount_for_year: {
        Args: {
          p_property_id: number;
          p_billing_year: number;
        };
        Returns: {
          tariff_version_id: string;
          valid_from: string;
          subject_kind: string;
          area_sqm: number;
          rate_eur_per_sqm_year: number;
          amount_eur: number;
          apartment_number: string | null;
        }[];
      };
      get_applicable_capital_tariff: {
        Args: {
          p_billing_year?: number | null;
        };
        Returns: {
          tariff_version_id: string;
          valid_from: string;
          amount_eur: number;
          rate_natural_eur: number;
          rate_legal_eur: number;
          billing_year: number;
          currency: string;
          unit_code: string;
        }[];
      };
      get_applicable_internet_tariff: {
        Args: { p_on_date?: string | null };
        Returns: {
          tariff_version_id: string;
          tariff_key: string;
          valid_from: string;
          rates: Json;
        }[];
      };
      compute_internet_amount: {
        Args: { p_days: number; p_on_date?: string | null };
        Returns: {
          days: number;
          month_cycles: number;
          remainder_days: number;
          day_rate_eur: number;
          month_rate_eur: number;
          amount_eur: number;
          tariff_version_id: string;
        }[];
      };
      compute_internet_period_quote: {
        Args: {
          p_period_start: string;
          p_period_end: string;
          p_billing_method: string;
          p_on_date?: string | null;
        };
        Returns: {
          calendar_days: number;
          package_count: number;
          extra_days: number;
          package_rate_eur: number;
          day_rate_eur: number;
          amount_eur: number;
          tariff_version_id: string;
          billing_method: string;
        }[];
      };
      confirm_internet_paid_period: {
        Args: {
          p_property_id: number;
          p_period_start: string;
          p_period_end: string;
          p_billing_method: string;
          p_idempotency_key: string;
        };
        Returns: {
          period_id: string;
          subscription_id: string;
          ledger_id: string | null;
          calendar_days: number;
          package_count: number;
          extra_days: number;
          package_rate_eur: number;
          day_rate_eur: number;
          amount_eur: number;
          billing_method: string;
          charge_created: boolean;
        }[];
      };
      compute_internet_monthly_amount: {
        Args: { p_on_date?: string | null };
        Returns: {
          month_rate_eur: number;
          amount_eur: number;
          tariff_version_id: string;
        }[];
      };
      request_internet_connect: {
        Args: {
          p_property_id: number;
          p_idempotency_key?: string | null;
        };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      request_internet_extend: {
        Args: {
          p_property_id: number;
          p_idempotency_key?: string | null;
        };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      cancel_internet_connect_request: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      request_internet_disconnect: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      admin_internet_disconnect_debt: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      admin_request_internet_disable: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      admin_request_internet_enable: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['internet_subscriptions']['Row'];
      };
      internet_paid_through_base: {
        Args: { p_property_id: number };
        Returns: string | null;
      };
      internet_paid_through_effective: {
        Args: { p_property_id: number; p_on_date?: string | null };
        Returns: string | null;
      };
      record_internet_payment: {
        Args: {
          p_property_id: number;
          p_amount_eur: number;
          p_note: string | null;
          p_idempotency_key: string;
        };
        Returns: {
          ledger_id: string;
          property_id: number;
          amount_eur: number;
          note: string | null;
          created_at: string;
        }[];
      };
      process_internet_debt_disconnects: {
        Args: { p_grace_days?: number };
        Returns: {
          created: number;
          skipped: number;
          grace_days: number;
          sofia_today: string;
        };
      };
      internet_after_payment_work_orders: {
        Args: { p_property_id: number };
        Returns: {
          balance_eur: number;
          cancelled_debt_disable: boolean;
          enabled_on_payment: boolean;
        };
      };
      get_internet_balance: {
        Args: { p_property_id: number };
        Returns: {
          charged_eur: number;
          paid_eur: number;
          adjustments_debit_eur: number;
          adjustments_credit_eur: number;
          balance_eur: number;
        }[];
      };
      get_internet_fund_totals: {
        Args: Record<string, never>;
        Returns: {
          active_count: number;
          inactive_count: number;
          pending_enable_count: number;
          pending_disable_count: number;
          charged_eur: number;
          paid_eur: number;
          balance_eur: number;
        }[];
      };
      get_property_service_lock: {
        Args: { p_property_id: number };
        Returns: {
          active: boolean;
          reason_code: string | null;
          locked_at: string | null;
          admin_note: string | null;
          scopes: string[];
        }[];
      };
      list_property_service_locks: {
        Args: Record<string, never>;
        Returns: {
          lock_id: string;
          property_id: number;
          apartment_number: string;
          owner_name: string | null;
          active: boolean;
          reason_code: string;
          admin_note: string | null;
          locked_at: string;
          locked_by_email: string | null;
          scopes: string[];
        }[];
      };
      admin_lock_property_services: {
        Args: {
          p_property_id: number;
          p_note?: string | null;
          p_scopes?: string[] | null;
        };
        Returns: {
          id: string;
          property_id: number;
          active: boolean;
          reason_code: string;
          admin_note: string | null;
          locked_by: string;
          locked_at: string;
          unlocked_by: string | null;
          unlocked_at: string | null;
          created_at: string;
          scopes: string[];
        };
      };
      list_property_service_lock_events: {
        Args: { p_property_id?: number | null; p_limit?: number };
        Returns: {
          event_id: string;
          property_id: number;
          apartment_number: string;
          owner_name: string | null;
          lock_id: string | null;
          event_type: string;
          reason_code: string | null;
          admin_note: string | null;
          actor_email: string | null;
          created_at: string;
          scopes: string[];
        }[];
      };
      admin_unlock_property_services: {
        Args: { p_property_id: number };
        Returns: {
          id: string;
          property_id: number;
          active: boolean;
          reason_code: string;
          admin_note: string | null;
          locked_by: string;
          locked_at: string;
          unlocked_by: string | null;
          unlocked_at: string | null;
          created_at: string;
        };
      };
      list_claimable_system_work_orders: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          title: string;
          instructions: string | null;
          status: string;
          priority: string;
          apartment_number: string | null;
          internet_action: string | null;
          created_at: string;
        }[];
      };
      claim_system_work_order: {
        Args: { p_work_order_id: string };
        Returns: Database['public']['Tables']['work_orders']['Row'];
      };
      list_internet_work_orders: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          title: string;
          instructions: string | null;
          status: string;
          priority: string;
          internet_action: string | null;
          assigned_staff_id: number | null;
          assignee_name: string | null;
          apartment_number: string | null;
          property_id: number | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
          completion_note: string | null;
        }[];
      };
      get_internet_open_task_counts: {
        Args: Record<string, never>;
        Returns: {
          claimable_count: number;
          my_open_count: number;
          open_total: number;
        }[];
      };
      record_capital_repair_payment: {
        Args: {
          p_property_id: number;
          p_amount_eur: number;
          p_note: string | null;
          p_idempotency_key: string;
        };
        Returns: {
          ledger_id: string;
          property_id: number;
          amount_eur: number;
          note: string | null;
          created_at: string;
        }[];
      };
      get_water_balance: {
        Args: { p_property_id: number };
        Returns: {
          charged_eur: number;
          paid_eur: number;
          adjustments_debit_eur: number;
          adjustments_credit_eur: number;
          balance_eur: number;
        }[];
      };
      get_capital_repair_balance: {
        Args: { p_property_id: number };
        Returns: {
          charged_eur: number;
          paid_eur: number;
          adjustments_debit_eur: number;
          adjustments_credit_eur: number;
          balance_eur: number;
        }[];
      };
      submit_property_book_change: {
        Args: { p_property_id: number; p_message: string; p_payload?: Json };
        Returns: number;
      };
      property_ideal_parts_overview: {
        Args: Record<string, never>;
        Returns: {
          property_count: number;
          filled_count: number;
          null_count: number;
          sum_percent: number | null;
          needs_review: boolean;
        }[];
      };
      can_read_property_book: {
        Args: { p_property_id: number };
        Returns: boolean;
      };
      admin_upsert_staff: {
        Args: {
          p_id: number | null;
          p_name: string;
          p_role: string;
          p_email: string | null;
          p_phone: string | null;
          p_active: boolean;
          p_salary_eur: number | null;
        };
        Returns: number;
      };
      admin_set_staff_secondary_roles: {
        Args: {
          p_staff_id: number;
          p_roles: string[];
        };
        Returns: string[];
      };
      owner_create_cleaning_order: {
        Args: {
          p_property_id: number;
          p_service_kind: string;
          p_preferred_date?: string | null;
          p_time_slot?: string;
          p_note?: string | null;
        };
        Returns: Database['public']['Tables']['cleaning_orders']['Row'];
      };
      owner_list_my_cleaning_orders: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['cleaning_orders']['Row'][];
      };
      owner_cancel_cleaning_order: {
        Args: { p_order_id: string };
        Returns: Database['public']['Tables']['cleaning_orders']['Row'];
      };
      owner_count_unseen_done_cleaning_orders: {
        Args: { p_property_id: number };
        Returns: number;
      };
      owner_mark_cleaning_orders_seen: {
        Args: { p_property_id: number };
        Returns: number;
      };
      owner_mark_announcement_read: {
        Args: { p_announcement_id: number };
        Returns: undefined;
      };
      owner_list_my_announcement_reads: {
        Args: Record<string, never>;
        Returns: {
          announcement_id: number;
          read_at: string;
        }[];
      };
      admin_set_announcement_archived: {
        Args: { p_announcement_id: number; p_archived: boolean };
        Returns: Database['public']['Tables']['announcements']['Row'];
      };
      admin_announcement_read_stats: {
        Args: Record<string, never>;
        Returns: {
          announcement_id: number;
          read_count: number;
          audience_count: number;
        }[];
      };
      admin_list_cleaning_orders: {
        Args: { p_limit?: number };
        Returns: {
          id: string;
          property_id: number;
          apartment_number: string;
          service_kind: string;
          status: string;
          preferred_date: string | null;
          time_slot: string;
          note: string | null;
          admin_note: string | null;
          created_by_role: string;
          created_by_email: string;
          work_order_id: string | null;
          confirmed_at: string | null;
          completed_at: string | null;
          cancelled_at: string | null;
          created_at: string;
          assigned_staff_id: number | null;
          assigned_to_me: boolean;
        }[];
      };
      list_claimable_cleaning_orders: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          property_id: number;
          apartment_number: string;
          service_kind: string;
          status: string;
          preferred_date: string | null;
          time_slot: string;
          note: string | null;
          created_at: string;
        }[];
      };
      claim_cleaning_order: {
        Args: { p_order_id: string };
        Returns: Database['public']['Tables']['cleaning_orders']['Row'];
      };
      admin_create_cleaning_order: {
        Args: {
          p_property_id: number;
          p_service_kind: string;
          p_preferred_date?: string | null;
          p_time_slot?: string;
          p_note?: string | null;
        };
        Returns: Database['public']['Tables']['cleaning_orders']['Row'];
      };
      admin_set_cleaning_order_status: {
        Args: {
          p_order_id: string;
          p_status: string;
          p_admin_note?: string | null;
          p_create_work_order?: boolean;
        };
        Returns: Database['public']['Tables']['cleaning_orders']['Row'];
      };
      admin_list_budget_categories: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['budget_categories']['Row'][];
      };
      admin_list_budget_years: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['budget_years']['Row'][];
      };
      admin_create_budget_year: {
        Args: { p_calendar_year: number; p_title?: string | null };
        Returns: Database['public']['Tables']['budget_years']['Row'];
      };
      admin_list_budget_lines: {
        Args: { p_year_id: string };
        Returns: {
          id: string;
          year_id: string;
          category_id: string;
          category_code: string;
          category_name_ru: string;
          planned_amount_eur: number;
          note: string | null;
        }[];
      };
      admin_upsert_budget_line: {
        Args: {
          p_year_id: string;
          p_category_id: string;
          p_planned_amount_eur: number;
          p_note?: string | null;
        };
        Returns: Database['public']['Tables']['budget_lines']['Row'];
      };
      admin_delete_budget_line: {
        Args: {
          p_year_id: string;
          p_category_id: string;
        };
        Returns: undefined;
      };
      admin_delete_uk_expense: {
        Args: {
          p_expense_id: number;
        };
        Returns: undefined;
      };
      admin_create_budget_category_line: {
        Args: {
          p_year_id: string;
          p_name: string;
          p_planned_amount_eur?: number;
          p_note?: string | null;
        };
        Returns: Database['public']['Tables']['budget_lines']['Row'];
      };
      admin_rename_budget_category: {
        Args: {
          p_category_id: string;
          p_name: string;
        };
        Returns: Database['public']['Tables']['budget_categories']['Row'];
      };
      admin_set_budget_year_status: {
        Args: {
          p_year_id: string;
          p_status: string;
          p_decision_note?: string | null;
          p_decision_id?: string | null;
        };
        Returns: Database['public']['Tables']['budget_years']['Row'];
      };
      admin_create_budget_adjustment: {
        Args: {
          p_year_id: string;
          p_category_id: string;
          p_amount_eur: number;
          p_reason: string;
        };
        Returns: Database['public']['Tables']['budget_adjustments']['Row'];
      };
      admin_list_budget_adjustments: {
        Args: { p_year_id: string };
        Returns: Database['public']['Tables']['budget_adjustments']['Row'][];
      };
      admin_budget_execution: {
        Args: { p_year_id: string };
        Returns: {
          category_id: string;
          category_code: string;
          category_name_ru: string;
          planned_amount_eur: number;
          expenses_amount_eur: number;
          adjustments_amount_eur: number;
          actual_amount_eur: number;
          remaining_amount_eur: number;
          opening_amount_eur: number;
          operational_amount_eur: number;
          total_expenses_eur: number;
          plan_remainder_eur: number;
        }[];
      };
      owner_get_budget_year: {
        Args: { p_calendar_year?: number | null };
        Returns: Json;
      };
      list_budget_categories_for_expenses: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          code: string;
          name_ru: string;
          name_en: string;
          name_bg: string;
          counts_in_complex_budget: boolean;
        }[];
      };
      admin_list_security_posts: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          name: string;
          active: boolean;
          sort_order: number;
          created_at: string;
        }[];
      };
      list_active_security_posts: {
        Args: Record<string, never>;
        Returns: { id: string; name: string; sort_order: number }[];
      };
      admin_create_security_post: {
        Args: { p_name: string; p_sort_order?: number };
        Returns: {
          id: string;
          name: string;
          active: boolean;
          sort_order: number;
          created_at: string;
        };
      };
      admin_update_security_post: {
        Args: {
          p_post_id: string;
          p_name?: string | null;
          p_active?: boolean | null;
          p_sort_order?: number | null;
        };
        Returns: {
          id: string;
          name: string;
          active: boolean;
          sort_order: number;
          created_at: string;
        };
      };
      owner_create_security_request: {
        Args: {
          p_property_id: number;
          p_kind: string;
          p_post_id?: string | null;
          p_guest_id?: number | null;
          p_guest_name?: string | null;
          p_expected_at?: string | null;
          p_courier_name?: string | null;
          p_delivery_note?: string | null;
          p_handover_item?: string | null;
          p_note?: string | null;
          p_delivery_mode?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_create_security_request: {
        Args: {
          p_property_id: number;
          p_kind: string;
          p_post_id?: string | null;
          p_guest_id?: number | null;
          p_guest_name?: string | null;
          p_expected_at?: string | null;
          p_courier_name?: string | null;
          p_delivery_note?: string | null;
          p_handover_item?: string | null;
          p_note?: string | null;
          p_delivery_mode?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      owner_list_my_security_requests: {
        Args: { p_property_id?: number | null };
        Returns: Record<string, unknown>[];
      };
      owner_cancel_security_request: {
        Args: { p_request_id: string };
        Returns: Record<string, unknown>;
      };
      admin_list_security_requests: {
        Args: { p_status?: string | null; p_limit?: number };
        Returns: {
          id: string;
          property_id: number;
          apartment_number: string;
          post_id: string;
          post_name: string;
          kind: string;
          status: string;
          delivery_mode: string | null;
          created_by_role: string;
          created_by_email: string;
          guest_name: string | null;
          expected_at: string | null;
          courier_name: string | null;
          delivery_note: string | null;
          handover_item: string | null;
          note: string | null;
          accepted_at: string | null;
          handed_over_at: string | null;
          completion_mode: string | null;
          created_at: string;
        }[];
      };
      guard_open_shift: {
        Args: { p_post_id: string };
        Returns: Record<string, unknown>;
      };
      guard_close_shift: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>;
      };
      guard_my_shift: {
        Args: Record<string, never>;
        Returns: {
          shift_id: string;
          post_id: string;
          post_name: string;
          started_at: string;
        }[];
      };
      guard_list_post_queue: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          property_id: number;
          apartment_number: string;
          post_id: string;
          kind: string;
          status: string;
          delivery_mode: string | null;
          guest_name: string | null;
          expected_at: string | null;
          courier_name: string | null;
          delivery_note: string | null;
          handover_item: string | null;
          note: string | null;
          created_at: string;
          accepted_at: string | null;
          accepted_photo_path: string | null;
          handed_over_photo_path: string | null;
          completion_mode: string | null;
        }[];
      };
      guard_list_shift_history: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          property_id: number;
          apartment_number: string;
          post_id: string;
          kind: string;
          status: string;
          delivery_mode: string | null;
          guest_name: string | null;
          expected_at: string | null;
          courier_name: string | null;
          delivery_note: string | null;
          handover_item: string | null;
          note: string | null;
          created_at: string;
          accepted_at: string | null;
          accepted_photo_path: string | null;
          handed_over_photo_path: string | null;
          completion_mode: string | null;
          handed_over_at: string | null;
        }[];
      };
      guard_mark_seen: {
        Args: { p_request_id: string };
        Returns: Record<string, unknown>;
      };
      guard_receive_at_post: {
        Args: { p_request_id: string; p_photo_path?: string | null };
        Returns: Record<string, unknown>;
      };
      guard_complete_request: {
        Args: {
          p_request_id: string;
          p_photo_path?: string | null;
          p_completion_mode?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      guard_accept_request: {
        Args: { p_request_id: string; p_photo_path?: string | null };
        Returns: Record<string, unknown>;
      };
      guard_handover_request: {
        Args: {
          p_request_id: string;
          p_photo_path?: string | null;
          p_completion_mode?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_list_property_book: {
        Args: { p_limit?: number };
        Returns: {
          property_id: number;
          apartment_number: string;
          floor: number | null;
          section_code: string | null;
          block_code: string | null;
          purpose: string | null;
          area_sqm: number | null;
          ideal_parts_percent: number | null;
          ownership_type: string | null;
          owner_count: number;
          owner_phone: string | null;
          owner_phone_secondary: string | null;
          book_complete: boolean;
          needs_clarification: boolean;
          book_review_required: boolean;
          clarification: Record<string, unknown>;
          validation: Record<string, unknown>;
        }[];
      };
      admin_save_property_book_card_owners: {
        Args: {
          p_property_id: number;
          p_owners: unknown;
          p_expected_version?: number | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_approve_property_book_card: {
        Args: {
          p_property_id: number;
          p_expected_version?: number | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_request_owner_access_email_change: {
        Args: {
          p_registry_people_id: number;
          p_new_email: string;
          p_note?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_confirm_owner_access_email_change: {
        Args: {
          p_change_id: number;
          p_confirmation_token?: string | null;
          p_attestation_note?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_cancel_owner_access_email_change: {
        Args: { p_change_id: number };
        Returns: Record<string, unknown>;
      };
      admin_clear_property_book_review_required: {
        Args: { p_property_id: number; p_note?: string | null };
        Returns: Record<string, unknown>;
      };
      admin_record_property_book_clarification_request: {
        Args: {
          p_property_id: number;
          p_registry_people_id?: number | null;
          p_channel?: string;
          p_message_text?: string | null;
          p_missing_codes?: string[];
        };
        Returns: Record<string, unknown>;
      };
      admin_list_property_book_clarification_requests: {
        Args: { p_property_id: number; p_limit?: number };
        Returns: Json;
      };
      owner_property_book_clarification_status: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>;
      };
      owner_update_own_registry_contact: {
        Args: { p_property_id: number; p_patch: Json };
        Returns: Record<string, unknown>;
      };
      property_book_clarification_issues: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>;
      };
      admin_get_property_book: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>;
      };
      admin_upsert_property_book_object: {
        Args: {
          p_property_id: number;
          p_purpose: string;
          p_area_sqm: number;
          p_ideal_parts_percent: number;
          p_ownership_type: string;
          p_ideal_parts_source?: string | null;
          p_apartment_number?: string | null;
          p_floor?: number | null;
          p_ideal_parts_note?: string | null;
          p_ideal_parts_meeting_ref?: string | null;
          p_section_code?: string | null;
          p_block_code?: string | null;
          p_living_area_sqm?: number | null;
          p_touch_living_area?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      admin_replace_property_book_owners: {
        Args: { p_property_id: number; p_owners: unknown };
        Returns: Record<string, unknown>;
      };
      admin_list_property_change_log: {
        Args: { p_property_id: number; p_limit?: number };
        Returns: {
          id: string;
          property_id: number;
          changed_at: string;
          changed_by_email: string | null;
          changed_by_uid: string | null;
          source: string;
          entity: string;
          action: string;
          changes: Record<string, unknown>;
          note: string | null;
        }[];
      };
      admin_import_property_book: {
        Args: {
          p_objects: unknown;
          p_owners: unknown;
          p_dry_run?: boolean;
          p_allow_create_missing?: boolean;
          p_allow_overwrite?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      property_book_is_complete: {
        Args: { p_property_id: number };
        Returns: boolean;
      };
      property_book_validate: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>;
      };
      list_my_owned_properties: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['properties']['Row'][];
      };
      admin_create_property_invite: {
        Args: {
          p_property_id: number;
          p_registry_people_id?: number;
          p_email?: string;
        };
        Returns: Record<string, unknown>;
      };
      admin_resend_property_invite: {
        Args: { p_invite_id: string };
        Returns: Record<string, unknown>;
      };
      admin_approve_owner_transfer: {
        Args: {
          p_transfer_id: number;
          p_target_owners?: Json | null;
          p_document_type?: string | null;
          p_document_number?: string | null;
          p_document_date?: string | null;
          p_supporting_document_path?: string | null;
          p_legal_effective_date?: string | null;
          p_record_inherited_liabilities?: Json | null;
        };
        Returns: Json;
      };
      admin_reject_owner_transfer: {
        Args: { p_transfer_id: number; p_reason: string };
        Returns: Json;
      };
      submit_ownership_change: {
        Args: {
          p_property_id: number;
          p_target_owners: Json;
          p_change_kind?: string;
          p_document_type?: string | null;
          p_document_number?: string | null;
          p_document_date?: string | null;
          p_supporting_document_path?: string | null;
          p_supporting_document_mime?: string | null;
          p_legal_effective_date?: string | null;
          p_note?: string | null;
          p_to_owner_phone?: string | null;
          p_corrects_transfer_id?: number | null;
          p_as_admin?: boolean;
          p_change_reason?: string | null;
        };
        Returns: Json;
      };
      admin_update_pending_ownership_targets: {
        Args: {
          p_transfer_id: number;
          p_target_owners: Json;
          p_legal_effective_date?: string | null;
          p_change_reason?: string | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      cancel_ownership_change: {
        Args: { p_transfer_id: number };
        Returns: Json;
      };
      admin_pending_ownership_change_count: {
        Args: Record<string, never>;
        Returns: number;
      };
      ownership_change_overdue_debt: {
        Args: { p_property_id: number };
        Returns: Json;
      };
      admin_get_ownership_debt_status: {
        Args: { p_property_id: number };
        Returns: Json;
      };
      admin_get_ownership_change_settings: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['ownership_change_settings']['Row'];
      };
      admin_get_email_settings: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_update_email_settings: {
        Args: {
          p_sender_name?: string | null;
          p_sender_email?: string | null;
          p_reply_to_email?: string | null;
          p_template_locale?: string | null;
          p_email_enabled?: boolean | null;
        };
        Returns: Json;
      };
      admin_list_verified_email_senders: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_list_email_diagnostics: {
        Args: { p_limit?: number };
        Returns: Json;
      };
      email_core_enqueue: {
        Args: {
          p_idempotency_key: string;
          p_module_key: string;
          p_template_key: string;
          p_to_email: string;
          p_locale?: string | null;
          p_subject?: string | null;
          p_payload?: Json;
        };
        Returns: Json;
      };
      email_core_is_ready: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      email_core_module_fallback_status: {
        Args: Record<string, never>;
        Returns: string;
      };
      email_core_config_delivery_status: {
        Args: Record<string, never>;
        Returns: string;
      };
      email_core_worker_get_context: {
        Args: Record<string, never>;
        Returns: Json;
      };
      email_core_claim_outbox_batch: {
        Args: { p_limit?: number };
        Returns: Json;
      };
      email_core_complete_outbox_send: {
        Args: {
          p_outbox_id: number;
          p_ok: boolean;
          p_provider_message_id?: string | null;
          p_error_code?: string | null;
          p_provider_response_class?: string | null;
        };
        Returns: Json;
      };
      email_core_record_delivery_event: {
        Args: {
          p_provider_message_id?: string | null;
          p_event_type: string;
          p_payload_redacted?: Json;
          p_outbox_id?: number | null;
        };
        Returns: Json;
      };
      email_core_reclaim_stale_sending: {
        Args: { p_older_than_minutes?: number };
        Returns: Json;
      };
      email_core_cancel_pb1_invite_outbox: {
        Args: { p_invite_id: string };
        Returns: Json;
      };
      admin_email_queue_summary: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_set_ordinary_debt_gate: {
        Args: { p_enabled: boolean };
        Returns: Json;
      };
      admin_backfill_support_fee_early_deadlines: {
        Args: { p_property_id?: number | null };
        Returns: Json;
      };
      ownership_change_book_owners_json: {
        Args: { p_property_id: number };
        Returns: Json;
      };
      admin_set_inheritance_pending: {
        Args: {
          p_registry_people_id: number;
          p_mark_deceased?: boolean;
          p_note?: string | null;
          p_death_document_type?: string | null;
          p_death_document_number?: string | null;
          p_death_document_date?: string | null;
          p_death_document_path?: string | null;
        };
        Returns: Json;
      };
      admin_grant_inheritance_guest_access: {
        Args: {
          p_property_id: number;
          p_email: string;
          p_valid_until?: string | null;
          p_note?: string | null;
        };
        Returns: Database['public']['Tables']['property_guest_accesses']['Row'];
      };
      admin_revoke_inheritance_guest_access: {
        Args: { p_access_id: string };
        Returns: Database['public']['Tables']['property_guest_accesses']['Row'];
      };
      admin_record_inherited_liability: {
        Args: {
          p_property_id: number;
          p_heir_email: string | null;
          p_heir_name: string | null;
          p_amount_eur: number;
          p_basis_document_type: string;
          p_basis_document_number: string;
          p_basis_document_date: string;
          p_obligation_ref?: string | null;
          p_accepted_status?: string;
          p_inventory_limited?: boolean;
          p_decision_document_ref?: string | null;
          p_transfer_id?: number | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      admin_confirm_inherited_liability: {
        Args: {
          p_liability_id: number;
          p_accepted_status: string;
          p_confirmed_amount_eur?: number | null;
          p_decision_document_ref?: string | null;
          p_inventory_limited?: boolean | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      admin_update_legal_entity_representative: {
        Args: {
          p_registry_people_id: number;
          p_representative_name: string;
          p_representative_email: string;
          p_document_type?: string | null;
          p_document_number?: string | null;
          p_document_date?: string | null;
          p_supporting_document_path?: string | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      admin_record_ownership_correction: {
        Args: {
          p_property_id: number;
          p_after_owners: Json;
          p_reason: string;
          p_evidence_document_path?: string | null;
          p_evidence_note?: string | null;
        };
        Returns: Json;
      };
      admin_submit_linked_ownership_correction: {
        Args: {
          p_approved_transfer_id: number;
          p_target_owners: Json;
          p_document_type: string;
          p_document_number: string;
          p_document_date: string;
          p_supporting_document_path: string;
          p_legal_effective_date?: string | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      owner_generate_property_book_extract: {
        Args: { p_property_id: number; p_locales?: string[] };
        Returns: Json;
      };
      owner_attach_property_book_extract_pdf: {
        Args: {
          p_extract_id: number;
          p_storage_path: string;
          p_pdf_sha256: string;
          p_building_document_id?: string | null;
        };
        Returns: Json;
      };
      owner_verify_and_attach_extract_pdf: {
        Args: {
          p_extract_id: number;
          p_building_document_id: string;
          p_pdf_sha256: string;
          p_magic_ok: boolean;
        };
        Returns: Json;
      };
      ownership_roster_tariff_subject: {
        Args: { p_owners: Json };
        Returns: string;
      };
      ownership_record_tariff_transition: {
        Args: {
          p_property_id: number;
          p_transfer_id: number;
          p_baseline_owners: Json;
          p_target_owners: Json;
          p_legal_effective_date: string | null;
          p_system_approval_at?: string;
        };
        Returns: Json;
      };
      owner_get_property_book_extract: {
        Args: { p_extract_id: number };
        Returns: Json;
      };
      owner_request_certified_extract: {
        Args: { p_property_id: number; p_note?: string | null };
        Returns: Json;
      };
      admin_fulfill_certified_extract: {
        Args: { p_extract_id: number; p_note?: string | null };
        Returns: Json;
      };
      admin_reject_certified_extract: {
        Args: { p_extract_id: number; p_reason: string };
        Returns: Json;
      };
      admin_list_certified_extract_requests: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['property_book_extracts']['Row'][];
      };
      admin_get_ownership_supporting_document_path: {
        Args: { p_transfer_id: number };
        Returns: string | null;
      };
      owner_list_property_book_extracts: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['property_book_extracts']['Row'][];
      };
      owner_list_ownership_history: {
        Args: { p_property_id: number };
        Returns: Json;
      };
      owner_list_ownership_notifications: {
        Args: { p_limit?: number };
        Returns: Database['public']['Tables']['ownership_change_notifications']['Row'][];
      };
      property_book_voting_eligible_owner: {
        Args: { p_registry_people_id: number };
        Returns: boolean;
      };
      admin_property_lifecycle_inspect: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>;
      };
      admin_retire_property: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>;
      };
      property_book_ownership_audit_report: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>;
      };
      admin_mass_create_property_invites: {
        Args: {
          p_floor?: number | null;
          p_section_code?: string | null;
          p_block_code?: string | null;
          p_dry_run?: boolean;
          p_skip_existing?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      admin_revoke_property_invite: {
        Args: { p_invite_id: string };
        Returns: Record<string, unknown>;
      };
      admin_list_property_invites: {
        Args: { p_property_id: number };
        Returns: Record<string, unknown>[];
      };
      accept_property_invite: {
        Args: { p_token: string; p_mark_accepted?: boolean };
        Returns: Record<string, unknown>;
      };
      list_my_guest_properties: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['properties']['Row'][];
      };
      owner_list_guest_accesses: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['property_guest_accesses']['Row'][];
      };
      owner_update_own_listing_status: {
        Args: {
          p_property_id: number;
          p_status: string;
        };
        Returns: Json;
      };
      owner_update_own_occupancy: {
        Args: {
          p_property_id: number;
          p_patch: Json;
        };
        Returns: Json;
      };
      get_complex_branding: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_set_complex_logo: {
        Args: { p_path: string | null };
        Returns: Json;
      };
      owner_create_guest_access: {
        Args: {
          p_property_id: number;
          p_email: string;
          p_relation_type: string;
          p_valid_from?: string;
          p_valid_until?: string | null;
        };
        Returns: Database['public']['Tables']['property_guest_accesses']['Row'];
      };
      owner_revoke_guest_access: {
        Args: { p_access_id: string };
        Returns: Database['public']['Tables']['property_guest_accesses']['Row'];
      };
      get_my_active_guest_access: {
        Args: { p_property_id: number };
        Returns: Database['public']['Tables']['property_guest_accesses']['Row'];
      };
      list_my_guest_access_contexts: {
        Args: Record<string, never>;
        Returns: {
          access_id: string;
          property_id: number;
          apartment_number: string | null;
          relation_type: string;
          valid_from: string;
          valid_until: string | null;
          email: string;
        }[];
      };
      guest_mode_module_enabled: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      guest_list_meters_for_submit: {
        Args: { p_property_id: number; p_utility: string };
        Returns: Json;
      };
      admin_reply_chat_message: {
        Args: {
          p_property_id: number;
          p_message: string;
          p_guest_access_id?: string | null;
          p_photo_url?: string | null;
          p_file_name?: string | null;
        };
        Returns: Database['public']['Tables']['chat_messages']['Row'];
      };
      admin_assert_internet_rates_publishable: {
        Args: { p_rates: Json };
        Returns: undefined;
      };
      resolve_internet_legacy_monthly_rate: {
        Args: { p_on_date?: string | null };
        Returns: {
          tariff_version_id: string;
          valid_from: string;
          month_rate_eur: number;
        }[];
      };
      gm_freeze_notice_snapshot: {
        Args: { p_meeting_id: string };
        Returns: Record<string, unknown>;
      };
      gm_freeze_voting_snapshot: {
        Args: { p_meeting_id: string };
        Returns: Record<string, unknown>;
      };
      gm_detect_ownership_drift: {
        Args: { p_meeting_id: string };
        Returns: Json;
      };
      gm_transition: {
        Args: { p_meeting_id: string; p_to_state: string; p_note?: string | null };
        Returns: Database['public']['Tables']['general_meetings']['Row'];
      };
      gm_lock_invitation_version: {
        Args: {
          p_meeting_id: string;
          p_title_bg: string;
          p_body_bg: string;
          p_title_ru?: string | null;
          p_body_ru?: string | null;
          p_title_en?: string | null;
          p_body_en?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_list_owner_candidates: {
        Args: Record<string, never>;
        Returns: {
          picker_key: string;
          source: string;
          registry_people_id: number | null;
          staff_id: number | null;
          property_id: number | null;
          apartment_number: string | null;
          display_name: string;
        }[];
      };
      gm_set_election_seat_count: {
        Args: {
          p_meeting_id: string;
          p_election_type: string;
          p_seat_count: number;
        };
        Returns: Database['public']['Tables']['meeting_election_seats']['Row'];
      };
      gm_clear_election_seat_count: {
        Args: { p_meeting_id: string; p_election_type: string };
        Returns: undefined;
      };
      gm_set_meeting_slot_candidates: {
        Args: {
          p_meeting_id: string;
          p_election_type: string;
          p_seat_index: number | null;
          p_picker_keys: string[];
        };
        Returns: Database['public']['Tables']['meeting_candidates']['Row'][];
      };
      gm_meeting_election_ready: {
        Args: { p_meeting_id: string };
        Returns: Json;
      };
      gm_invitation_dispatch_ready: {
        Args: { p_meeting_id: string };
        Returns: Json;
      };
      gm_confirm_invitation_posting: {
        Args: {
          p_meeting_id: string;
          p_posted_place: string;
          p_posted_at?: string;
        };
        Returns: Json;
      };
      gm_dispatch_meeting_invitations: {
        Args: { p_meeting_id: string };
        Returns: Json;
      };
      gm_record_invitation_posting: {
        Args: {
          p_meeting_id: string;
          p_posted_at: string;
          p_posted_place: string;
          p_photo_url?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_earliest_meeting_at: {
        Args: { p_meeting_id: string };
        Returns: string;
      };
      gm_create_proxy: {
        Args: {
          p_meeting_id: string;
          p_principal_property_id: number;
          p_representative_name: string;
          p_representative_email?: string | null;
          p_source?: string;
          p_principal_registry_people_id?: number | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_log_notification: {
        Args: {
          p_meeting_id: string;
          p_kind: string;
          p_channel: string;
          p_recipient_email?: string | null;
          p_recipient_snapshot?: Json;
          p_status?: string;
          p_provider_id?: string | null;
          p_error?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_upsert_protocol_draft: {
        Args: {
          p_meeting_id: string;
          p_body_bg: string;
          p_body_ru?: string | null;
          p_body_en?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_sign_protocol_wet_scan: {
        Args: { p_meeting_id: string; p_wet_scan_url: string };
        Returns: Record<string, unknown>;
      };
      gm_open_challenge: {
        Args: { p_meeting_id: string; p_reason: string; p_legal_hold?: boolean };
        Returns: Record<string, unknown>;
      };
      gm_submit_absentee_declaration: {
        Args: {
          p_meeting_id: string;
          p_agenda_item_id: string;
          p_property_id: number;
          p_vote: string;
          p_registry_people_id?: number | null;
          p_document_id?: number | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_seed_reporting_election_agenda: {
        Args: { p_meeting_id: string };
        Returns: number;
      };
      gm_register_document: {
        Args: {
          p_meeting_id: string;
          p_doc_type: string;
          p_title: string;
          p_building_document_id?: number | null;
          p_content_hash?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      gm_create_governance_term: {
        Args: {
          p_body_kind: string;
          p_started_at: string;
          p_ends_at?: string | null;
          p_meeting_id?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      platform_support_get_account: {
        Args: { p_complex_name?: string | null; p_deployment_id?: string | null };
        Returns: Json;
      };
      platform_support_list_invoices: {
        Args: { p_complex_name?: string | null; p_deployment_id?: string | null };
        Returns: Json;
      };
      platform_support_get_conversation: {
        Args: { p_complex_name?: string | null; p_deployment_id?: string | null };
        Returns: Json;
      };
      platform_support_send_message: {
        Args: {
          p_body: string;
          p_tech_context?: Json;
          p_complex_name?: string | null;
          p_deployment_id?: string | null;
        };
        Returns: Json;
      };
      platform_support_mark_read: {
        Args: { p_complex_name?: string | null; p_deployment_id?: string | null };
        Returns: number;
      };
      platform_support_unread_count: {
        Args: { p_complex_name?: string | null; p_deployment_id?: string | null };
        Returns: number;
      };
      platform_support_ensure_bootstrap: {
        Args: { p_complex_name?: string | null; p_deployment_id?: string | null };
        Returns: string;
      };
      user_activation_touch_activity: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_user_activation_dashboard: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_user_activation_overview: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_user_activation_list: {
        Args: { p_filter?: string | null; p_search?: string | null };
        Returns: Json;
      };
      admin_user_activation_create_reminder: {
        Args: {
          p_owner_email: string;
          p_reminder_type?: string;
          p_property_id?: number | null;
          p_note?: string | null;
          p_resend_invite?: boolean;
        };
        Returns: Json;
      };
      inventory_activate_asset: {
        Args: {
          p_asset_id: string;
          p_idempotency_key?: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_actor_email: {
        Args: Record<PropertyKey, never>;
        Returns: string
      };
      inventory_add_session_item: {
        Args: {
          p_asset_id?: string;
          p_counted_qty?: number;
          p_discrepancy_note?: string;
          p_draft_category_id?: string;
          p_draft_condition?: string;
          p_draft_inventory_number?: string;
          p_draft_location_id?: string;
          p_draft_name: string;
          p_draft_ownership_kind?: string;
          p_draft_sku_code?: string;
          p_expected_qty?: number;
          p_session_id: string;
          p_stock_item_id?: string;
          p_tracking_type: string;
          p_unit_code?: string;
        }
        Returns: {
          asset_id: string | null;
          counted_qty: number | null;
          created_at: string;
          discrepancy_note: string | null;
          draft_category_id: string | null;
          draft_condition: string | null;
          draft_inventory_number: string | null;
          draft_location_id: string | null;
          draft_name: string;
          draft_ownership_kind: string | null;
          draft_sku_code: string | null;
          entered_by_email: string | null;
          entered_by_staff_id: number | null;
          expected_qty: number | null;
          finding_status: string;
          id: string;
          posted_asset_id: string | null;
          posted_at: string | null;
          posted_stock_item_id: string | null;
          row_version: number;
          session_id: string;
          stock_item_id: string | null;
          tracking_type: string;
          unit_code: string | null;
          updated_at: string;
        }
      };
      inventory_add_session_participant: {
        Args: {
          p_assigned_category_id?: string;
          p_assigned_zone_location_id?: string;
          p_role_in_session?: string;
          p_session_id: string;
          p_staff_id: number;
        }
        Returns: {
          active: boolean;
          assigned_category_id: string | null;
          assigned_zone_location_id: string | null;
          id: string;
          joined_at: string;
          role_in_session: string;
          session_id: string;
          staff_id: number;
        }
      };
      inventory_approve_and_post_session: {
        Args: {
          p_approval_note?: string;
          p_row_version: number;
          p_session_id: string;
        }
        Returns: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        }
      };
      inventory_approve_asset_write_off: {
        Args: {
          p_asset_id: string;
          p_reason?: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_archive_asset: {
        Args: {
          p_asset_id: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_archive_category: {
        Args: {
          p_id: string;
        }
        Returns: {
          active: boolean;
          allowed_tracking_type: string | null;
          archived_at: string | null;
          code: string;
          created_at: string;
          description: string | null;
          id: string;
          name_bg: string;
          name_en: string;
          name_ru: string;
          parent_id: string | null;
          sort_order: number;
          updated_at: string;
        }
      };
      inventory_archive_document: {
        Args: {
          p_document_id: string;
          p_note?: string;
          p_row_version?: number;
        }
        Returns: {
          archived_at: string | null;
          archived_by_email: string | null;
          asset_id: string | null;
          byte_size: number | null;
          created_at: string;
          doc_kind: string;
          id: string;
          maintenance_event_id: string | null;
          mime_type: string | null;
          note: string | null;
          original_filename: string | null;
          row_version: number;
          session_item_id: string | null;
          stock_item_id: string | null;
          storage_path: string;
          superseded_by_id: string | null;
          title: string;
          uploaded_by_email: string | null;
          uploaded_by_staff_id: number | null;
          uploaded_by_uid: string | null;
        }
      };
      inventory_archive_location: {
        Args: {
          p_id: string;
        }
        Returns: {
          active: boolean;
          code: string;
          created_at: string;
          id: string;
          location_kind: string;
          name: string;
          note: string | null;
          property_id: number | null;
          updated_at: string;
        }
      };
      inventory_assert_authenticated: {
        Args: Record<PropertyKey, never>;
        Returns: undefined
      };
      inventory_assert_cap: {
        Args: {
          p_cap: string;
        }
        Returns: undefined
      };
      inventory_assert_session_participant: {
        Args: {
          p_session_id: string;
        }
        Returns: undefined
      };
      inventory_assign_asset: {
        Args: {
          p_asset_id: string;
          p_note?: string;
          p_staff_id: number;
          p_to_location_id?: string;
        }
        Returns: {
          asset_id: string;
          assigned_at: string;
          assigned_by_email: string | null;
          assigned_to_staff_id: number;
          from_location_id: string | null;
          id: string;
          note: string | null;
          release_reason: string | null;
          released_at: string | null;
          to_location_id: string | null;
        }
      };
      inventory_build_document_path: {
        Args: {
          p_extension: string;
          p_file_id: string;
          p_scope: string;
          p_target_id: string;
        }
        Returns: string
      };
      inventory_bump_session: {
        Args: {
          p_new_status?: string;
          p_row_version: number;
          p_session_id: string;
        }
        Returns: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        }
      };
      inventory_can_attach_to_asset: {
        Args: {
          p_asset_id: string;
        }
        Returns: boolean
      };
      inventory_can_attach_to_maintenance: {
        Args: {
          p_event_id: string;
        }
        Returns: boolean
      };
      inventory_can_attach_to_session_item: {
        Args: {
          p_session_item_id: string;
        }
        Returns: boolean
      };
      inventory_can_attach_to_stock: {
        Args: {
          p_stock_item_id: string;
        }
        Returns: boolean
      };
      inventory_can_read_document_row: {
        Args: {
          p_doc_id: string;
        }
        Returns: boolean
      };
      inventory_close_session: {
        Args: {
          p_row_version: number;
          p_session_id: string;
        }
        Returns: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        }
      };
      inventory_create_draft_asset: {
        Args: {
          p_acquisition_method?: string;
          p_category_id?: string;
          p_condition?: string;
          p_description?: string;
          p_estimated_value_eur?: number;
          p_idempotency_key?: string;
          p_inventory_number: string;
          p_location_id?: string;
          p_location_note?: string;
          p_manufacturer?: string;
          p_model?: string;
          p_name: string;
          p_ownership_kind: string;
          p_ownership_note?: string;
          p_serial_number?: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_create_session: {
        Args: {
          p_category_id?: string;
          p_scope_note?: string;
          p_target_end_at?: string;
          p_title: string;
          p_zone_location_id?: string;
        }
        Returns: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        }
      };
      inventory_current_staff_id: {
        Args: Record<PropertyKey, never>;
        Returns: number
      };
      inventory_document_max_bytes: {
        Args: Record<PropertyKey, never>;
        Returns: number
      };
      inventory_document_mime_allowed: {
        Args: {
          p_mime: string;
        }
        Returns: boolean
      };
      inventory_install_key: {
        Args: Record<PropertyKey, never>;
        Returns: string
      };
      inventory_is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean
      };
      inventory_list_documents_for_asset: {
        Args: {
          p_asset_id: string;
        }
        Returns: {
          archived_at: string | null;
          archived_by_email: string | null;
          asset_id: string | null;
          byte_size: number | null;
          created_at: string;
          doc_kind: string;
          id: string;
          maintenance_event_id: string | null;
          mime_type: string | null;
          note: string | null;
          original_filename: string | null;
          row_version: number;
          session_item_id: string | null;
          stock_item_id: string | null;
          storage_path: string;
          superseded_by_id: string | null;
          title: string;
          uploaded_by_email: string | null;
          uploaded_by_staff_id: number | null;
          uploaded_by_uid: string | null;
        }
      };
      inventory_list_documents_for_session_item: {
        Args: {
          p_session_item_id: string;
        }
        Returns: {
          archived_at: string | null;
          archived_by_email: string | null;
          asset_id: string | null;
          byte_size: number | null;
          created_at: string;
          doc_kind: string;
          id: string;
          maintenance_event_id: string | null;
          mime_type: string | null;
          note: string | null;
          original_filename: string | null;
          row_version: number;
          session_item_id: string | null;
          stock_item_id: string | null;
          storage_path: string;
          superseded_by_id: string | null;
          title: string;
          uploaded_by_email: string | null;
          uploaded_by_staff_id: number | null;
          uploaded_by_uid: string | null;
        }
      };
      inventory_log_asset_event: {
        Args: {
          p_asset_id: string;
          p_event_kind: string;
          p_note?: string;
          p_payload?: Json;
        }
        Returns: undefined
      };
      inventory_log_session_event: {
        Args: {
          p_event_kind: string;
          p_note?: string;
          p_payload?: Json;
          p_session_id: string;
        }
        Returns: undefined
      };
      inventory_module_enabled: {
        Args: Record<PropertyKey, never>;
        Returns: boolean
      };
      inventory_object_name_ok: {
        Args: {
          p_name: string;
        }
        Returns: boolean
      };
      inventory_post_session_item: {
        Args: {
          p_item_id: string;
        }
        Returns: {
          asset_id: string | null;
          counted_qty: number | null;
          created_at: string;
          discrepancy_note: string | null;
          draft_category_id: string | null;
          draft_condition: string | null;
          draft_inventory_number: string | null;
          draft_location_id: string | null;
          draft_name: string;
          draft_ownership_kind: string | null;
          draft_sku_code: string | null;
          entered_by_email: string | null;
          entered_by_staff_id: number | null;
          expected_qty: number | null;
          finding_status: string;
          id: string;
          posted_asset_id: string | null;
          posted_at: string | null;
          posted_stock_item_id: string | null;
          row_version: number;
          session_id: string;
          stock_item_id: string | null;
          tracking_type: string;
          unit_code: string | null;
          updated_at: string;
        }
      };
      inventory_propose_asset_write_off: {
        Args: {
          p_asset_id: string;
          p_reason: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_record_maintenance: {
        Args: {
          p_asset_id: string;
          p_cost_eur?: number;
          p_event_kind: string;
          p_performed_on?: string;
          p_summary: string;
          p_work_order_id?: string;
        }
        Returns: {
          asset_id: string;
          cost_eur: number | null;
          created_at: string;
          event_kind: string;
          id: string;
          performed_by_email: string | null;
          performed_by_staff_id: number | null;
          performed_on: string;
          summary: string;
          uk_expense_id: number | null;
          work_order_id: string | null;
        }
      };
      inventory_register_document: {
        Args: {
          p_asset_id?: string;
          p_byte_size?: number;
          p_doc_kind: string;
          p_maintenance_event_id?: string;
          p_mime_type: string;
          p_note?: string;
          p_original_filename?: string;
          p_session_item_id?: string;
          p_session_item_row_version?: number;
          p_stock_item_id?: string;
          p_storage_path: string;
          p_title: string;
        }
        Returns: {
          archived_at: string | null;
          archived_by_email: string | null;
          asset_id: string | null;
          byte_size: number | null;
          created_at: string;
          doc_kind: string;
          id: string;
          maintenance_event_id: string | null;
          mime_type: string | null;
          note: string | null;
          original_filename: string | null;
          row_version: number;
          session_item_id: string | null;
          stock_item_id: string | null;
          storage_path: string;
          superseded_by_id: string | null;
          title: string;
          uploaded_by_email: string | null;
          uploaded_by_staff_id: number | null;
          uploaded_by_uid: string | null;
        }
      };
      inventory_register_stock_item: {
        Args: {
          p_category_id?: string;
          p_default_location_id?: string;
          p_description?: string;
          p_estimated_unit_value_eur?: number;
          p_idempotency_key?: string;
          p_min_qty?: number;
          p_name: string;
          p_ownership_kind: string;
          p_ownership_note?: string;
          p_sku_code: string;
          p_unit_code: string;
        }
        Returns: {
          active: boolean;
          category_id: string | null;
          created_at: string;
          created_by_email: string | null;
          default_location_id: string | null;
          description: string | null;
          estimated_unit_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          min_qty: number | null;
          name: string;
          opening_import: boolean;
          ownership_kind: string;
          ownership_note: string | null;
          sku_code: string;
          tracking_type: string;
          unit_code: string;
          updated_at: string;
          updated_by_email: string | null;
        }
      };
      inventory_review_session_item: {
        Args: {
          p_decision: string;
          p_item_id: string;
          p_note?: string;
        }
        Returns: {
          asset_id: string | null;
          counted_qty: number | null;
          created_at: string;
          discrepancy_note: string | null;
          draft_category_id: string | null;
          draft_condition: string | null;
          draft_inventory_number: string | null;
          draft_location_id: string | null;
          draft_name: string;
          draft_ownership_kind: string | null;
          draft_sku_code: string | null;
          entered_by_email: string | null;
          entered_by_staff_id: number | null;
          expected_qty: number | null;
          finding_status: string;
          id: string;
          posted_asset_id: string | null;
          posted_at: string | null;
          posted_stock_item_id: string | null;
          row_version: number;
          session_id: string;
          stock_item_id: string | null;
          tracking_type: string;
          unit_code: string | null;
          updated_at: string;
        }
      };
      inventory_safe_filename: {
        Args: {
          p_name: string;
        }
        Returns: string
      };
      inventory_set_asset_condition: {
        Args: {
          p_asset_id: string;
          p_condition: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_set_asset_number: {
        Args: {
          p_asset_id: string;
          p_inventory_number: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_set_staff_capabilities: {
        Args: {
          p_can_approve_sessions?: boolean;
          p_can_edit_assets?: boolean;
          p_can_manage_categories?: boolean;
          p_can_session_participate?: boolean;
          p_can_session_review?: boolean;
          p_can_stock_move?: boolean;
          p_can_view?: boolean;
          p_can_write_off?: boolean;
          p_staff_id: number;
        }
        Returns: {
          can_approve_sessions: boolean;
          can_edit_assets: boolean;
          can_manage_categories: boolean;
          can_session_participate: boolean;
          can_session_review: boolean;
          can_stock_move: boolean;
          can_view: boolean;
          can_write_off: boolean;
          staff_id: number;
          updated_at: string;
          updated_by_email: string | null;
        }
      };
      inventory_staff_cap: {
        Args: {
          p_cap: string;
        }
        Returns: boolean
      };
      inventory_start_session: {
        Args: {
          p_row_version: number;
          p_session_id: string;
        }
        Returns: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        }
      };
      inventory_stock_move: {
        Args: {
          p_from_location_id?: string;
          p_idempotency_key?: string;
          p_location_id?: string;
          p_movement_type: string;
          p_qty: number;
          p_reason?: string;
          p_session_item_id?: string;
          p_stock_item_id: string;
          p_to_location_id?: string;
        }
        Returns: {
          created_at: string;
          created_by_email: string | null;
          created_by_staff_id: number | null;
          from_location_id: string | null;
          id: number;
          idempotency_key: string | null;
          location_id: string | null;
          movement_type: string;
          qty_delta: number;
          reason: string | null;
          session_item_id: string | null;
          stock_item_id: string;
          to_location_id: string | null;
          uk_expense_id: number | null;
          unit_code: string;
        }
      };
      inventory_stock_on_hand: {
        Args: {
          p_stock_item_id: string;
        }
        Returns: number
      };
      inventory_submit_session_for_review: {
        Args: {
          p_row_version: number;
          p_session_id: string;
        }
        Returns: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by_email: string | null;
          category_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by_email: string | null;
          id: string;
          row_version: number;
          scope_note: string | null;
          started_at: string | null;
          status: string;
          target_end_at: string | null;
          title: string;
          updated_at: string;
          updated_by_email: string | null;
          zone_location_id: string | null;
        }
      };
      inventory_submit_session_item: {
        Args: {
          p_item_id: string;
        }
        Returns: {
          asset_id: string | null;
          counted_qty: number | null;
          created_at: string;
          discrepancy_note: string | null;
          draft_category_id: string | null;
          draft_condition: string | null;
          draft_inventory_number: string | null;
          draft_location_id: string | null;
          draft_name: string;
          draft_ownership_kind: string | null;
          draft_sku_code: string | null;
          entered_by_email: string | null;
          entered_by_staff_id: number | null;
          expected_qty: number | null;
          finding_status: string;
          id: string;
          posted_asset_id: string | null;
          posted_at: string | null;
          posted_stock_item_id: string | null;
          row_version: number;
          session_id: string;
          stock_item_id: string | null;
          tracking_type: string;
          unit_code: string | null;
          updated_at: string;
        }
      };
      inventory_supersede_document: {
        Args: {
          p_byte_size?: number;
          p_doc_kind: string;
          p_mime_type: string;
          p_note?: string;
          p_old_document_id: string;
          p_original_filename?: string;
          p_storage_path: string;
          p_title: string;
        }
        Returns: {
          archived_at: string | null;
          archived_by_email: string | null;
          asset_id: string | null;
          byte_size: number | null;
          created_at: string;
          doc_kind: string;
          id: string;
          maintenance_event_id: string | null;
          mime_type: string | null;
          note: string | null;
          original_filename: string | null;
          row_version: number;
          session_item_id: string | null;
          stock_item_id: string | null;
          storage_path: string;
          superseded_by_id: string | null;
          title: string;
          uploaded_by_email: string | null;
          uploaded_by_staff_id: number | null;
          uploaded_by_uid: string | null;
        }
      };
      inventory_transfer_asset: {
        Args: {
          p_asset_id: string;
          p_note?: string;
          p_to_location_id?: string;
          p_to_staff_id?: number;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_update_asset: {
        Args: {
          p_asset_id: string;
          p_category_id?: string;
          p_description?: string;
          p_estimated_value_eur?: number;
          p_location_id?: string;
          p_location_note?: string;
          p_manufacturer?: string;
          p_model?: string;
          p_name?: string;
          p_ownership_kind?: string;
          p_ownership_note?: string;
          p_serial_number?: string;
        }
        Returns: {
          acquired_on: string | null;
          acquisition_cost_eur: number | null;
          acquisition_method: string | null;
          category_id: string | null;
          condition: string;
          created_at: string;
          created_by_email: string | null;
          description: string | null;
          estimated_value_eur: number | null;
          id: string;
          idempotency_key: string | null;
          inventory_number: string;
          location_id: string | null;
          location_note: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          opening_import: boolean;
          operational_status: string;
          ownership_kind: string;
          ownership_note: string | null;
          responsible_staff_id: number | null;
          serial_number: string | null;
          tracking_type: string;
          updated_at: string;
          updated_by_email: string | null;
          write_off_by_email: string | null;
          write_off_reason: string | null;
          written_off_at: string | null;
        }
      };
      inventory_update_session_item: {
        Args: {
          p_counted_qty?: number;
          p_discrepancy_note?: string;
          p_draft_category_id?: string;
          p_draft_condition?: string;
          p_draft_inventory_number?: string;
          p_draft_location_id?: string;
          p_draft_name?: string;
          p_draft_ownership_kind?: string;
          p_draft_sku_code?: string;
          p_expected_qty?: number;
          p_item_id: string;
          p_row_version: number;
          p_unit_code?: string;
        }
        Returns: {
          asset_id: string | null;
          counted_qty: number | null;
          created_at: string;
          discrepancy_note: string | null;
          draft_category_id: string | null;
          draft_condition: string | null;
          draft_inventory_number: string | null;
          draft_location_id: string | null;
          draft_name: string;
          draft_ownership_kind: string | null;
          draft_sku_code: string | null;
          entered_by_email: string | null;
          entered_by_staff_id: number | null;
          expected_qty: number | null;
          finding_status: string;
          id: string;
          posted_asset_id: string | null;
          posted_at: string | null;
          posted_stock_item_id: string | null;
          row_version: number;
          session_id: string;
          stock_item_id: string | null;
          tracking_type: string;
          unit_code: string | null;
          updated_at: string;
        }
      };
      inventory_upsert_category: {
        Args: {
          p_allowed_tracking_type?: string;
          p_code: string;
          p_description?: string;
          p_id?: string;
          p_name_bg: string;
          p_name_en: string;
          p_name_ru: string;
          p_parent_id?: string;
          p_sort_order?: number;
        }
        Returns: {
          active: boolean;
          allowed_tracking_type: string | null;
          archived_at: string | null;
          code: string;
          created_at: string;
          description: string | null;
          id: string;
          name_bg: string;
          name_en: string;
          name_ru: string;
          parent_id: string | null;
          sort_order: number;
          updated_at: string;
        }
      };
      inventory_upsert_location: {
        Args: {
          p_code: string;
          p_id?: string;
          p_location_kind: string;
          p_name: string;
          p_note?: string;
          p_property_id?: number;
        }
        Returns: {
          active: boolean;
          code: string;
          created_at: string;
          id: string;
          location_kind: string;
          name: string;
          note: string | null;
          property_id: number | null;
          updated_at: string;
        }
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
