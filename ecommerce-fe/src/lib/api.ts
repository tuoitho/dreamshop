import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios"
import { toast } from "sonner"
import type {
  ApiError,
  ApiResponse,
  CartData,
  CreateOrderPayload,
  CreateOrderResult,
  CreateReviewPayload,
  CreateShippingAddressPayload,
  CurrentUser,
  DeleteReviewResult,
  FavoriteData,
  LoginRequest,
  LoginResponse,
  MarkAllNotificationsReadResult,
  MarkNotificationReadResult,
  NotificationPage,
  NotificationUnreadCountResult,
  NotificationWSTicketResult,
  OrderDetail,
  OrderListResult,
  ProductDetail,
  ProductReviewsPage,
  RegisterRequest,
  RegisterResponse,
  ReviewEligibility,
  ReviewMediaPresignResult,
  ReviewMutationResult,
  SearchProductsParams,
  SearchProductsResult,
  ShippingAddress,
  UpdateProfileRequest,
  UpdateReviewPayload,
} from "./types"
import { clearAccessToken, getAccessToken, getSessionEpoch, runSingleFlightRefresh, setAccessToken } from "./auth-session"
import { resolveErrorMessage } from "./error-messages"

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000/api/v1"

export const http = axios.create({
  baseURL: BASE_URL,
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
})

function isMutation(config: { method?: string } | undefined): boolean {
  return Boolean(config?.method && config.method.toLowerCase() !== "get")
}

function responseMessage(data: unknown): string | undefined {
  return data && typeof data === "object" && "message" in data && typeof data.message === "string"
    ? data.message
    : undefined
}

function shouldSuppressMutationSuccessToast(response: {
  config?: { method?: string; url?: string; data?: unknown; _silentToast?: boolean }
  data?: unknown
}): boolean {
  if (response.config?._silentToast) {
    return true
  }
  const method = response.config?.method?.toLowerCase()
  const url = response.config?.url ?? ""
  if (method === "post" && url.endsWith("/auth/login")) {
    return true
  }
  if (method === "post" && url.endsWith("/orders")) {
    const envelope = response.data as Partial<ApiResponse<CreateOrderResult>> | undefined
    if (envelope?.data?.payUrl) {
      return true
    }
  }
  if (method !== "post" || !url.endsWith("/cart/items")) {
    return false
  }
  const envelope = response.data as Partial<ApiResponse<CartData>> | undefined
  const cart = envelope?.data
  if (!cart || cart.degraded !== false || !Array.isArray(cart.items)) {
    return false
  }
  let reqBody: { productId?: string; skuId?: string } | undefined
  const rawData = response.config?.data
  if (typeof rawData === "string") {
    try {
      reqBody = JSON.parse(rawData) as { productId?: string; skuId?: string }
    } catch {
      return false
    }
  } else if (rawData && typeof rawData === "object") {
    reqBody = rawData as { productId?: string; skuId?: string }
  }
  if (!reqBody?.productId || !reqBody?.skuId) {
    return false
  }
  const target = cart.items.find(
    (item) => item.productId === reqBody.productId && item.skuId === reqBody.skuId
  )
  return target?.status === "OUT_OF_STOCK" || target?.status === "UNAVAILABLE"
}

export const refreshHttp = axios.create({
  baseURL: BASE_URL,
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
})

export async function refreshAccessToken(): Promise<string> {
  return runSingleFlightRefresh(async () => {
    const startEpoch = getSessionEpoch()
    const { data } = await refreshHttp.post<ApiResponse<LoginResponse>>("/auth/refresh")
    if (getSessionEpoch() !== startEpoch) {
      throw new Error("Session changed during token refresh")
    }
    setAccessToken(data.data.accessToken)
    return data.data.accessToken
  })
}

type SessionAwareRequestConfig = InternalAxiosRequestConfig & {
  _retried?: boolean
  _sessionEpoch?: number
  _silentToast?: boolean
}

