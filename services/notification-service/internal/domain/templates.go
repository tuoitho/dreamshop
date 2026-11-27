package domain

import (
	"fmt"
	"html"
	"strings"
)

// RenderForEvent maps a domain event routing key / event type into customer
// notifications, admin operational alerts, and email builders.
func RenderForEvent(routingKey, eventType, eventID string, data OrderEventData, storefrontBaseURL, adminBaseURL string) RenderedNotifications {
	code := strings.TrimSpace(data.OrderCode)
	if code == "" {
		code = shortOrderID(data.OrderID)
	}
	customerAction := ""
	if data.OrderID != "" {
		customerAction = "/don-hang/" + data.OrderID
	}
	adminAction := "/orders"
	if data.OrderID != "" {
		adminAction = "/orders?orderId=" + data.OrderID
	}
	storefrontLink := strings.TrimRight(storefrontBaseURL, "/") + customerAction
	adminLink := strings.TrimRight(adminBaseURL, "/") + adminAction

	key := normalizeEventKey(routingKey, eventType)
	var out RenderedNotifications

	switch key {
	case "order.placed":
		title := fmt.Sprintf("Đặt hàng thành công #%s", code)
		body := fmt.Sprintf("Đơn hàng %s đã được tiếp nhận và đang chờ xác nhận.", code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderPlaced", SeverityInfo, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderPlaced", data.OrderID,
			fmt.Sprintf("[DreamShop] Xác nhận đặt hàng #%s", code),
			title, body, "Xem chi tiết đơn hàng", storefrontLink)

	case "order.confirmed":
		title := fmt.Sprintf("Đơn hàng #%s đã được xác nhận", code)
		body := fmt.Sprintf("Đơn hàng %s đã được xác nhận và sẽ sớm được chuẩn bị giao tới bạn.", code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderConfirmed", SeveritySuccess, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderConfirmed", data.OrderID,
			fmt.Sprintf("[DreamShop] Đơn hàng #%s đã được xác nhận", code),
			title, body, "Theo dõi đơn hàng", storefrontLink)

	case "order.preparing":
		title := fmt.Sprintf("Đơn hàng #%s đang được chuẩn bị", code)
		body := fmt.Sprintf("DreamShop đang đóng gói sản phẩm cho đơn hàng %s.", code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderPreparing", SeverityInfo, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderPreparing", data.OrderID,
			fmt.Sprintf("[DreamShop] Đơn hàng #%s đang được đóng gói", code),
			title, body, "Xem tiến độ đơn hàng", storefrontLink)

	case "order.shipping":
		title := fmt.Sprintf("Đơn hàng #%s đang được giao", code)
		extra := ""
		if strings.TrimSpace(data.ShippingCarrier) != "" || strings.TrimSpace(data.TrackingNumber) != "" {
			extra = fmt.Sprintf(" (%s%s)",
				strings.TrimSpace(data.ShippingCarrier),
				formatTracking(data.TrackingNumber))
		}
		body := fmt.Sprintf("Đơn hàng %s đã được bàn giao cho đơn vị vận chuyển%s.", code, extra)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderShipping", SeverityInfo, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderShipping", data.OrderID,
			fmt.Sprintf("[DreamShop] Đơn hàng #%s đang giao đến bạn", code),
			title, body, "Theo dõi vận đơn", storefrontLink)

	case "order.delivered":
		title := fmt.Sprintf("Giao thành công #%s — Đánh giá ngay!", code)
		body := fmt.Sprintf("Đơn hàng %s đã giao thành công. Hãy chia sẻ trải nghiệm của bạn bằng cách đánh giá sản phẩm nhé!", code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderDelivered", SeveritySuccess, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderDelivered", data.OrderID,
			fmt.Sprintf("[DreamShop] Đơn hàng #%s đã giao thành công — Mời bạn đánh giá", code),
			title, body, "Xem đơn & đánh giá sản phẩm", storefrontLink)

	case "order.delivery_failed":
		reason := humanizeReason(data.Reason, "Không thể liên hệ người nhận")
		title := fmt.Sprintf("Giao hàng không thành công #%s", code)
		body := fmt.Sprintf("Đơn hàng %s giao không thành công. Lý do: %s. Cửa hàng sẽ liên hệ hỗ trợ giao lại.", code, reason)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderDeliveryFailed", SeverityWarning, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderDeliveryFailed", data.OrderID,
			fmt.Sprintf("[DreamShop] Giao hàng thất bại #%s", code),
			title, body, "Xem chi tiết đơn hàng", storefrontLink)

		adminTitle := fmt.Sprintf("Giao hàng thất bại #%s", code)
		adminBody := fmt.Sprintf("Đơn hàng %s giao không thành công. Lý do: %s. Vui lòng kiểm tra và điều phối giao lại.", code, reason)
		out.Admin = buildAdminNotif(eventID, "OrderDeliveryFailed", SeverityWarning, adminTitle, adminBody, adminAction, data.OrderID)
		out.AdminEmail = adminEmailBuilder(eventID, "OrderDeliveryFailed", data.OrderID,
			fmt.Sprintf("[DreamShop Admin] Cảnh báo giao hàng thất bại #%s", code),
			adminTitle, adminBody, "Mở trang quản lý đơn hàng", adminLink)

	case "order.cancelled":
		reason := humanizeReason(data.Reason, "Đơn hàng đã bị hủy")
		title := fmt.Sprintf("Đơn hàng #%s đã bị hủy", code)
		body := fmt.Sprintf("Đơn hàng %s đã bị hủy. Lý do: %s.", code, reason)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "OrderCancelled", SeverityWarning, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "OrderCancelled", data.OrderID,
			fmt.Sprintf("[DreamShop] Thông báo hủy đơn hàng #%s", code),
			title, body, "Xem chi tiết đơn hàng", storefrontLink)

		if isOperationalCancelReason(data.Reason) {
			adminTitle := fmt.Sprintf("Đơn hàng #%s hủy tự động do lỗi", code)
			adminBody := fmt.Sprintf("Hệ thống đã tự động hủy đơn %s với lý do: %s.", code, reason)
			out.Admin = buildAdminNotif(eventID, "OrderCancelled", SeverityWarning, adminTitle, adminBody, adminAction, data.OrderID)
		}

	case "payment.succeeded":
		title := fmt.Sprintf("Thanh toán MoMo thành công #%s", code)
		amountPart := formatVND(data.AmountMinor)
		body := fmt.Sprintf("Khoản thanh toán%s cho đơn hàng %s đã được xác nhận thành công.", amountPart, code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "PaymentSucceeded", SeveritySuccess, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "PaymentSucceeded", data.OrderID,
			fmt.Sprintf("[DreamShop] Thanh toán thành công #%s", code),
			title, body, "Xem chi tiết đơn hàng", storefrontLink)

	case "payment.failed":
		reason := humanizeReason(data.Message, "Giao dịch không thành công")
		title := fmt.Sprintf("Thanh toán MoMo thất bại #%s", code)
		body := fmt.Sprintf("Thanh toán cho đơn hàng %s không thành công (%s).", code, reason)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "PaymentFailed", SeverityWarning, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "PaymentFailed", data.OrderID,
			fmt.Sprintf("[DreamShop] Thanh toán thất bại #%s", code),
			title, body, "Kiểm tra đơn hàng", storefrontLink)

		adminTitle := fmt.Sprintf("Thanh toán MoMo thất bại #%s", code)
		adminBody := fmt.Sprintf("Giao dịch thanh toán MoMo cho đơn %s thất bại (%s).", code, reason)
		out.Admin = buildAdminNotif(eventID, "PaymentFailed", SeverityWarning, adminTitle, adminBody, adminAction, data.OrderID)

	case "payment.refunded":
		amountPart := formatVND(data.AmountMinor)
		title := fmt.Sprintf("Hoàn tiền MoMo thành công #%s", code)
		body := fmt.Sprintf("Khoản hoàn tiền%s cho đơn hàng %s đã được xử lý thành công về ví MoMo của bạn.", amountPart, code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "PaymentRefunded", SeveritySuccess, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "PaymentRefunded", data.OrderID,
			fmt.Sprintf("[DreamShop] Hoàn tiền thành công #%s", code),
			title, body, "Xem chi tiết đơn hàng", storefrontLink)

	case "payment.refund_failed":
		reason := humanizeReason(data.Message, "Cổng thanh toán tạm thời từ chối hoàn tiền")
		title := fmt.Sprintf("Hoàn tiền #%s đang được xử lý bổ sung", code)
		body := fmt.Sprintf("Hệ thống gặp sự cố khi hoàn tiền tự động cho đơn hàng %s. Đội ngũ vận hành đã được thông báo để hỗ trợ hoàn tiền thủ công.", code)
		out.Customer = buildCustomerNotif(data.UserID, eventID, "PaymentRefundFailed", SeverityWarning, title, body, customerAction, data.OrderID)
		out.CustomerEmail = emailBuilder(eventID, "PaymentRefundFailed", data.OrderID,
			fmt.Sprintf("[DreamShop] Cập nhật hoàn tiền đơn hàng #%s", code),
			title, body, "Xem chi tiết đơn hàng", storefrontLink)

		adminTitle := fmt.Sprintf("CẦN XỬ LÝ: Hoàn tiền MoMo thất bại #%s", code)
		adminBody := fmt.Sprintf("Hoàn tiền tự động cho đơn %s thất bại (%s). Vui lòng thực hiện hoàn tiền thủ công trên Admin Console.", code, reason)
		out.Admin = buildAdminNotif(eventID, "PaymentRefundFailed", SeverityCritical, adminTitle, adminBody, adminAction, data.OrderID)
		out.AdminEmail = adminEmailBuilder(eventID, "PaymentRefundFailed", data.OrderID,
			fmt.Sprintf("[DreamShop Admin][CRITICAL] Hoàn tiền MoMo thất bại #%s", code),
			adminTitle, adminBody, "Xử lý hoàn tiền ngay", adminLink)
	}

	return out
}

