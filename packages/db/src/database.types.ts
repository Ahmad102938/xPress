
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "account_deletion_requests": {
                  Row: {
                    "account_id": string,"cancelled_at": string | null,"created_at": string,"id": string,"requested_at": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"cancelled_at"?: string | null,"created_at"?: string,"id"?: string,"requested_at"?: string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "account_id"?: string,"cancelled_at"?: string | null,"created_at"?: string,"id"?: string,"requested_at"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"app_settings": {
                  Row: {
                    "created_at": string,"int_value": number | null,"is_public": boolean,"key": string,"text_value": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"int_value"?: number | null,"is_public"?: boolean,"key": string,"text_value"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"int_value"?: number | null,"is_public"?: boolean,"key"?: string,"text_value"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"id": string,"metadata": NonNullable<Json>,"subject_id": string | null,"subject_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"subject_id"?: string | null,"subject_type"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"subject_id"?: string | null,"subject_type"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"consents": {
                  Row: {
                    "consent_type": Database["public"]['Enums']["consent_type"],"created_at": string,"document_version": string,"granted": boolean,"id": string,"source": Database["public"]['Enums']["consent_source"],"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consent_type": Database["public"]['Enums']["consent_type"],"created_at"?: string,"document_version": string,"granted": boolean,"id"?: string,"source": Database["public"]['Enums']["consent_source"],"user_id"?: string | null
                  }
                  Update: {
                    "consent_type"?: Database["public"]['Enums']["consent_type"],"created_at"?: string,"document_version"?: string,"granted"?: boolean,"id"?: string,"source"?: Database["public"]['Enums']["consent_source"],"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"legal_versions": {
                  Row: {
                    "consent_type": Database["public"]['Enums']["consent_type"],"created_at": string,"updated_at": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "consent_type": Database["public"]['Enums']["consent_type"],"created_at"?: string,"updated_at"?: string,"version": string
                  }
                  Update: {
                    "consent_type"?: Database["public"]['Enums']["consent_type"],"created_at"?: string,"updated_at"?: string,"version"?: string
                  }
                  Relationships: [
                    
                  ]
                },"partner_applications": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"audit_flushed_at": string,"audit_pending_fields": (string)[],"business_email": string | null,"business_mobile": string | null,"business_name": string | null,"city": string | null,"contact_designation": string | null,"contact_name": string | null,"created_at": string,"decision_reason": string | null,"description": string | null,"gstin": string | null,"gstin_last4": string | null,"id": string,"landmark": string | null,"owner_user_id": string,"pan": string | null,"pan_last4": string | null,"partner_type": Database["public"]['Enums']["partner_type"],"pincode": string | null,"requested_capabilities": (string)[],"review_round": number,"reviewed_at": string | null,"reviewed_by": string | null,"state_code": string | null,"status": Database["public"]['Enums']["partner_application_status"],"submitted_at": string | null,"type_details": NonNullable<Json>,"updated_at": string,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"audit_flushed_at"?: string,"audit_pending_fields"?: (string)[],"business_email"?: string | null,"business_mobile"?: string | null,"business_name"?: string | null,"city"?: string | null,"contact_designation"?: string | null,"contact_name"?: string | null,"created_at"?: string,"decision_reason"?: string | null,"description"?: string | null,"gstin"?: string | null,"gstin_last4"?: never,"id"?: string,"landmark"?: string | null,"owner_user_id": string,"pan"?: string | null,"pan_last4"?: never,"partner_type": Database["public"]['Enums']["partner_type"],"pincode"?: string | null,"requested_capabilities"?: (string)[],"review_round"?: number,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"state_code"?: string | null,"status"?: Database["public"]['Enums']["partner_application_status"],"submitted_at"?: string | null,"type_details"?: NonNullable<Json>,"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"audit_flushed_at"?: string,"audit_pending_fields"?: (string)[],"business_email"?: string | null,"business_mobile"?: string | null,"business_name"?: string | null,"city"?: string | null,"contact_designation"?: string | null,"contact_name"?: string | null,"created_at"?: string,"decision_reason"?: string | null,"description"?: string | null,"gstin"?: string | null,"gstin_last4"?: never,"id"?: string,"landmark"?: string | null,"owner_user_id"?: string,"pan"?: string | null,"pan_last4"?: never,"partner_type"?: Database["public"]['Enums']["partner_type"],"pincode"?: string | null,"requested_capabilities"?: (string)[],"review_round"?: number,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"state_code"?: string | null,"status"?: Database["public"]['Enums']["partner_application_status"],"submitted_at"?: string | null,"type_details"?: NonNullable<Json>,"updated_at"?: string,"website"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"partner_decisions": {
                  Row: {
                    "actor_id": string | null,"application_id": string,"created_at": string,"from_status": Database["public"]['Enums']["partner_application_status"] | null,"id": string,"reason": string | null,"review_round": number,"to_status": Database["public"]['Enums']["partner_application_status"],"withdrawn": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"application_id": string,"created_at"?: string,"from_status"?: Database["public"]['Enums']["partner_application_status"] | null,"id"?: string,"reason"?: string | null,"review_round": number,"to_status": Database["public"]['Enums']["partner_application_status"],"withdrawn"?: boolean
                  }
                  Update: {
                    "actor_id"?: string | null,"application_id"?: string,"created_at"?: string,"from_status"?: Database["public"]['Enums']["partner_application_status"] | null,"id"?: string,"reason"?: string | null,"review_round"?: number,"to_status"?: Database["public"]['Enums']["partner_application_status"],"withdrawn"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_decisions_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "partner_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_documents": {
                  Row: {
                    "application_id": string,"created_at": string,"declared_mime": string,"declared_size": number,"deleted_at": string | null,"doc_type": string,"id": string,"owner_user_id": string,"pending_expires_at": string,"review_state": Database["public"]['Enums']["partner_document_state"],"size_bytes": number | null,"storage_path": string,"updated_at": string,"uploaded_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"created_at"?: string,"declared_mime": string,"declared_size": number,"deleted_at"?: string | null,"doc_type": string,"id"?: string,"owner_user_id": string,"pending_expires_at": string,"review_state"?: Database["public"]['Enums']["partner_document_state"],"size_bytes"?: number | null,"storage_path": string,"updated_at"?: string,"uploaded_at"?: string | null
                  }
                  Update: {
                    "application_id"?: string,"created_at"?: string,"declared_mime"?: string,"declared_size"?: number,"deleted_at"?: string | null,"doc_type"?: string,"id"?: string,"owner_user_id"?: string,"pending_expires_at"?: string,"review_state"?: Database["public"]['Enums']["partner_document_state"],"size_bytes"?: number | null,"storage_path"?: string,"updated_at"?: string,"uploaded_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_documents_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "partner_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_review_items": {
                  Row: {
                    "application_id": string,"created_at": string,"id": string,"partner_note": string,"review_round": number,"target_key": string,"target_type": Database["public"]['Enums']["partner_review_target"]
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"created_at"?: string,"id"?: string,"partner_note": string,"review_round": number,"target_key": string,"target_type": Database["public"]['Enums']["partner_review_target"]
                  }
                  Update: {
                    "application_id"?: string,"created_at"?: string,"id"?: string,"partner_note"?: string,"review_round"?: number,"target_key"?: string,"target_type"?: Database["public"]['Enums']["partner_review_target"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_review_items_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "partner_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_review_notes": {
                  Row: {
                    "application_id": string,"author_id": string,"body": string,"created_at": string,"decision_id": string | null,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"author_id": string,"body": string,"created_at"?: string,"decision_id"?: string | null,"id"?: string
                  }
                  Update: {
                    "application_id"?: string,"author_id"?: string,"body"?: string,"created_at"?: string,"decision_id"?: string | null,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_review_notes_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "partner_applications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_review_notes_decision_id_fkey"
      columns: ["decision_id"]
isOneToOne: false
      referencedRelation: "partner_decisions"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_addresses": {
                  Row: {
                    "city": string,"created_at": string,"id": string,"is_default": boolean,"label": string,"landmark": string | null,"latitude": number | null,"line1": string,"line2": string | null,"longitude": number | null,"patient_profile_id": string,"pincode": string,"state": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city": string,"created_at"?: string,"id"?: string,"is_default"?: boolean,"label": string,"landmark"?: string | null,"latitude"?: number | null,"line1": string,"line2"?: string | null,"longitude"?: number | null,"patient_profile_id": string,"pincode": string,"state": string,"updated_at"?: string
                  }
                  Update: {
                    "city"?: string,"created_at"?: string,"id"?: string,"is_default"?: boolean,"label"?: string,"landmark"?: string | null,"latitude"?: number | null,"line1"?: string,"line2"?: string | null,"longitude"?: number | null,"patient_profile_id"?: string,"pincode"?: string,"state"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_addresses_patient_profile_id_fkey"
      columns: ["patient_profile_id"]
isOneToOne: false
      referencedRelation: "patient_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_profiles": {
                  Row: {
                    "archived_at": string | null,"archived_by": string | null,"consultation_language": string | null,"contact_phone": string | null,"created_at": string,"created_by": string | null,"date_of_birth": string | null,"full_name": string,"gender": Database["public"]['Enums']["profile_gender"] | null,"id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"consultation_language"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"created_by"?: string | null,"date_of_birth"?: string | null,"full_name": string,"gender"?: Database["public"]['Enums']["profile_gender"] | null,"id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"consultation_language"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"created_by"?: string | null,"date_of_birth"?: string | null,"full_name"?: string,"gender"?: Database["public"]['Enums']["profile_gender"] | null,"id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profile_access": {
                  Row: {
                    "account_id": string,"created_at": string,"granted_at": string,"id": string,"patient_profile_id": string,"relationship": Database["public"]['Enums']["profile_relationship"],"revoked_at": string | null,"role": Database["public"]['Enums']["profile_access_role"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"granted_at"?: string,"id"?: string,"patient_profile_id": string,"relationship": Database["public"]['Enums']["profile_relationship"],"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["profile_access_role"],"updated_at"?: string
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"granted_at"?: string,"id"?: string,"patient_profile_id"?: string,"relationship"?: Database["public"]['Enums']["profile_relationship"],"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["profile_access_role"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_access_patient_profile_id_fkey"
      columns: ["patient_profile_id"]
isOneToOne: false
      referencedRelation: "patient_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"email": string | null,"full_name": string,"id": string,"last_seen_at": string | null,"phone": string | null,"preferred_language": string,"step_up_cleared_session": string | null,"step_up_pending_sessions": (string)[],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name": string,"id": string,"last_seen_at"?: string | null,"phone"?: string | null,"preferred_language"?: string,"step_up_cleared_session"?: string | null,"step_up_pending_sessions"?: (string)[],"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string,"id"?: string,"last_seen_at"?: string | null,"phone"?: string | null,"preferred_language"?: string,"step_up_cleared_session"?: string | null,"step_up_pending_sessions"?: (string)[],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rate_limits": {
                  Row: {
                    "hits": number,"key_hash": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hits": number,"key_hash": string,"window_start": string
                  }
                  Update: {
                    "hits"?: number,"key_hash"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"staff_invitation_roles": {
                  Row: {
                    "invitation_id": string,"role_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "invitation_id": string,"role_key": string
                  }
                  Update: {
                    "invitation_id"?: string,"role_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_invitation_roles_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "staff_invitations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_invitation_roles_role_key_fkey"
      columns: ["role_key"]
isOneToOne: false
      referencedRelation: "staff_roles"
      referencedColumns: ["key"]
    }
                  ]
                },"staff_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_user_id": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"revoked_at": string | null,"revoked_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_user_id"?: string | null,"created_at"?: string,"email": string,"expires_at": string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_user_id"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"staff_members": {
                  Row: {
                    "created_at": string,"deactivated_at": string | null,"deactivated_by": string | null,"deactivation_reason": string | null,"display_name": string,"invitation_id": string | null,"last_sign_in_at": string | null,"login_email": string,"reactivated_at": string | null,"reactivated_by": string | null,"reactivation_reason": string | null,"status": Database["public"]['Enums']["staff_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"deactivation_reason"?: string | null,"display_name": string,"invitation_id"?: string | null,"last_sign_in_at"?: string | null,"login_email": string,"reactivated_at"?: string | null,"reactivated_by"?: string | null,"reactivation_reason"?: string | null,"status"?: Database["public"]['Enums']["staff_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"deactivation_reason"?: string | null,"display_name"?: string,"invitation_id"?: string | null,"last_sign_in_at"?: string | null,"login_email"?: string,"reactivated_at"?: string | null,"reactivated_by"?: string | null,"reactivation_reason"?: string | null,"status"?: Database["public"]['Enums']["staff_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_members_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "staff_invitations"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_permissions": {
                  Row: {
                    "created_at": string,"description": string,"key": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"key": string,"sort_order": number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"key"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"staff_role_assignments": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"id": string,"revoke_reason": string | null,"revoked_at": string | null,"revoked_by": string | null,"role_key": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"id"?: string,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role_key": string,"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"id"?: string,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role_key"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_role_assignments_role_key_fkey"
      columns: ["role_key"]
isOneToOne: false
      referencedRelation: "staff_roles"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "staff_role_assignments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "staff_members"
      referencedColumns: ["user_id"]
    }
                  ]
                },"staff_role_permissions": {
                  Row: {
                    "permission_key": string,"role_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_key": string,"role_key": string
                  }
                  Update: {
                    "permission_key"?: string,"role_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_role_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "staff_permissions"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "staff_role_permissions_role_key_fkey"
      columns: ["role_key"]
isOneToOne: false
      referencedRelation: "staff_roles"
      referencedColumns: ["key"]
    }
                  ]
                },"staff_roles": {
                  Row: {
                    "created_at": string,"description": string,"is_system": boolean,"key": string,"label": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"is_system"?: boolean,"key": string,"label": string,"sort_order": number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"is_system"?: boolean,"key"?: string,"label"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"staff_sessions": {
                  Row: {
                    "chain_started_at": string,"created_at": string,"previous_session_id": string | null,"revoked_at": string | null,"session_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chain_started_at": string,"created_at"?: string,"previous_session_id"?: string | null,"revoked_at"?: string | null,"session_id": string,"user_id": string
                  }
                  Update: {
                    "chain_started_at"?: string,"created_at"?: string,"previous_session_id"?: string | null,"revoked_at"?: string | null,"session_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_roles": {
                  Row: {
                    "created_at": string,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_staff_invitation":
{ Args: { "p_display_name": string }; Returns: string
                           },
"actable_profile_ids":
{ Args: { "p_capability": Database["public"]['Enums']["profile_capability"] }; Returns: string[]
                           },
"active_dependent_count":
{ Args: { "p_account": string }; Returns: number
                           },
"admin_add_partner_note":
{ Args: { "p_body": string,"p_id": string }; Returns: string
                           },
"admin_audit_page":
{ Args: { "p_action"?: string,"p_actor"?: string,"p_before_at"?: string,"p_before_id"?: string,"p_from"?: string,"p_limit"?: number,"p_to"?: string }; Returns: {
              "action": string,"actor_id": string,"created_at": string,"id": string,"metadata": Json,"subject_id": string,"subject_type": string
            }[]
                           },
"admin_open_partner_document":
{ Args: { "p_id": string }; Returns: {
              "declared_mime": string,"storage_path": string
            }[]
                           },
"admin_partner_application":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_partner_queue":
{ Args: { "p_after_at"?: string,"p_after_id"?: string,"p_limit"?: number,"p_search"?: string,"p_type": Database["public"]['Enums']["partner_type"],"p_view"?: string }; Returns: {
              "business_name": string,"city": string,"document_count": number,"id": string,"is_self": boolean,"picked_up_by_name": string,"review_round": number,"sort_at": string,"state_code": string,"status": Database["public"]['Enums']["partner_application_status"],"withdrawn": boolean
            }[]
                           },
"admin_partner_queue_summary":
{ Args: { "p_type": Database["public"]['Enums']["partner_type"] }; Returns: {
              "app_count": number,"oldest_at": string,"view_name": string
            }[]
                           },
"admin_queue_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "count": number,"oldest_submitted_at": string,"partner_type": Database["public"]['Enums']["partner_type"],"status": Database["public"]['Enums']["partner_application_status"]
            }[]
                           },
"admin_reveal_partner_tax_ids":
{ Args: { "p_id": string }; Returns: {
              "gstin": string,"pan": string
            }[]
                           },
"admin_role_catalog":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_staff_get":
{ Args: { "p_user_id": string }; Returns: {
              "assignments": Json,"created_at": string,"deactivated_at": string,"deactivation_reason": string,"display_name": string,"holds_powerful_role": boolean,"is_last_super_admin": boolean,"is_self": boolean,"last_sign_in_at": string,"login_email": string,"reactivated_at": string,"recent_events": Json,"status": Database["public"]['Enums']["staff_status"],"user_id": string
            }[]
                           },
"admin_staff_invitations":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"roles": Json
            }[]
                           },
"admin_staff_list":
{ Args: { "p_search"?: string,"p_status"?: Database["public"]['Enums']["staff_status"] }; Returns: {
              "created_at": string,"display_name": string,"last_sign_in_at": string,"login_email": string,"roles": Json,"status": Database["public"]['Enums']["staff_status"],"truncated": boolean,"user_id": string
            }[]
                           },
"archive_dependent":
{ Args: { "p_profile_id": string }; Returns: undefined
                           },
"audit_metadata_visible":
{ Args: { "p_metadata": Json }; Returns: Json
                           },
"can_act_for":
{ Args: { "p_capability": Database["public"]['Enums']["profile_capability"],"p_profile": string }; Returns: boolean
                           },
"cancel_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"complete_step_up":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"complete_step_up_server":
{ Args: { "p_session_id": string,"p_user_id": string }; Returns: undefined
                           },
"create_dependent":
{ Args: { "p_adult_permission"?: boolean,"p_consultation_language"?: string,"p_contact_phone"?: string,"p_date_of_birth": string,"p_full_name": string,"p_gender"?: Database["public"]['Enums']["profile_gender"],"p_relationship": Database["public"]['Enums']["profile_relationship"] }; Returns: string
                           },
"create_partner_application":
{ Args: { "p_type": Database["public"]['Enums']["partner_type"] }; Returns: string
                           },
"current_session_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_staff_session_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"deactivate_staff":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: undefined
                           },
"delete_patient_address":
{ Args: { "p_address_id": string }; Returns: undefined
                           },
"dependent_cap":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"discard_partner_document":
{ Args: { "p_id": string,"p_reason"?: string }; Returns: undefined
                           },
"ensure_self_profile":
{ Args: { "p_account": string }; Returns: undefined
                           },
"finalize_partner_document":
{ Args: { "p_id": string }; Returns: undefined
                           },
"finish_partner_signup":
{ Args: { "p_full_name": string,"p_source": Database["public"]['Enums']["consent_source"] }; Returns: undefined
                           },
"finish_signup":
{ Args: { "p_full_name": string,"p_marketing": boolean,"p_source": Database["public"]['Enums']["consent_source"] }; Returns: undefined
                           },
"grant_staff_role":
{ Args: { "p_role_key": string,"p_user_id": string }; Returns: undefined
                           },
"gstin_checksum_valid":
{ Args: { "p_gstin": string }; Returns: boolean
                           },
"has_current_consent":
{ Args: { "p_type": Database["public"]['Enums']["consent_type"],"p_user_id": string }; Returns: boolean
                           },
"has_current_terms":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"has_permission":
{ Args: { "p_permission": string }; Returns: boolean
                           },
"has_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: boolean
                           },
"invite_staff":
{ Args: { "p_email": string,"p_role_keys": (string)[] }; Returns: string
                           },
"is_active_super_admin":
{ Args: { "p_user": string }; Returns: boolean
                           },
"is_iso_date":
{ Args: { "p_value": string }; Returns: boolean
                           },
"ist_today":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"my_auth_state":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_partner_state":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_staff_state":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"normalise_person_name":
{ Args: { "p_name": string }; Returns: string
                           },
"partner_allowed_transitions":
{ Args: { "p_status": Database["public"]['Enums']["partner_application_status"] }; Returns: (Database["public"]['Enums']["partner_application_status"])[]
                           },
"partner_doc_type_mimes":
{ Args: { "p_doc_type": string,"p_type": Database["public"]['Enums']["partner_type"] }; Returns: (string)[]
                           },
"partner_document_readable":
{ Args: { "p_name": string }; Returns: boolean
                           },
"partner_document_staff_readable":
{ Args: { "p_name": string }; Returns: boolean
                           },
"partner_document_upload_allowed":
{ Args: { "p_name": string }; Returns: boolean
                           },
"partner_documents_missing":
{ Args: { "p_application_id": string }; Returns: (string)[]
                           },
"partner_flush_section_audit":
{ Args: { "p_application_id": string }; Returns: undefined
                           },
"partner_missing_sections":
{ Args: { "p_application_id": string }; Returns: (string)[]
                           },
"partner_onboarding_open":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"partner_permission_key":
{ Args: { "p_action": string,"p_type": Database["public"]['Enums']["partner_type"] }; Returns: string
                           },
"partner_review_target_valid":
{ Args: { "p_application_id": string,"p_key": string,"p_type": Database["public"]['Enums']["partner_review_target"] }; Returns: boolean
                           },
"partner_staff_visible":
{ Args: { "p_status": Database["public"]['Enums']["partner_application_status"],"p_submitted_at": string }; Returns: boolean
                           },
"partner_type_details_ok":
{ Args: { "p_details": Json,"p_strict": boolean,"p_type": Database["public"]['Enums']["partner_type"] }; Returns: boolean
                           },
"raise_profile_error":
{ Args: { "p_key": string }; Returns: undefined
                           },
"rate_limit_hit":
{ Args: { "p_key_hash": string,"p_max": number,"p_window_seconds": number }; Returns: boolean
                           },
"rate_limit_reset":
{ Args: { "p_key_hash": string }; Returns: undefined
                           },
"rate_limits_cleanup":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"reactivate_staff":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: undefined
                           },
"record_consent":
{ Args: { "p_granted": boolean }; Returns: undefined
                           },
"record_sign_out_everywhere":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"register_staff_session":
{ Args: { "p_previous_session_id"?: string,"p_session_id": string,"p_user_id": string }; Returns: string
                           },
"request_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"restore_dependent":
{ Args: { "p_profile_id": string }; Returns: undefined
                           },
"review_partner_application":
{ Args: { "p_decision": Database["public"]['Enums']["partner_application_status"],"p_id": string,"p_internal_note"?: string,"p_items"?: Json,"p_reason": string }; Returns: undefined
                           },
"revoke_staff_invitation":
{ Args: { "p_id": string }; Returns: undefined
                           },
"revoke_staff_role":
{ Args: { "p_reason": string,"p_role_key": string,"p_user_id": string }; Returns: undefined
                           },
"self_profile_id":
{ Args: { "p_account": string }; Returns: string
                           },
"session_is_recent":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"set_default_address":
{ Args: { "p_address_id": string }; Returns: undefined
                           },
"staff_action_cap":
{ Args: { "p_actions": (string)[],"p_default": number,"p_setting": string }; Returns: undefined
                           },
"staff_actions_last_hour":
{ Args: { "p_actions": (string)[],"p_actor": string }; Returns: number
                           },
"staff_authorised":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"staff_cap_lock":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"staff_change_actions":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"staff_change_prelude":
{ Args: { "p_actions": (string)[],"p_cap_default": number,"p_cap_key": string }; Returns: string
                           },
"staff_holds_powerful_role":
{ Args: { "p_user": string }; Returns: boolean
                           },
"staff_lock":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"staff_login_allowed":
{ Args: { "p_email": string }; Returns: boolean
                           },
"staff_reason_ok":
{ Args: { "p_reason": string }; Returns: boolean
                           },
"staff_record_usable":
{ Args: { "p_user": string }; Returns: boolean
                           },
"staff_require":
{ Args: { "p_permission": string }; Returns: undefined
                           },
"staff_role_is_powerful":
{ Args: { "p_role": string }; Returns: boolean
                           },
"staff_roles_json":
{ Args: { "p_user": string }; Returns: Json
                           },
"staff_setting":
{ Args: { "p_default": number,"p_key": string }; Returns: number
                           },
"staff_would_remove_last_super_admin":
{ Args: { "p_target": string }; Returns: boolean
                           },
"start_partner_document":
{ Args: { "p_application": string,"p_doc_type": string,"p_mime": string,"p_size": number }; Returns: Json
                           },
"step_up_needed":
{ Args: { "p_cleared": string,"p_last_seen_at": string,"p_session": string }; Returns: boolean
                           },
"submit_partner_application":
{ Args: { "p_agreement_version": string,"p_id": string,"p_listing_version": string }; Returns: undefined
                           },
"touch_last_seen":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"unconfirmed_users_older_than":
{ Args: { "p_age": string }; Returns: string[]
                           },
"update_patient_profile":
{ Args: { "p_adult_permission"?: boolean,"p_clear"?: (string)[],"p_consultation_language"?: string,"p_contact_phone"?: string,"p_date_of_birth"?: string,"p_full_name"?: string,"p_gender"?: Database["public"]['Enums']["profile_gender"],"p_profile_id": string }; Returns: undefined
                           },
"upsert_patient_address":
{ Args: { "p_address_id"?: string,"p_city": string,"p_clear"?: (string)[],"p_label": string,"p_landmark"?: string,"p_latitude"?: number,"p_line1": string,"p_line2"?: string,"p_longitude"?: number,"p_pincode": string,"p_profile_id": string,"p_state": string }; Returns: string
                           },
"verified_email":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"withdraw_partner_application":
{ Args: { "p_id": string }; Returns: undefined
                           },
"write_audit":
{ Args: { "p_action": string,"p_actor_id": string,"p_metadata"?: Json,"p_subject_id": string,"p_subject_type": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_role": "patient"|"clinic_admin"|"clinic_staff"|"doctor"|"pharmacy_staff"|"shop_partner"|"delivery_partner"|"support"|"admin"|"partner"|"partner_reviewer","consent_source": "phone"|"email"|"google"|"profile"|"partner_onboarding","consent_type": "terms_privacy"|"marketing"|"partner_agreement"|"partner_listing","partner_application_status": "draft"|"submitted"|"under_review"|"needs_changes"|"approved"|"rejected"|"suspended","partner_document_state": "pending_check"|"uploaded"|"needs_replacement","partner_review_target": "section"|"document","partner_type": "shop"|"clinic"|"independent_doctor","profile_access_role": "owner","profile_capability": "read"|"manage"|"book"|"view_records","profile_gender": "female"|"male"|"other"|"prefer_not_to_say","profile_relationship": "self"|"child"|"parent"|"spouse"|"sibling"|"grandparent"|"other","staff_status": "active"|"deactivated"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "app_role": ["patient", "clinic_admin", "clinic_staff", "doctor", "pharmacy_staff", "shop_partner", "delivery_partner", "support", "admin", "partner", "partner_reviewer"],"consent_source": ["phone", "email", "google", "profile", "partner_onboarding"],"consent_type": ["terms_privacy", "marketing", "partner_agreement", "partner_listing"],"partner_application_status": ["draft", "submitted", "under_review", "needs_changes", "approved", "rejected", "suspended"],"partner_document_state": ["pending_check", "uploaded", "needs_replacement"],"partner_review_target": ["section", "document"],"partner_type": ["shop", "clinic", "independent_doctor"],"profile_access_role": ["owner"],"profile_capability": ["read", "manage", "book", "view_records"],"profile_gender": ["female", "male", "other", "prefer_not_to_say"],"profile_relationship": ["self", "child", "parent", "spouse", "sibling", "grandparent", "other"],"staff_status": ["active", "deactivated"]
          }
        }
} as const