http.interceptors.request.use((config) => {
  ;(config as SessionAwareRequestConfig)._sessionEpoch = getSessionEpoch()
  const token = getAccessToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

http.interceptors.response.use((response) => {
  if (isMutation(response.config) && !shouldSuppressMutationSuccessToast(response)) {
    const message = responseMessage(response.data)
    if (message) toast.success(message)
  }
  return response
}, async (error: AxiosError) => {
  const config = error.config as SessionAwareRequestConfig | undefined
  const url = config?.url ?? ""
  const requestEpoch = config?._sessionEpoch ?? getSessionEpoch()
  if (
    error.response?.status !== 401 ||
    url.startsWith("/auth/") ||
    !config ||
    config._retried ||
    requestEpoch !== getSessionEpoch()
  ) {
    if (isMutation(config) && !config?._silentToast) {
      const errorCode =
        error.response?.data &&
        typeof error.response.data === "object" &&
        "code" in error.response.data &&
        typeof (error.response.data as { code?: unknown }).code === "string"
          ? (error.response.data as { code: string }).code
          : undefined
      if (
        errorCode !== "REQUEST_IN_PROGRESS" &&
        errorCode !== "PRODUCT_SNAPSHOT_MISMATCH" &&
        errorCode !== "INVENTORY_INSUFFICIENT"
      ) {
        toast.error(resolveErrorMessage(toClientError(error)))
      }
    }
    return Promise.reject(error)
  }
  config._retried = true
  try {
    const token = await refreshAccessToken()
    if (getSessionEpoch() !== requestEpoch) {
      return Promise.reject(error)
    }
    config.headers.Authorization = `Bearer ${token}`
    return http(config)
  } catch {
    if (getSessionEpoch() === requestEpoch) {
      clearAccessToken()
    }
    if (isMutation(config) && !config?._silentToast) {
      const errorCode =
        error.response?.data &&
        typeof error.response.data === "object" &&
        "code" in error.response.data &&
        typeof (error.response.data as { code?: unknown }).code === "string"
          ? (error.response.data as { code: string }).code
          : undefined
      if (
        errorCode !== "REQUEST_IN_PROGRESS" &&
        errorCode !== "PRODUCT_SNAPSHOT_MISMATCH" &&
        errorCode !== "INVENTORY_INSUFFICIENT"
      ) {
        toast.error(resolveErrorMessage(toClientError(error)))
      }
    }
    return Promise.reject(error)
  }
})

export class ApiClientError extends Error {
  readonly status: number | null
  readonly code?: string
  readonly traceId?: string
  readonly errors?: Record<string, string>

  constructor(status: number | null, message: string, code?: string, traceId?: string, errors?: Record<string, string>) {
    super(message)
    this.name = "ApiClientError"
    this.status = status
    this.code = code
    this.traceId = traceId
    this.errors = errors
  }
}

export function toClientError(error: unknown): ApiClientError {
  if (error instanceof ApiClientError) return error
  if (error instanceof AxiosError) {
    const body = error.response?.data as Partial<ApiError> | undefined
    if (body && typeof body.message === "string") {
      return new ApiClientError(error.response?.status ?? null, body.message, body.code, body.traceId, body.errors)
    }
    return new ApiClientError(error.response?.status ?? null, error.message)
  }
  return new ApiClientError(null, error instanceof Error ? error.message : "Unexpected error")
}

export function toErrorInfo(error: unknown): { message: string; code?: string } {
  const clientError = toClientError(error)
  return { message: resolveErrorMessage(clientError), code: clientError.code }
}

function toStorefrontQuery(params: SearchProductsParams): Record<string, string | number> {
  const query: Record<string, string | number> = {}
  if (params.q) query.q = params.q
  if (params.categoryId) query["danh-muc"] = params.categoryId
  if (params.priceMin !== undefined || params.priceMax !== undefined) {
    query.gia = `${params.priceMin ?? 0}-${params.priceMax ?? 0}`
  }
  if (params.onSale) query["giam-gia"] = 1
  if (params.ratingMin) query["danh-gia"] = params.ratingMin
  if (params.sort) query["sap-xep"] = params.sort
  if (params.page !== undefined) query.page = params.page
  if (params.pageSize !== undefined) query.pageSize = params.pageSize
  return query
}

export async function searchProducts(
  params: SearchProductsParams,
  signal?: AbortSignal
): Promise<SearchProductsResult> {
  try {
    const { data } = await http.get<ApiResponse<SearchProductsResult>>("/storefront/products", {
      params: toStorefrontQuery(params),
      signal,
    })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function getProduct(id: string, signal?: AbortSignal): Promise<ProductDetail> {
  try {
    const { data } = await http.get<ApiResponse<ProductDetail>>(`/storefront/products/${id}`, { signal })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function listStorefrontCategories(
  signal?: AbortSignal
): Promise<import("./types").StorefrontCategory[]> {
  try {
    const { data } = await http.get<
      ApiResponse<{ items: import("./types").StorefrontCategory[] }>
    >("/storefront/categories", { signal })
    return data.data.items
  } catch (error) {
    throw toClientError(error)
  }
}

export async function login(payload: LoginRequest): Promise<LoginResponse & { message?: string }> {
  try {
    const { data } = await http.post<ApiResponse<LoginResponse>>("/auth/login", payload)
    const message = responseMessage(data)
    return message !== undefined ? { ...data.data, message } : data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function register(payload: RegisterRequest): Promise<RegisterResponse> {
  try {
    const { data } = await http.post<ApiResponse<RegisterResponse>>("/auth/register", payload)
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function fetchCurrentUser(): Promise<CurrentUser> {
  try {
    const { data } = await http.get<CurrentUser>("/users/me")
    return data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function updateCurrentUser(payload: UpdateProfileRequest): Promise<CurrentUser> {
  try {
    const { data } = await http.patch<ApiResponse<CurrentUser>>("/users/me", payload)
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function logoutRequest(options?: { silent?: boolean }): Promise<void> {
  try {
    if (options?.silent) {
      await http.post("/auth/logout", undefined, { _silentToast: true } as SessionAwareRequestConfig)
      return
    }
    await http.post("/auth/logout")
  } catch (error) {
    throw toClientError(error)
  }
}

export async function getCart(): Promise<CartData> {
  try {
    const { data } = await http.get<ApiResponse<CartData>>("/cart")
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function addCartItem(payload: { productId: string; skuId: string; quantity: number }): Promise<CartData> {
  try {
    const { data } = await http.post<ApiResponse<CartData>>("/cart/items", payload)
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function updateCartItemQuantity(itemId: string, quantity: number): Promise<CartData> {
  try {
    const { data } = await http.patch<ApiResponse<CartData>>(`/cart/items/${itemId}`, { quantity })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function removeCartItem(itemId: string): Promise<CartData> {
  try {
    const { data } = await http.delete<ApiResponse<CartData>>(`/cart/items/${itemId}`)
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function clearCart(): Promise<CartData> {
  try {
    const { data } = await http.delete<ApiResponse<CartData>>("/cart")
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function getFavorites(): Promise<FavoriteData> {
  try {
    const { data } = await http.get<ApiResponse<FavoriteData>>("/favorites")
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function addFavoriteItem(productId: string): Promise<FavoriteData> {
  try {
    const { data } = await http.post<ApiResponse<FavoriteData>>("/favorites/items", { productId })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function removeFavoriteItem(productId: string): Promise<FavoriteData> {
  try {
    const { data } = await http.delete<ApiResponse<FavoriteData>>(
      `/favorites/items/${encodeURIComponent(productId)}`
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function clearFavorites(): Promise<FavoriteData> {
  try {
    const { data } = await http.delete<ApiResponse<FavoriteData>>("/favorites")
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function softDeleteProduct(id: string, deleted: boolean): Promise<{ id: string; deleted: boolean }> {
  try {
    const { data } = await http.post<ApiResponse<{ id: string; deleted: boolean }>>(`/admin/products/${id}/delete`, { deleted })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function listShippingAddresses(signal?: AbortSignal): Promise<ShippingAddress[]> {
  try {
    const { data } = await http.get<ApiResponse<ShippingAddress[]>>("/users/me/addresses", { signal })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function createShippingAddress(payload: CreateShippingAddressPayload): Promise<ShippingAddress> {
  try {
    const trimmedLabel = payload.label?.trim() ?? ""
    const body = {
      recipientName: payload.recipientName.trim(),
      phone: payload.phone.trim(),
      provinceCode: payload.provinceCode,
      wardCode: payload.wardCode,
      addressLine: payload.addressLine.trim(),
      ...(trimmedLabel ? { label: trimmedLabel } : {}),
      ...(payload.isDefault !== undefined ? { isDefault: payload.isDefault } : {}),
    }
    const { data } = await http.post<ApiResponse<ShippingAddress>>("/users/me/addresses", body)
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function createOrder(
  payload: CreateOrderPayload,
  idempotencyKey: string
): Promise<CreateOrderResult> {
  try {
    const { data } = await http.post<ApiResponse<CreateOrderResult>>("/orders", payload, {
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
    })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function listOrders(
  params?: { page?: number; pageSize?: number; status?: string; q?: string },
  signal?: AbortSignal
): Promise<OrderListResult> {
  try {
    const query: Record<string, string | number> = {}
    if (params?.page !== undefined) query.page = params.page
    if (params?.pageSize !== undefined) query.pageSize = params.pageSize
    if (params?.status) query.status = params.status
    const trimmedSearch = params?.q?.trim()
    if (trimmedSearch) query.q = trimmedSearch
    const { data } = await http.get<ApiResponse<OrderListResult>>("/orders", {
      params: query,
      signal,
    })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function getOrder(orderId: string, signal?: AbortSignal): Promise<OrderDetail> {
  try {
    const { data } = await http.get<ApiResponse<OrderDetail>>(
      `/orders/${encodeURIComponent(orderId)}`,
      { signal }
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function cancelOrder(orderId: string, reason?: string): Promise<OrderDetail> {
  try {
    const body = reason && reason.trim() ? { reason: reason.trim() } : undefined
    const { data } = await http.post<ApiResponse<OrderDetail>>(
      `/orders/${encodeURIComponent(orderId)}/cancel`,
      body
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function listProductReviews(
  productId: string,
  params?: {
    rating?: number
    hasImages?: boolean
    sort?: "newest" | "highest" | "lowest"
    page?: number
    pageSize?: number
  },
  signal?: AbortSignal
): Promise<ProductReviewsPage> {
  try {
    const query: Record<string, string | number | boolean> = {}
    if (params?.rating) query.rating = params.rating
    if (params?.hasImages) query.hasImages = true
    if (params?.sort) query.sort = params.sort
    if (params?.page !== undefined) query.page = params.page
    if (params?.pageSize !== undefined) query.pageSize = params.pageSize
    const { data } = await http.get<ApiResponse<ProductReviewsPage>>(
      `/storefront/products/${encodeURIComponent(productId)}/reviews`,
      { params: query, signal }
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function getReviewEligibility(
  productId: string,
  signal?: AbortSignal
): Promise<ReviewEligibility> {
  try {
    const { data } = await http.get<ApiResponse<ReviewEligibility>>("/reviews/eligibility", {
      params: { productId },
      signal,
    })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function createProductReview(
  payload: CreateReviewPayload
): Promise<ReviewMutationResult> {
  try {
    const { data } = await http.post<ApiResponse<ReviewMutationResult>>("/reviews", payload)
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function updateProductReview(
  reviewId: string,
  payload: UpdateReviewPayload
): Promise<ReviewMutationResult> {
  try {
    const { data } = await http.put<ApiResponse<ReviewMutationResult>>(
      `/reviews/${encodeURIComponent(reviewId)}`,
      payload
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function deleteProductReview(reviewId: string): Promise<DeleteReviewResult> {
  try {
    const { data } = await http.delete<ApiResponse<DeleteReviewResult>>(
      `/reviews/${encodeURIComponent(reviewId)}`
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function presignReviewMedia(file: {
  filename: string
  contentType: string
  sizeBytes: number
}): Promise<ReviewMediaPresignResult> {
  try {
    const { data } = await http.post<ApiResponse<ReviewMediaPresignResult>>(
      "/reviews/media/presign",
      file,
      { _silentToast: true } as SessionAwareRequestConfig
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function uploadReviewMediaFile(file: File): Promise<string> {
  const presigned = await presignReviewMedia({
    filename: file.name,
    contentType: file.type,
    sizeBytes: file.size,
  })
  const resp = await fetch(presigned.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  })
  if (!resp.ok) {
    throw new Error(`Không thể tải ảnh lên (HTTP ${resp.status}).`)
  }
  return presigned.publicUrl
}

// --- Customer Notifications ---

export async function listNotifications(
  params: { page?: number; pageSize?: number; unreadOnly?: boolean; after?: string } = {},
  signal?: AbortSignal
): Promise<NotificationPage> {
  try {
    const { data } = await http.get<ApiResponse<NotificationPage>>("/notifications", {
      params,
      signal,
    })
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function getNotificationUnreadCount(
  signal?: AbortSignal
): Promise<NotificationUnreadCountResult> {
  try {
    const { data } = await http.get<ApiResponse<NotificationUnreadCountResult>>(
      "/notifications/unread-count",
      { signal }
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function markNotificationRead(id: string): Promise<MarkNotificationReadResult> {
  try {
    const { data } = await http.patch<ApiResponse<MarkNotificationReadResult>>(
      `/notifications/${encodeURIComponent(id)}/read`,
      undefined,
      { _silentToast: true } as SessionAwareRequestConfig
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function markAllNotificationsRead(): Promise<MarkAllNotificationsReadResult> {
  try {
    const { data } = await http.post<ApiResponse<MarkAllNotificationsReadResult>>(
      "/notifications/read-all"
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export async function createNotificationWSTicket(): Promise<NotificationWSTicketResult> {
  try {
    const { data } = await http.post<ApiResponse<NotificationWSTicketResult>>(
      "/notifications/ws-ticket",
      undefined,
      { _silentToast: true } as SessionAwareRequestConfig
    )
    return data.data
  } catch (error) {
    throw toClientError(error)
  }
}

export function buildNotificationWSUrl(wsPath: string, ticket: string): string {
  const path = wsPath.startsWith("/") ? wsPath : `/${wsPath}`
  const query = `?ticket=${encodeURIComponent(ticket)}`
  if (BASE_URL.startsWith("http://") || BASE_URL.startsWith("https://")) {
    const url = new URL(BASE_URL)
    const wsProtocol = url.protocol === "https:" ? "wss:" : "ws:"
    return `${wsProtocol}//${url.host}${path}${query}`
  }
  const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:"
  return `${wsProtocol}//${window.location.host}${path}${query}`
}