func buildCustomerNotif(userID, eventID, eventType, severity, title, body, actionURL, orderID string) *Notification {
	if strings.TrimSpace(userID) == "" {
		return nil
	}
	return &Notification{
		Audience:      AudienceCustomer,
		UserID:        strings.TrimSpace(userID),
		EventID:       eventID,
		EventType:     eventType,
		Severity:      severity,
		Title:         title,
		Body:          body,
		ActionURL:     actionURL,
		ReferenceType: "ORDER",
		ReferenceID:   orderID,
	}
}

func buildAdminNotif(eventID, eventType, severity, title, body, actionURL, orderID string) *Notification {
	return &Notification{
		Audience:      AudienceAdmin,
		UserID:        "",
		EventID:       eventID,
		EventType:     eventType,
		Severity:      severity,
		Title:         title,
		Body:          body,
		ActionURL:     actionURL,
		ReferenceType: "ORDER",
		ReferenceID:   orderID,
	}
}

func emailBuilder(eventID, eventType, orderID, subject, heading, body, ctaLabel, ctaURL string) func(string, string) *EmailMessage {
	return func(toEmail, fullName string) *EmailMessage {
		to := strings.TrimSpace(toEmail)
		if to == "" {
			return nil
		}
		greeting := "Xin chào Quý khách,"
		if name := strings.TrimSpace(fullName); name != "" {
			greeting = fmt.Sprintf("Xin chào %s,", name)
		}
		text := fmt.Sprintf("%s\n\n%s\n\n%s: %s\n\nTrân trọng,\nDreamShop", greeting, body, ctaLabel, ctaURL)
		htmlBody := fmt.Sprintf(`<!doctype html>
<html lang="vi">
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
    <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#be123c;text-transform:uppercase;">DreamShop</div>
    <h2 style="margin:8px 0 12px;font-size:18px;color:#0f172a;">%s</h2>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;">%s</p>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">%s</p>
    <a href="%s" style="display:inline-block;background:#be123c;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">%s</a>
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 12px;" />
    <p style="margin:0;font-size:12px;color:#64748b;">Email được gửi tự động từ hệ thống DreamShop.</p>
  </div>
</body>
</html>`,
			html.EscapeString(heading),
			html.EscapeString(greeting),
			html.EscapeString(body),
			html.EscapeString(ctaURL),
			html.EscapeString(ctaLabel),
		)
		return &EmailMessage{
			To:        to,
			Subject:   subject,
			TextBody:  text,
			HTMLBody:  htmlBody,
			EventID:   eventID,
			EventType: eventType,
			OrderID:   orderID,
		}
	}
}

