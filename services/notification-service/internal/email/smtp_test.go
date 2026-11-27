package email

import (
	"bufio"
	"context"
	"net"
	"strconv"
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

func TestSMTPSenderDispatchesToLocalMailpitStyleServer(t *testing.T) {
	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer func() { _ = lis.Close() }()

	receivedCh := make(chan string, 1)
	go func() {
		conn, err := lis.Accept()
		if err != nil {
			return
		}
		defer func() { _ = conn.Close() }()
		_, _ = conn.Write([]byte("220 mailpit.local ESMTP\r\n"))
		reader := bufio.NewReader(conn)
		var dataBuf strings.Builder
		inData := false
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				return
			}
			if inData {
				if line == ".\r\n" {
					inData = false
					_, _ = conn.Write([]byte("250 OK queued\r\n"))
					receivedCh <- dataBuf.String()
					continue
				}
				dataBuf.WriteString(line)
				continue
			}
			upper := strings.ToUpper(strings.TrimSpace(line))
			switch {
			case strings.HasPrefix(upper, "EHLO"), strings.HasPrefix(upper, "HELO"):
				_, _ = conn.Write([]byte("250-mailpit.local\r\n250 PIPELINING\r\n"))
			case strings.HasPrefix(upper, "MAIL FROM"):
				_, _ = conn.Write([]byte("250 OK\r\n"))
			case strings.HasPrefix(upper, "RCPT TO"):
				_, _ = conn.Write([]byte("250 OK\r\n"))
			case upper == "DATA":
				inData = true
				_, _ = conn.Write([]byte("354 End data with <CR><LF>.<CR><LF>\r\n"))
			case upper == "QUIT":
				_, _ = conn.Write([]byte("221 Bye\r\n"))
				return
			default:
				_, _ = conn.Write([]byte("250 OK\r\n"))
			}
		}
	}()

	host, portStr, _ := net.SplitHostPort(lis.Addr().String())
	port, _ := strconv.Atoi(portStr)
	sender := NewSMTPSender(SMTPConfig{Host: host, Port: port, From: "DreamShop <no-reply@dreamshop.local>"})

	if err := sender.Send(context.Background(), &domain.EmailMessage{
		To:       "customer@example.com",
		Subject:  "[DreamShop] Giao thành công",
		TextBody: "Xin chào",
		HTMLBody: "<p>Xin chào</p>",
	}); err != nil {
		t.Fatalf("Send: %v", err)
	}

	raw := <-receivedCh
	if !strings.Contains(raw, "To: customer@example.com") {
		t.Fatalf("unexpected raw SMTP data: %s", raw)
	}
}
