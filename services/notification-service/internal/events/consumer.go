package events

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

const (
	ExchangeName            = "ecommerce.events"
	DeadLetterExchangeName  = "ecommerce.events.dlx"
	DefaultQueueName        = "notification.events"
	headerOriginalRoutingKey = "x-original-routing-key"
	maxDeliveryAttempts     = 5
)

var SubscribedRoutingKeys = []string{
	"order.placed",
	"order.confirmed",
	"order.preparing",
	"order.shipping",
	"order.delivered",
	"order.delivery_failed",
	"order.cancelled",
	"payment.succeeded",
	"payment.failed",
	"payment.refunded",
	"payment.refund_failed",
}

type MessageHandler interface {
	Process(ctx context.Context, routingKey string, body []byte) error
}

type ConsumerOption func(*Consumer)

func WithQueueName(queueName string) ConsumerOption {
	return func(c *Consumer) {
		if trimmed := strings.TrimSpace(queueName); trimmed != "" {
			c.queueName = trimmed
		}
	}
}

type Consumer struct {
	rabbitURL string
	queueName string
	handler   MessageHandler
}

func NewConsumer(rabbitURL string, handler MessageHandler, opts ...ConsumerOption) (*Consumer, error) {
	if strings.TrimSpace(rabbitURL) == "" {
		return nil, errors.New("rabbitURL is required")
	}
	if handler == nil {
		return nil, errors.New("handler is required")
	}
	c := &Consumer{
		rabbitURL: strings.TrimSpace(rabbitURL),
		queueName: DefaultQueueName,
		handler:   handler,
	}
	for _, opt := range opts {
		if opt != nil {
			opt(c)
		}
	}
	return c, nil
}

func (c *Consumer) Run(ctx context.Context) error {
	for {
		if ctx.Err() != nil {
			return nil
		}
		if err := c.consumeSession(ctx); err != nil && ctx.Err() == nil {
			slog.WarnContext(ctx, "notification event consumer disconnected; retrying", "error", err)
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(1 * time.Second):
			}
		}
	}
}

func (c *Consumer) consumeSession(ctx context.Context) error {
	conn, err := amqp.Dial(c.rabbitURL)
	if err != nil {
		return fmt.Errorf("dial rabbitmq: %w", err)
	}
	defer func() { _ = conn.Close() }()

	ch, err := conn.Channel()
	if err != nil {
		return fmt.Errorf("open channel: %w", err)
	}
	defer func() { _ = ch.Close() }()

	if err := declareTopology(ch, c.queueName); err != nil {
		return err
	}
	if err := ch.Qos(10, 0, false); err != nil {
		return fmt.Errorf("set qos: %w", err)
	}

	deliveries, err := ch.Consume(c.queueName, "", false, false, false, false, nil)
	if err != nil {
		return fmt.Errorf("consume %q: %w", c.queueName, err)
	}

	connClose := conn.NotifyClose(make(chan *amqp.Error, 1))
	for {
		select {
		case <-ctx.Done():
			return nil
		case closeErr := <-connClose:
			if closeErr != nil {
				return closeErr
			}
			return errors.New("amqp connection closed")
		case msg, ok := <-deliveries:
			if !ok {
				return errors.New("amqp deliveries channel closed")
			}
			c.handleDelivery(ctx, ch, msg)
		}
	}
}

type retryPublisher interface {
	PublishWithContext(ctx context.Context, exchange, key string, mandatory, immediate bool, msg amqp.Publishing) error
}

func (c *Consumer) handleDelivery(ctx context.Context, ch retryPublisher, msg amqp.Delivery) {
	effectiveRK := resolveRoutingKey(msg.RoutingKey, msg.Headers)
	err := c.handler.Process(ctx, effectiveRK, msg.Body)
	if err == nil {
		_ = msg.Ack(false)
		return
	}
	if errors.Is(err, ErrPermanentMessage) {
		slog.ErrorContext(ctx, "notification permanent event failure; dead-lettering",
			"routing_key", effectiveRK, "error", err)
		_ = msg.Nack(false, false)
		return
	}

	attempt := deliveryAttempt(msg.Headers) + 1
	if attempt >= maxDeliveryAttempts {
		slog.ErrorContext(ctx, "notification event exceeded max attempts; dead-lettering",
			"attempt", attempt, "routing_key", effectiveRK, "error", err)
		_ = msg.Nack(false, false)
		return
	}

	headers := cloneHeaders(msg.Headers)
	headers["x-attempt"] = int32(attempt)
	if effectiveRK != "" {
		headers[headerOriginalRoutingKey] = effectiveRK
	}
	repubErr := ch.PublishWithContext(ctx, "", c.queueName, false, false, amqp.Publishing{
		ContentType:  "application/json",
		DeliveryMode: amqp.Persistent,
		Headers:      headers,
		Type:         msg.Type,
		Body:         msg.Body,
	})
	if repubErr != nil {
		_ = msg.Nack(false, true)
		return
	}
	_ = msg.Ack(false)
}

func resolveRoutingKey(routingKey string, headers amqp.Table) string {
	if headers != nil {
		if orig, ok := headers[headerOriginalRoutingKey].(string); ok && strings.TrimSpace(orig) != "" {
			return strings.TrimSpace(orig)
		}
	}
	return strings.TrimSpace(routingKey)
}

func declareTopology(ch *amqp.Channel, queueName string) error {
	if err := ch.ExchangeDeclare(ExchangeName, "topic", true, false, false, false, nil); err != nil {
		return fmt.Errorf("declare exchange %q: %w", ExchangeName, err)
	}
	if err := ch.ExchangeDeclare(DeadLetterExchangeName, "topic", true, false, false, false, nil); err != nil {
		return fmt.Errorf("declare dlx %q: %w", DeadLetterExchangeName, err)
	}

	dlqName := queueName + ".dlq"
	if _, err := ch.QueueDeclare(dlqName, true, false, false, false, nil); err != nil {
		return fmt.Errorf("declare dlq %q: %w", dlqName, err)
	}
	if err := ch.QueueBind(dlqName, queueName, DeadLetterExchangeName, false, nil); err != nil {
		return fmt.Errorf("bind dlq %q: %w", dlqName, err)
	}

	args := amqp.Table{
		"x-dead-letter-exchange":    DeadLetterExchangeName,
		"x-dead-letter-routing-key": queueName,
	}
	if _, err := ch.QueueDeclare(queueName, true, false, false, false, args); err != nil {
		return fmt.Errorf("declare queue %q: %w", queueName, err)
	}
	for _, rk := range SubscribedRoutingKeys {
		if err := ch.QueueBind(queueName, rk, ExchangeName, false, nil); err != nil {
			return fmt.Errorf("bind queue %q to %q: %w", queueName, rk, err)
		}
	}
	return nil
}

func deliveryAttempt(headers amqp.Table) int {
	if headers == nil {
		return 0
	}
	switch v := headers["x-attempt"].(type) {
	case int:
		return v
	case int32:
		return int(v)
	case int64:
		return int(v)
	default:
		return 0
	}
}

func cloneHeaders(in amqp.Table) amqp.Table {
	out := amqp.Table{}
	for k, v := range in {
		out[k] = v
	}
	return out
}