func adminEmailBuilder(eventID, eventType, orderID, subject, heading, body, ctaLabel, ctaURL string) func(string) *EmailMessage {
	fn := emailBuilder(eventID, eventType, orderID, subject, heading, body, ctaLabel, ctaURL)
	return func(adminEmail string) *EmailMessage {
		return fn(adminEmail, "Admin Operations")
	}
}

func normalizeEventKey(routingKey, eventType string) string {
	switch strings.ToLower(strings.TrimSpace(routingKey)) {
	case "order.placed",
		"order.confirmed",
		"order.preparing",
		"order.shipping",
		"order.delivered",
		"order.delivery_failed",
		"order.cancelled",
		"payment.succeeded",
		"payment.failed",
		"payment.refunded",
		"payment.refund_failed":
		return strings.ToLower(strings.TrimSpace(routingKey))
	}
	switch strings.TrimSpace(eventType) {
	case "OrderPlaced":
		return "order.placed"
	case "OrderConfirmed":
		return "order.confirmed"
	case "OrderPreparing":
		return "order.preparing"
	case "OrderShipping":
		return "order.shipping"
	case "OrderDelivered":
		return "order.delivered"
	case "OrderDeliveryFailed":
		return "order.delivery_failed"
	case "OrderCancelled":
		return "order.cancelled"
	case "PaymentSucceeded":
		return "payment.succeeded"
	case "PaymentFailed":
		return "payment.failed"
	case "PaymentRefunded":
		return "payment.refunded"
	case "PaymentRefundFailed":
		return "payment.refund_failed"
	default:
		return ""
	}
}

