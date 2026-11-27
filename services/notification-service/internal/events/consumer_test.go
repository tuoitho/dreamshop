package events

import (
	"context"
	"errors"
	"testing"

	amqp "github.com/rabbitmq/amqp091-go"
)

type fakeAck struct {
	acked       int
	nacked      int
	lastRequeue bool
}

func (f *fakeAck) Ack(uint64, bool) error {
	f.acked++
	return nil
}
func (f *fakeAck) Nack(_ uint64, _ bool, requeue bool) error {
	f.nacked++
	f.lastRequeue = requeue
	return nil
}
func (f *fakeAck) Reject(uint64, bool) error { return nil }

type fakeRetryPub struct {
	published []amqp.Publishing
	keys      []string
	err       error
}

func (f *fakeRetryPub) PublishWithContext(_ context.Context, _, key string, _, _ bool, msg amqp.Publishing) error {
	if f.err != nil {
		return f.err
	}
	f.keys = append(f.keys, key)
	f.published = append(f.published, msg)
	return nil
}

type funcHandler func(ctx context.Context, routingKey string, body []byte) error

func (f funcHandler) Process(ctx context.Context, routingKey string, body []byte) error {
	return f(ctx, routingKey, body)
}

func TestConsumerPreservesOriginalRoutingKeyAcrossRetriesAndDeadLettersAfterMaxAttempts(t *testing.T) {
	var seenRoutingKeys []string
	c, err := NewConsumer("amqp://localhost:5672/", funcHandler(func(_ context.Context, rk string, _ []byte) error {
		seenRoutingKeys = append(seenRoutingKeys, rk)
		return errors.New("temporary db failure")
	}))
	if err != nil {
		t.Fatalf("NewConsumer: %v", err)
	}

	pub := &fakeRetryPub{}
	ack := &fakeAck{}
	msg := amqp.Delivery{
		Acknowledger: ack,
		RoutingKey:   "order.delivered",
		Body:         []byte(`{"eventId":"e1"}`),
	}

	// Simulate 4 retries followed by 5th attempt dead-lettering.
	for attempt := 0; attempt < maxDeliveryAttempts; attempt++ {
		c.handleDelivery(context.Background(), pub, msg)
		if attempt < maxDeliveryAttempts-1 {
			if len(pub.published) != attempt+1 {
				t.Fatalf("attempt %d: expected republish, got count=%d", attempt, len(pub.published))
			}
			last := pub.published[len(pub.published)-1]
			// Simulate RabbitMQ default exchange delivering with queue name as RoutingKey.
			msg = amqp.Delivery{
				Acknowledger: ack,
				RoutingKey:   DefaultQueueName,
				Headers:      last.Headers,
				Body:         last.Body,
			}
		}
	}

	if len(seenRoutingKeys) != maxDeliveryAttempts {
		t.Fatalf("seenRoutingKeys len = %d, want %d", len(seenRoutingKeys), maxDeliveryAttempts)
	}
	for i, rk := range seenRoutingKeys {
		if rk != "order.delivered" {
			t.Fatalf("attempt %d saw routingKey %q, want order.delivered", i, rk)
		}
	}
	if ack.nacked != 1 || ack.lastRequeue {
		t.Fatalf("expected final attempt to dead-letter via Nack(requeue=false), got nacked=%d requeue=%t", ack.nacked, ack.lastRequeue)
	}
}

func TestConsumerDeadLettersPermanentErrorsImmediately(t *testing.T) {
	c, _ := NewConsumer("amqp://localhost:5672/", funcHandler(func(context.Context, string, []byte) error {
		return ErrPermanentMessage
	}))
	pub := &fakeRetryPub{}
	ack := &fakeAck{}
	c.handleDelivery(context.Background(), pub, amqp.Delivery{
		Acknowledger: ack,
		RoutingKey:   "order.placed",
		Body:         []byte(`bad`),
	})
	if len(pub.published) != 0 || ack.nacked != 1 || ack.lastRequeue {
		t.Fatalf("expected immediate dead-letter without retry, pub=%d nacked=%d requeue=%t", len(pub.published), ack.nacked, ack.lastRequeue)
	}
}
