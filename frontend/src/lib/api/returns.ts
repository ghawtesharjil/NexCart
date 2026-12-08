import { apiClient } from "@/lib/api/client";
import { PAYMENT_ENDPOINTS, RETURN_ENDPOINTS } from "@/lib/api/endpoints";
import type { CustomerRefund, ReturnRequest } from "@/types/phase6";

function requireReturnRequest(
  value: ReturnRequest | undefined,
): ReturnRequest {
  if (!value || typeof value !== "object") {
    throw new Error("The returns service did not return request details.");
  }
  return value;
}

async function requireReturnList(
  value: ReturnRequest[] | undefined,
): Promise<ReturnRequest[]> {
  if (!Array.isArray(value)) {
    throw new Error("The returns service did not return a request list.");
  }
  return value;
}

export async function getMyReturnRequests(
  accessToken: string,
  signal?: AbortSignal,
): Promise<ReturnRequest[]> {
  return requireReturnList(
    await apiClient.get<ReturnRequest[]>(RETURN_ENDPOINTS.mine, {
      accessToken,
      signal,
    }),
  );
}

export async function createReturnRequest(
  accessToken: string,
  input: { order_id: number; reason: string; details: string },
): Promise<ReturnRequest> {
  return requireReturnRequest(
    await apiClient.post<ReturnRequest>(
      RETURN_ENDPOINTS.create,
      input,
      { accessToken },
    ),
  );
}

export async function getAdminReturnRequests(
  accessToken: string,
  signal?: AbortSignal,
): Promise<ReturnRequest[]> {
  return requireReturnList(
    await apiClient.get<ReturnRequest[]>(RETURN_ENDPOINTS.admin, {
      accessToken,
      signal,
    }),
  );
}

export async function decideAdminReturnRequest(
  accessToken: string,
  requestId: number,
  decision: "approve" | "reject",
  rejectionReason?: string,
): Promise<ReturnRequest> {
  return requireReturnRequest(
    await apiClient.patch<ReturnRequest>(
      RETURN_ENDPOINTS.decide(requestId),
      {
        decision,
        rejection_reason:
          decision === "reject" ? rejectionReason : undefined,
      },
      { accessToken },
    ),
  );
}

export async function refreshAdminReturnRefund(
  accessToken: string,
  requestId: number,
): Promise<ReturnRequest> {
  return requireReturnRequest(
    await apiClient.post<ReturnRequest>(
      RETURN_ENDPOINTS.refreshRefund(requestId),
      undefined,
      { accessToken },
    ),
  );
}

export async function getMyRefunds(
  accessToken: string,
  signal?: AbortSignal,
): Promise<CustomerRefund[]> {
  const refunds = await apiClient.get<CustomerRefund[]>(
    PAYMENT_ENDPOINTS.refunds,
    { accessToken, signal },
  );
  if (!Array.isArray(refunds)) {
    throw new Error("The refund service did not return a refund list.");
  }
  return refunds;
}
