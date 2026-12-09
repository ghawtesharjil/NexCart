import type { OrderRefundResponse } from "@/types/order";

export type CleanupJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export interface CleanupBatchResponse {
  claimed: number;
  deleted: number;
  retrying: number;
  failed: number;
  deferred_referenced: number;
}

export interface CleanupRequeueAuditResponse {
  admin_user_id: number | null;
  previous_attempt_count: number;
  previous_error_code: string | null;
  requeued_at: string;
}

export interface CleanupJobResponse {
  id: number;
  public_id: string;
  status: CleanupJobStatus;
  attempt_count: number;
  manual_requeue_count: number;
  last_error_code: string | null;
  next_attempt_at: string;
  lease_expires_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  requeue_history: CleanupRequeueAuditResponse[];
}

export interface AdminPaymentRefundResponse extends OrderRefundResponse {
  order_id: number;
  initiated_by_admin_id: number | null;
  last_error_code: string | null;
  last_checked_at: string | null;
  audit_history: {
    id: number;
    event_type: string;
    previous_status: string | null;
    new_status: string | null;
    admin_user_id: number | null;
    error_code: string | null;
    created_at: string;
  }[];
}
