package realtime

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"ecommerce.local/notification-service/internal/domain"
	"github.com/redis/go-redis/v9"
)

const (
	redisTicketPrefix = "notification:ws-ticket:"
	redisFanoutChan   = "notification:fanout"
)

type TicketPayload struct {
	UserID    string    `json:"userId"`
	Channel   string    `json:"channel"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type PushMessage struct {
	SourceInstance string               `json:"sourceInstance,omitempty"`
	Channel        string               `json:"channel"`
	UserID         string               `json:"userId,omitempty"`
	Notification   *domain.Notification `json:"notification"`
}

type Hub struct {
	instanceID string
	ticketTTL  time.Duration
	rdb        *redis.Client

	mu       sync.RWMutex
	tickets  map[string]TicketPayload
	custSubs map[string]map[chan *domain.Notification]struct{}
	admSubs  map[chan *domain.Notification]struct{}
}

func NewHub(ticketTTL time.Duration, rdb *redis.Client) *Hub {
	if ticketTTL <= 0 {
		ticketTTL = 30 * time.Second
	}
	instID, _ := randomHex(8)
	return &Hub{
		instanceID: instID,
		ticketTTL:  ticketTTL,
		rdb:        rdb,
		tickets:    make(map[string]TicketPayload),
		custSubs:   make(map[string]map[chan *domain.Notification]struct{}),
		admSubs:    make(map[chan *domain.Notification]struct{}),
	}
}

func (h *Hub) TicketTTLSeconds() int32 {
	return int32(h.ticketTTL.Seconds())
}

// IssueTicket creates a single-use short-lived WebSocket ticket stored in Redis
// when configured, falling back to an in-memory map otherwise.
func (h *Hub) IssueTicket(ctx context.Context, userID, channel string) (string, error) {
	ch := strings.ToUpper(strings.TrimSpace(channel))
	if ch != domain.AudienceCustomer && ch != domain.AudienceAdmin {
		return "", &domain.ValidationError{Field: "channel", Message: "must be CUSTOMER or ADMIN"}
	}
	uid := strings.TrimSpace(userID)
	if uid == "" {
		return "", &domain.ValidationError{Field: "user_id", Message: "is required"}
	}

	token, err := randomHex(24)
	if err != nil {
		return "", err
	}
	payload := TicketPayload{
		UserID:    uid,
		Channel:   ch,
		ExpiresAt: time.Now().UTC().Add(h.ticketTTL),
	}

	if h.rdb != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return "", fmt.Errorf("marshal ws ticket: %w", err)
		}
		if err := h.rdb.Set(ctx, redisTicketPrefix+token, raw, h.ticketTTL).Err(); err != nil {
			slog.WarnContext(ctx, "redis ws ticket store failed; falling back to memory", "error", err)
		} else {
			return token, nil
		}
	}

	h.mu.Lock()
	h.pruneExpiredTicketsLocked(time.Now().UTC())
	h.tickets[token] = payload
	h.mu.Unlock()
	return token, nil
}

// ConsumeTicket atomically validates and invalidates a one-time WebSocket ticket.
func (h *Hub) ConsumeTicket(ctx context.Context, token string) (*TicketPayload, error) {
	clean := strings.TrimSpace(token)
	if clean == "" {
		return nil, domain.ErrInvalidTicket
	}

	if h.rdb != nil {
		raw, err := h.rdb.GetDel(ctx, redisTicketPrefix+clean).Result()
		if err == nil {
			var payload TicketPayload
			if err := json.Unmarshal([]byte(raw), &payload); err != nil {
				return nil, domain.ErrInvalidTicket
			}
			if time.Now().UTC().After(payload.ExpiresAt) {
				return nil, domain.ErrInvalidTicket
			}
			return &payload, nil
		}
		if !errors.Is(err, redis.Nil) {
			slog.WarnContext(ctx, "redis ws ticket getdel failed; checking local memory", "error", err)
		}
	}

	h.mu.Lock()
	defer h.mu.Unlock()
	payload, ok := h.tickets[clean]
	if !ok {
		return nil, domain.ErrInvalidTicket
	}
	delete(h.tickets, clean)
	if time.Now().UTC().After(payload.ExpiresAt) {
		return nil, domain.ErrInvalidTicket
	}
	return &payload, nil
}

func (h *Hub) Subscribe(channel, userID string) (<-chan *domain.Notification, func()) {
	ch := make(chan *domain.Notification, 32)
	h.mu.Lock()
	if channel == domain.AudienceAdmin {
		h.admSubs[ch] = struct{}{}
	} else {
		subs := h.custSubs[userID]
		if subs == nil {
			subs = make(map[chan *domain.Notification]struct{})
			h.custSubs[userID] = subs
		}
		subs[ch] = struct{}{}
	}
	h.mu.Unlock()

	var once sync.Once
	cancel := func() {
		once.Do(func() {
			h.mu.Lock()
			if channel == domain.AudienceAdmin {
				delete(h.admSubs, ch)
			} else if subs := h.custSubs[userID]; subs != nil {
				delete(subs, ch)
				if len(subs) == 0 {
					delete(h.custSubs, userID)
				}
			}
			close(ch)
			h.mu.Unlock()
		})
	}
	return ch, cancel
}

func (h *Hub) Publish(ctx context.Context, notif *domain.Notification) {
	if notif == nil {
		return
	}
	h.deliverLocal(notif)

	if h.rdb != nil {
		msg := PushMessage{
			SourceInstance: h.instanceID,
			Channel:        notif.Audience,
			UserID:         notif.UserID,
			Notification:   notif,
		}
		if raw, err := json.Marshal(msg); err == nil {
			if err := h.rdb.Publish(ctx, redisFanoutChan, raw).Err(); err != nil {
				slog.WarnContext(ctx, "redis notification fanout publish failed", "error", err)
			}
		}
	}
}

func (h *Hub) RunRedisFanout(ctx context.Context) {
	if h.rdb == nil {
		return
	}
	for {
		if ctx.Err() != nil {
			return
		}
		pubsub := h.rdb.Subscribe(ctx, redisFanoutChan)
		ch := pubsub.Channel()
	loop:
		for {
			select {
			case <-ctx.Done():
				_ = pubsub.Close()
				return
			case msg, ok := <-ch:
				if !ok {
					break loop
				}
				var push PushMessage
				if err := json.Unmarshal([]byte(msg.Payload), &push); err != nil {
					continue
				}
				if push.SourceInstance == h.instanceID || push.Notification == nil {
					continue
				}
				h.deliverLocal(push.Notification)
			}
		}
		_ = pubsub.Close()
		select {
		case <-ctx.Done():
			return
		case <-time.After(1 * time.Second):
		}
	}
}

func (h *Hub) deliverLocal(notif *domain.Notification) {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if notif.Audience == domain.AudienceAdmin {
		for ch := range h.admSubs {
			select {
			case ch <- notif:
			default:
			}
		}
		return
	}
	for ch := range h.custSubs[notif.UserID] {
		select {
		case ch <- notif:
		default:
		}
	}
}

func (h *Hub) pruneExpiredTicketsLocked(now time.Time) {
	for k, v := range h.tickets {
		if now.After(v.ExpiresAt) {
			delete(h.tickets, k)
		}
	}
}

func randomHex(bytesLen int) (string, error) {
	b := make([]byte, bytesLen)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return hex.EncodeToString(b), nil
}
