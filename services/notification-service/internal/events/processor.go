package events

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"ecommerce.local/notification-service/internal/domain"
	"ecommerce.local/notification-service/internal/email"
	"ecommerce.local/notification-service/internal/identity"
	"ecommerce.local/notification-service/internal/store"
	"google.golang.org/grpc/metadata"
)

type NotificationRepository interface {
	RecordEventNotifications(
		ctx context.Context,
		eventID, eventType string,
		customer, admin *domain.Notification,
	) (*store.RecordEventOutcome, error)
	RecordEmailDelivery(ctx context.Context, eventID, recipientEmail, subject, status, lastError string) error
}

type RealtimePublisher interface {
	Publish(ctx context.Context, notif *domain.Notification)
}

type Processor struct {
	repo              NotificationRepository
	identityClient    identity.Client
	emailSender       email.Sender
	publisher         RealtimePublisher
	storefrontBaseURL string
	adminBaseURL      string
	adminAlertEmail   string
}

func NewProcessor(
	repo NotificationRepository,
	identityClient identity.Client,
	emailSender email.Sender,
	publisher RealtimePublisher,
	storefrontBaseURL, adminBaseURL, adminAlertEmail string,
) *Processor {
	return &Processor{
		repo:              repo,
		identityClient:    identityClient,
		emailSender:       emailSender,
		publisher:         publisher,
		storefrontBaseURL: storefrontBaseURL,
		adminBaseURL:      adminBaseURL,
		adminAlertEmail:   strings.TrimSpace(adminAlertEmail),
	}
}

type rawEnvelope struct {
	EventID       string          `json:"eventId"`
	EventType     string          `json:"eventType"`
	EventVersion  int             `json:"eventVersion"`
	OccurredAt    string          `json:"occurredAt"`
	AggregateID   string          `json:"aggregateId"`
	CorrelationID string          `json:"correlationId"`
	Data          json.RawMessage `json:"data"`
}

type rawEventData struct {
	OrderID          string `json:"orderId"`
	OrderCode        string `json:"orderCode"`
	UserID           string `json:"userId"`
	RecipientName    string `json:"recipientName"`
	Status           string `json:"status"`
	PaymentMethod    string `json:"paymentMethod"`
	PaymentStatus    string `json:"paymentStatus"`
	TotalAmountMinor int64  `json:"totalAmountMinor"`
	Currency         string `json:"currency"`
	ShippingCarrier  string `json:"shippingCarrier"`
	TrackingNumber   string `json:"trackingNumber"`
	Reason           string `json:"reason"`
	ActorType        string `json:"actorType"`
	MomoTransID      string `json:"momoTransId"`
	RefundTransID    string `json:"refundTransId"`
	AmountMinor      int64  `json:"amountMinor"`
	Message          string `json:"message"`
}

