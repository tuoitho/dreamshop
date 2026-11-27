package email

import (
	"context"
	"strings"
	"testing"

	"ecommerce.local/notification-service/internal/domain"
)

func TestBuildMIMEMessageContainsBothPartsAndUTF8Subject(t *testing.T) {
	raw := string(BuildMIMEMessage(
		"DreamShop <no-reply@dreamshop.local>",
		"customer@example.com",
		"[DreamShop] Giao thành công #ORD-1",
		"Đơn hàng đã giao",
		"<p>Đơn hàng đã giao</p>",
	))

	if !strings.Contains(raw, "Content-Type: multipart/alternative;") {
		t.Fatalf("missing multipart header: %s", raw)
	}
	if !strings.Contains(raw, "Subject: =?utf-8?b?") {
		t.Fatalf("expected RFC 2047 UTF-8 encoded subject, got: %s", raw)
	}
	if !strings.Contains(raw, "Content-Type: text/plain;") || !strings.Contains(raw, "Content-Type: text/html;") {
		t.Fatalf("expected both text/plain and text/html parts")
	}
}

func TestSMTPSenderNoOpsWhenHostEmpty(t *testing.T) {
	sender := NewSMTPSender(SMTPConfig{Host: ""})
	if err := sender.Send(context.Background(), &domain.EmailMessage{
		To:      "customer@example.com",
		Subject: "Test",
	}); err != nil {
		t.Fatalf("expected nil when SMTP_HOST disabled, got %v", err)
	}
}
