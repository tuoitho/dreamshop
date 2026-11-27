package domain

import (
	"crypto/rand"
	"errors"
	"fmt"
	"time"
)

const (
	AudienceCustomer = "CUSTOMER"
	AudienceAdmin    = "ADMIN"

	SeverityInfo     = "INFO"
	SeveritySuccess  = "SUCCESS"
	SeverityWarning  = "WARNING"
	SeverityCritical = "CRITICAL"

	AdminNotificationViewPermission = "notification.admin.view"
)

var (
	ErrNotificationNotFound = errors.New("notification not found")
	ErrPermissionDenied     = errors.New("notification permission denied")
	ErrAuthUnavailable      = errors.New("authorization service unavailable")
	ErrInvalidTicket        = errors.New("invalid or expired websocket ticket")
	ErrValidation           = errors.New("validation error")
)

type ValidationError struct {
	Field   string
	Message string
}

func (e *ValidationError) Error() string {
	return fmt.Sprintf("%s: %s", e.Field, e.Message)
}

func (e *ValidationError) Unwrap() error {
	return ErrValidation
}

type Notification struct {
	ID            string     `json:"id"`
	Audience      string     `json:"audience"`
	UserID        string     `json:"userId,omitempty"`
	EventID       string     `json:"eventId,omitempty"`
	EventType     string     `json:"eventType"`
	Severity      string     `json:"severity"`
	Title         string     `json:"title"`
	Body          string     `json:"body"`
	ActionURL     string     `json:"actionUrl"`
	ReferenceType string     `json:"referenceType"`
	ReferenceID   string     `json:"referenceId"`
	Read          bool       `json:"read"`
	ReadAt        *time.Time `json:"readAt,omitempty"`
	CreatedAt     time.Time  `json:"createdAt"`
}

type EmailMessage struct {
	To        string
	Subject   string
	TextBody  string
	HTMLBody  string
	EventID   string
	EventType string
	OrderID   string
}

type ListFilter struct {
	UserID         string
	Page           int32
	PageSize       int32
	UnreadOnly     bool
	Severity       string
	AfterCreatedAt *time.Time
}

func (f ListFilter) Normalize() ListFilter {
	if f.Page < 1 {
		f.Page = 1
	}
	if f.PageSize < 1 {
		f.PageSize = 20
	}
	if f.PageSize > 100 {
		f.PageSize = 100
	}
	return f
}

type ListResult struct {
	Items       []*Notification
	Page        int32
	PageSize    int32
	TotalItems  int64
	TotalPages  int32
	UnreadCount int64
}

type OrderEventData struct {
	OrderID          string
	OrderCode        string
	UserID           string
	RecipientName    string
	Status           string
	PaymentMethod    string
	PaymentStatus    string
	TotalAmountMinor int64
	Currency         string
	ShippingCarrier  string
	TrackingNumber   string
	Reason           string
	ActorType        string
	MomoTransID      string
	RefundTransID    string
	AmountMinor      int64
	Message          string
	OccurredAt       time.Time
}

type RenderedNotifications struct {
	Customer *Notification
	Admin    *Notification
	// CustomerEmailTemplate builds the email once recipient email/name is resolved.
	CustomerEmail func(email, fullName string) *EmailMessage
	// AdminEmailTemplate builds an operational alert email for critical/warning alerts.
	AdminEmail func(adminEmail string) *EmailMessage
}

func NewUUIDv4() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("generate uuid: %w", err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}