// Process decodes a domain event envelope, persists notifications idempotently,
// pushes live updates to online WebSocket listeners, and dispatches emails.
func (p *Processor) Process(ctx context.Context, routingKey string, body []byte) error {
	var env rawEnvelope
	if err := json.Unmarshal(body, &env); err != nil {
		return fmt.Errorf("%w: decode envelope: %v", ErrPermanentMessage, err)
	}
	eventID := strings.TrimSpace(env.EventID)
	if eventID == "" {
		return fmt.Errorf("%w: missing eventId", ErrPermanentMessage)
	}

	var raw rawEventData
	if len(env.Data) > 0 {
		if err := json.Unmarshal(env.Data, &raw); err != nil {
			return fmt.Errorf("%w: decode event data: %v", ErrPermanentMessage, err)
		}
	}
	if strings.TrimSpace(raw.OrderID) == "" {
		raw.OrderID = strings.TrimSpace(env.AggregateID)
	}

	data := domain.OrderEventData{
		OrderID:          strings.TrimSpace(raw.OrderID),
		OrderCode:        strings.TrimSpace(raw.OrderCode),
		UserID:           strings.TrimSpace(raw.UserID),
		RecipientName:    strings.TrimSpace(raw.RecipientName),
		Status:           strings.TrimSpace(raw.Status),
		PaymentMethod:    strings.TrimSpace(raw.PaymentMethod),
		PaymentStatus:    strings.TrimSpace(raw.PaymentStatus),
		TotalAmountMinor: raw.TotalAmountMinor,
		Currency:         strings.TrimSpace(raw.Currency),
		ShippingCarrier:  strings.TrimSpace(raw.ShippingCarrier),
		TrackingNumber:   strings.TrimSpace(raw.TrackingNumber),
		Reason:           strings.TrimSpace(raw.Reason),
		ActorType:        strings.TrimSpace(raw.ActorType),
		MomoTransID:      strings.TrimSpace(raw.MomoTransID),
		RefundTransID:    strings.TrimSpace(raw.RefundTransID),
		AmountMinor:      raw.AmountMinor,
		Message:          strings.TrimSpace(raw.Message),
		OccurredAt:       parseTime(env.OccurredAt),
	}

	rendered := domain.RenderForEvent(routingKey, env.EventType, eventID, data, p.storefrontBaseURL, p.adminBaseURL)
	if rendered.Customer == nil && rendered.Admin == nil {
		return nil
	}

	eventType := strings.TrimSpace(env.EventType)
	if eventType == "" {
		eventType = routingKey
	}

	outcome, err := p.repo.RecordEventNotifications(ctx, eventID, eventType, rendered.Customer, rendered.Admin)
	if err != nil {
		return err
	}
	if outcome.Duplicate {
		return nil
	}

	if p.publisher != nil {
		if outcome.CustomerNotification != nil {
			p.publisher.Publish(ctx, outcome.CustomerNotification)
		}
		if outcome.AdminNotification != nil {
			p.publisher.Publish(ctx, outcome.AdminNotification)
		}
	}

	corrID := strings.TrimSpace(env.CorrelationID)
	if corrID != "" {
		ctx = metadata.AppendToOutgoingContext(ctx, "x-trace-id", corrID)
	}

	// Best-effort email dispatch: failures are logged and recorded in email_deliveries
	// without rolling back already committed in-app notifications.
	if rendered.CustomerEmail != nil && data.UserID != "" && p.emailSender != nil {
		p.dispatchCustomerEmail(ctx, eventID, corrID, data.UserID, data.RecipientName, rendered.CustomerEmail)
	}
	if rendered.AdminEmail != nil && p.adminAlertEmail != "" && p.emailSender != nil {
		p.dispatchSingleEmail(ctx, eventID, corrID, rendered.AdminEmail(p.adminAlertEmail))
	}

	return nil
}

func (p *Processor) dispatchCustomerEmail(
	ctx context.Context,
	eventID, corrID, userID, fallbackName string,
	build func(email, fullName string) *domain.EmailMessage,
) {
	if p.identityClient == nil {
		return
	}
	profile, err := p.identityClient.GetUser(ctx, userID)
	if err != nil {
		slog.WarnContext(ctx, "failed to resolve customer email from identity-service",
			"event_id", eventID, "correlation_id", corrID, "user_id", userID, "error", err)
		_ = p.repo.RecordEmailDelivery(ctx, eventID, "", "", "FAILED", truncateErr(err))
		return
	}
	if profile == nil || strings.TrimSpace(profile.Email) == "" {
		_ = p.repo.RecordEmailDelivery(ctx, eventID, "", "", "SKIPPED", "user email not found")
		return
	}
	name := strings.TrimSpace(profile.FullName)
	if name == "" {
		name = fallbackName
	}
	p.dispatchSingleEmail(ctx, eventID, corrID, build(profile.Email, name))
}

func (p *Processor) dispatchSingleEmail(ctx context.Context, eventID, corrID string, msg *domain.EmailMessage) {
	if msg == nil {
		return
	}
	if err := p.emailSender.Send(ctx, msg); err != nil {
		slog.WarnContext(ctx, "failed to send notification email",
			"event_id", eventID, "correlation_id", corrID, "to", msg.To, "subject", msg.Subject, "error", err)
		_ = p.repo.RecordEmailDelivery(ctx, eventID, msg.To, msg.Subject, "FAILED", truncateErr(err))
		return
	}
	_ = p.repo.RecordEmailDelivery(ctx, eventID, msg.To, msg.Subject, "SENT", "")
}

func truncateErr(err error) string {
	if err == nil {
		return ""
	}
	msg := err.Error()
	if len(msg) > 500 {
		return msg[:500]
	}
	return msg
}

func parseTime(raw string) time.Time {
	clean := strings.TrimSpace(raw)
	if clean == "" {
		return time.Now().UTC()
	}
	if t, err := time.Parse(time.RFC3339Nano, clean); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse(time.RFC3339, clean); err == nil {
		return t.UTC()
	}
	return time.Now().UTC()
}

// ErrPermanentMessage marks unparseable or invalid event payloads that must go
// directly to the dead-letter queue.
var ErrPermanentMessage = errors.New("permanent notification event payload error")
