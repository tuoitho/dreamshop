package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	HTTPAddr            string
	GRPCAddr            string
	DatabaseURL         string
	RabbitMQURL         string
	RedisAddr           string
	RedisPassword       string
	IdentityGRPCAddr    string
	IdentityGRPCTimeout time.Duration
	SMTPHost            string
	SMTPPort            int
	SMTPUsername        string
	SMTPPassword        string
	SMTPFrom            string
	AdminAlertEmail     string
	StorefrontBaseURL   string
	AdminBaseURL        string
	WSTicketTTL         time.Duration
}

func Load() (*Config, error) {
	httpAddr := envOr("HTTP_ADDR", ":8087")
	grpcAddr := envOr("GRPC_ADDR", "127.0.0.1:50057")
	databaseURL := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if databaseURL == "" {
		return nil, errors.New("DATABASE_URL is required")
	}

	identityAddr := envOr("IDENTITY_GRPC_ADDR", "127.0.0.1:50054")
	identityTimeout, err := parseDurationEnv("IDENTITY_GRPC_TIMEOUT", 500*time.Millisecond)
	if err != nil {
		return nil, err
	}

	wsTicketTTL, err := parseDurationEnv("WS_TICKET_TTL", 30*time.Second)
	if err != nil {
		return nil, err
	}

	smtpPort := 1025
	if rawPort := strings.TrimSpace(os.Getenv("SMTP_PORT")); rawPort != "" {
		parsed, err := strconv.Atoi(rawPort)
		if err != nil || parsed <= 0 || parsed > 65535 {
			return nil, fmt.Errorf("invalid SMTP_PORT %q", rawPort)
		}
		smtpPort = parsed
	}

	return &Config{
		HTTPAddr:            httpAddr,
		GRPCAddr:            grpcAddr,
		DatabaseURL:         databaseURL,
		RabbitMQURL:         strings.TrimSpace(os.Getenv("RABBITMQ_URL")),
		RedisAddr:           strings.TrimSpace(os.Getenv("REDIS_ADDR")),
		RedisPassword:       os.Getenv("REDIS_PASSWORD"),
		IdentityGRPCAddr:    identityAddr,
		IdentityGRPCTimeout: identityTimeout,
		SMTPHost:            strings.TrimSpace(os.Getenv("SMTP_HOST")),
		SMTPPort:            smtpPort,
		SMTPUsername:        strings.TrimSpace(os.Getenv("SMTP_USERNAME")),
		SMTPPassword:        os.Getenv("SMTP_PASSWORD"),
		SMTPFrom:            envOr("SMTP_FROM", "DreamShop <no-reply@dreamshop.local>"),
		AdminAlertEmail:     strings.TrimSpace(os.Getenv("ADMIN_ALERT_EMAIL")),
		StorefrontBaseURL:   strings.TrimRight(envOr("STOREFRONT_BASE_URL", "http://localhost:5173"), "/"),
		AdminBaseURL:        strings.TrimRight(envOr("ADMIN_BASE_URL", "http://localhost:5174"), "/"),
		WSTicketTTL:         wsTicketTTL,
	}, nil
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseDurationEnv(key string, fallback time.Duration) (time.Duration, error) {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback, nil
	}
	d, err := time.ParseDuration(raw)
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("invalid %s %q", key, raw)
	}
	return d, nil
}