func isOperationalCancelReason(reason string) bool {
	switch strings.ToUpper(strings.TrimSpace(reason)) {
	case "PENDING_STOCK_TIMEOUT", "PAYMENT_FAILED", "PAYMENT_EXPIRED":
		return true
	default:
		return false
	}
}

func humanizeReason(raw, fallback string) string {
	clean := strings.TrimSpace(raw)
	switch strings.ToUpper(clean) {
	case "":
		return fallback
	case "USER_CANCELLED":
		return "Khách hàng yêu cầu hủy đơn"
	case "PAYMENT_FAILED":
		return "Thanh toán MoMo không thành công"
	case "PAYMENT_EXPIRED":
		return "Hết thời hạn thanh toán MoMo"
	case "PENDING_STOCK_TIMEOUT":
		return "Hết thời gian chờ giữ tồn kho"
	default:
		return clean
	}
}

func formatTracking(tracking string) string {
	clean := strings.TrimSpace(tracking)
	if clean == "" {
		return ""
	}
	return " - Mã vận đơn: " + clean
}

func formatVND(amountMinor int64) string {
	if amountMinor <= 0 {
		return ""
	}
	s := fmt.Sprintf("%d", amountMinor)
	var b strings.Builder
	rem := len(s) % 3
	if rem > 0 {
		b.WriteString(s[:rem])
	}
	for i := rem; i < len(s); i += 3 {
		if b.Len() > 0 {
			b.WriteByte('.')
		}
		b.WriteString(s[i : i+3])
	}
	return " " + b.String() + "₫"
}

func shortOrderID(orderID string) string {
	clean := strings.TrimSpace(orderID)
	if len(clean) > 8 {
		return strings.ToUpper(clean[:8])
	}
	return clean
}
